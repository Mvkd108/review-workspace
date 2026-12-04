import type { RuntimeMode, ThreadItem } from '@review-workspace/schema';
import { APPROVAL_TOOL, MCP_SERVER_NAME, asRecord, asString, clip, oneLine, tryParse, type ParsedLine, type ProviderAdapter, type TurnLaunch, type TurnRequest } from './types.js';

const PERMISSION_MODE: Record<RuntimeMode, string> = {
  plan: 'plan',
  supervised: 'manual',
  'auto-accept-edits': 'acceptEdits',
  auto: 'auto',
  'full-access': 'bypassPermissions',
};

function summarizeToolInput(name: string, input: Record<string, unknown> | undefined): string {
  if (!input) return name;
  const preferred = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt'];
  for (const key of preferred) {
    const value = asString(input[key]);
    if (value) return oneLine(value);
  }
  return oneLine(JSON.stringify(input));
}

/** Paths and written text for Claude Code's file-writing tools, so the lens can trace hunks to edits. */
export function editEvidence(name: string, input: Record<string, unknown> | undefined): { paths?: string[]; added?: string } {
  if (!input) return {};
  const filePath = asString(input.file_path) ?? asString(input.notebook_path) ?? asString(input.path);
  switch (name) {
    case 'Write':
      return filePath ? { paths: [filePath], added: clip(asString(input.content) ?? '', 20_000) } : {};
    case 'Edit':
      return filePath ? { paths: [filePath], added: clip(asString(input.new_string) ?? '', 20_000) } : {};
    case 'MultiEdit': {
      const edits = Array.isArray(input.edits) ? input.edits.map(asRecord).filter((edit) => edit !== undefined) : [];
      return filePath ? { paths: [filePath], added: clip(edits.map((edit) => asString(edit.new_string) ?? '').join('\n'), 20_000) } : {};
    }
    case 'NotebookEdit':
      return filePath ? { paths: [filePath], added: clip(asString(input.new_source) ?? '', 20_000) } : {};
    default:
      return {};
  }
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        const record = asRecord(part);
        if (!record) return '';
        if (record.type === 'text') return asString(record.text) ?? '';
        return `[${asString(record.type) ?? 'content'}]`;
      })
      .filter(Boolean)
      .join('\n');
  }
  return content === undefined ? '' : JSON.stringify(content);
}

/**
 * Claude Code through its headless CLI (`claude -p --output-format stream-json`).
 * The host assigns the session id with `--session-id` on the first turn and
 * resumes it with `--resume`, so a thread survives host restarts.
 */
export class ClaudeCodeAdapter implements ProviderAdapter {
  readonly kind = 'claude-code' as const;
  readonly displayName = 'Claude Code';
  readonly assignsSessionId = true;
  readonly supportsApprovals = true;

  constructor(private readonly binary = process.env.REVIEW_WORKSPACE_CLAUDE_BIN ?? 'claude') {}

  launch(request: TurnRequest): TurnLaunch {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', PERMISSION_MODE[request.runtimeMode]];
    if (request.model) args.push('--model', request.model);
    if (request.mcp) args.push('--mcp-config', request.mcp.configPath);
    // Supervised: every prompt Claude Code would show goes to the host instead.
    if (request.runtimeMode === 'supervised' && request.mcp) args.push('--permission-prompt-tool', `mcp__${MCP_SERVER_NAME}__${APPROVAL_TOOL}`);
    if (request.sessionId) args.push(request.resume ? '--resume' : '--session-id', request.sessionId);
    return { program: this.binary, args, stdin: request.prompt };
  }

  parseLine(line: string): ParsedLine {
    const record = tryParse(line);
    if (!record) return { items: [] };
    const sessionId = asString(record.session_id);
    const items: ThreadItem[] = [];
    const base: ParsedLine = sessionId ? { items, sessionId } : { items };

    if (record.type === 'assistant' || record.type === 'user') {
      const message = asRecord(record.message);
      const content = Array.isArray(message?.content) ? message.content : [];
      for (const part of content) {
        const block = asRecord(part);
        if (!block) continue;
        if (block.type === 'text' && record.type === 'assistant') {
          const text = asString(block.text);
          if (text?.trim()) items.push({ kind: 'assistant-message', text });
        } else if (block.type === 'thinking') {
          const text = asString(block.thinking);
          if (text?.trim()) items.push({ kind: 'reasoning', text });
        } else if (block.type === 'tool_use') {
          const name = asString(block.name) ?? 'tool';
          const input = asRecord(block.input);
          items.push({ kind: 'tool-call', toolCallId: asString(block.id) ?? '', name, summary: summarizeToolInput(name, input), ...editEvidence(name, input) });
        } else if (block.type === 'tool_result') {
          items.push({ kind: 'tool-result', toolCallId: asString(block.tool_use_id) ?? '', output: clip(toolResultText(block.content)), isError: block.is_error === true });
        }
      }
      return base;
    }

    if (record.type === 'result') {
      const isError = record.is_error === true || (asString(record.subtype) ?? 'success') !== 'success';
      const detail = isError ? asString(record.result) ?? asString(record.subtype) : undefined;
      return { ...base, finished: detail ? { ok: !isError, detail: oneLine(detail, 500) } : { ok: !isError } };
    }
    return base;
  }
}
