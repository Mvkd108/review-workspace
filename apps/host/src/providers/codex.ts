import type { RuntimeMode, ThreadItem } from '@review-workspace/schema';
import { MCP_SERVER_NAME, asRecord, asString, clip, oneLine, tryParse, type ParsedLine, type ProviderAdapter, type TurnLaunch, type TurnRequest } from './types.js';

const SANDBOX_FLAGS: Record<RuntimeMode, string[]> = {
  plan: ['--sandbox', 'read-only'],
  // `codex exec` has no approval channel; the host refuses supervised for Codex before launch.
  supervised: ['--sandbox', 'read-only'],
  'auto-accept-edits': ['--sandbox', 'workspace-write'],
  auto: ['--full-auto'],
  'full-access': ['--dangerously-bypass-approvals-and-sandbox'],
};

/**
 * Codex through `codex exec --json`. Codex chooses the thread id and reports it
 * in `thread.started`; later turns run `codex exec resume <id>`. The prompt is
 * read from stdin (`-`) so it never appears in the process table.
 */
export class CodexAdapter implements ProviderAdapter {
  readonly kind = 'codex' as const;
  readonly displayName = 'Codex';
  readonly assignsSessionId = false;
  readonly supportsApprovals = false;

  constructor(private readonly binary = process.env.REVIEW_WORKSPACE_CODEX_BIN ?? 'codex') {}

  launch(request: TurnRequest): TurnLaunch {
    const args = ['exec', '--json', ...SANDBOX_FLAGS[request.runtimeMode]];
    if (request.model) args.push('--model', request.model);
    if (request.mcp) {
      // TOML basic strings accept JSON string escapes.
      args.push('-c', `mcp_servers.${MCP_SERVER_NAME}.command=${JSON.stringify(request.mcp.command)}`);
      args.push('-c', `mcp_servers.${MCP_SERVER_NAME}.args=${JSON.stringify(request.mcp.args)}`);
      if (request.mcp.env) args.push('-c', `mcp_servers.${MCP_SERVER_NAME}.env={ ${Object.entries(request.mcp.env).map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join(', ')} }`);
    }
    if (request.resume && request.sessionId) args.push('resume', request.sessionId);
    args.push('-');
    return { program: this.binary, args, stdin: request.prompt };
  }

  parseLine(line: string): ParsedLine {
    const record = tryParse(line);
    if (!record) return { items: [] };
    const type = asString(record.type);
    if (type === 'thread.started') {
      const sessionId = asString(record.thread_id);
      return sessionId ? { items: [], sessionId } : { items: [] };
    }
    if (type === 'turn.completed') return { items: [], finished: { ok: true } };
    if (type === 'turn.failed') {
      const message = asString(asRecord(record.error)?.message) ?? 'Codex reported a failed turn.';
      return { items: [], finished: { ok: false, detail: oneLine(message, 500) } };
    }
    if (type === 'error') {
      const message = asString(record.message);
      return { items: message ? [{ kind: 'notice', text: oneLine(message, 500) }] : [] };
    }
    if (type !== 'item.started' && type !== 'item.completed') return { items: [] };

    const item = asRecord(record.item);
    if (!item) return { items: [] };
    const id = asString(item.id) ?? '';
    const itemType = asString(item.type);
    const completed = type === 'item.completed';
    const items: ThreadItem[] = [];

    switch (itemType) {
      case 'agent_message': {
        const text = asString(item.text);
        if (completed && text?.trim()) items.push({ kind: 'assistant-message', text });
        break;
      }
      case 'reasoning': {
        const text = asString(item.text);
        if (completed && text?.trim()) items.push({ kind: 'reasoning', text });
        break;
      }
      case 'command_execution': {
        const command = asString(item.command) ?? '';
        if (!completed) items.push({ kind: 'tool-call', toolCallId: id, name: 'shell', summary: oneLine(command) });
        else {
          const exitCode = typeof item.exit_code === 'number' ? item.exit_code : undefined;
          items.push({ kind: 'tool-result', toolCallId: id, output: clip(asString(item.aggregated_output) ?? ''), isError: (exitCode ?? 0) !== 0 || item.status === 'failed' });
        }
        break;
      }
      case 'file_change': {
        if (!completed) break;
        const changes = Array.isArray(item.changes) ? item.changes.map(asRecord).filter((change) => change !== undefined) : [];
        const summary = changes.map((change) => `${asString(change.kind) ?? 'update'} ${asString(change.path) ?? ''}`.trim()).join(', ');
        const paths = changes.flatMap((change) => asString(change.path) ? [asString(change.path)!] : []);
        items.push({ kind: 'tool-call', toolCallId: id, name: 'edit', summary: oneLine(summary || 'file change'), ...(paths.length ? { paths } : {}) });
        items.push({ kind: 'tool-result', toolCallId: id, output: summary, isError: item.status === 'failed' });
        break;
      }
      case 'mcp_tool_call': {
        const name = `${asString(item.server) ?? 'mcp'}.${asString(item.tool) ?? 'tool'}`;
        if (!completed) items.push({ kind: 'tool-call', toolCallId: id, name, summary: name });
        else items.push({ kind: 'tool-result', toolCallId: id, output: '', isError: item.status === 'failed' });
        break;
      }
      case 'web_search': {
        if (!completed) items.push({ kind: 'tool-call', toolCallId: id, name: 'web_search', summary: oneLine(asString(item.query) ?? '') });
        break;
      }
      case 'error': {
        const message = asString(item.message);
        if (message) items.push({ kind: 'notice', text: oneLine(message, 500) });
        break;
      }
      default:
        break;
    }
    return { items };
  }
}
