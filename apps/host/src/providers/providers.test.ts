import { describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter } from './claude-code.js';
import { CodexAdapter } from './codex.js';

describe('Claude Code adapter', () => {
  const adapter = new ClaudeCodeAdapter('claude');

  it('maps runtime modes to permission modes and assigns or resumes the session', () => {
    const first = adapter.launch({ prompt: 'hi', runtimeMode: 'full-access', sessionId: 's-1', resume: false });
    expect(first.args).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'bypassPermissions', '--session-id', 's-1']);
    expect(first.stdin).toBe('hi');
    const next = adapter.launch({ prompt: 'again', runtimeMode: 'plan', model: 'opus', sessionId: 's-1', resume: true });
    expect(next.args).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'plan', '--model', 'opus', '--resume', 's-1']);
    expect(next.args.join(' ')).not.toContain('again');
  });

  it('parses text, reasoning, tool calls, results, and the end-of-turn record', () => {
    expect(adapter.parseLine('not json').items).toEqual([]);
    const assistant = adapter.parseLine(JSON.stringify({
      type: 'assistant', session_id: 'abc',
      message: { content: [
        { type: 'thinking', thinking: 'considering' },
        { type: 'text', text: 'Hello' },
        { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls -la' } },
      ] },
    }));
    expect(assistant.sessionId).toBe('abc');
    expect(assistant.items).toEqual([
      { kind: 'reasoning', text: 'considering' },
      { kind: 'assistant-message', text: 'Hello' },
      { kind: 'tool-call', toolCallId: 't1', name: 'Bash', summary: 'ls -la' },
    ]);
    const result = adapter.parseLine(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'out' }], is_error: true }] } }));
    expect(result.items).toEqual([{ kind: 'tool-result', toolCallId: 't1', output: 'out', isError: true }]);
    expect(adapter.parseLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: false })).finished).toEqual({ ok: true });
    expect(adapter.parseLine(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true })).finished).toEqual({ ok: false, detail: 'error_max_turns' });
  });

  it('caps stored tool output', () => {
    const parsed = adapter.parseLine(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'x'.repeat(50_000) }] } }));
    const item = parsed.items[0];
    expect(item?.kind === 'tool-result' && item.output.length < 17_000).toBe(true);
  });
});

describe('Codex adapter', () => {
  const adapter = new CodexAdapter('codex');

  it('maps runtime modes to sandbox flags, reads the prompt from stdin, and resumes by thread id', () => {
    expect(adapter.launch({ prompt: 'p', runtimeMode: 'plan', resume: false }).args).toEqual(['exec', '--json', '--sandbox', 'read-only', '-']);
    expect(adapter.launch({ prompt: 'p', runtimeMode: 'full-access', resume: true, sessionId: 'th' }).args)
      .toEqual(['exec', '--json', '--dangerously-bypass-approvals-and-sandbox', 'resume', 'th', '-']);
  });

  it('passes the MCP bridge its environment as a TOML table when it needs one', () => {
    const args = adapter.launch({ prompt: 'p', runtimeMode: 'plan', resume: false, mcp: { command: '/Apps/Review Workspace', args: ['bridge.js', 'run.json'], configPath: 'x', env: { ELECTRON_RUN_AS_NODE: '1' } } }).args;
    expect(args).toContain('mcp_servers.workspace.env={ ELECTRON_RUN_AS_NODE = "1" }');
    expect(adapter.launch({ prompt: 'p', runtimeMode: 'plan', resume: false, mcp: { command: 'node', args: [], configPath: 'x' } }).args.join(' ')).not.toContain('.env=');
  });

  it('parses the exec JSON event stream', () => {
    expect(adapter.parseLine(JSON.stringify({ type: 'thread.started', thread_id: 'th-1' })).sessionId).toBe('th-1');
    expect(adapter.parseLine(JSON.stringify({ type: 'item.started', item: { id: 'c1', type: 'command_execution', command: 'npm test', status: 'in_progress' } })).items)
      .toEqual([{ kind: 'tool-call', toolCallId: 'c1', name: 'shell', summary: 'npm test' }]);
    expect(adapter.parseLine(JSON.stringify({ type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'npm test', aggregated_output: 'fail', exit_code: 1, status: 'failed' } })).items)
      .toEqual([{ kind: 'tool-result', toolCallId: 'c1', output: 'fail', isError: true }]);
    expect(adapter.parseLine(JSON.stringify({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'Done.' } })).items)
      .toEqual([{ kind: 'assistant-message', text: 'Done.' }]);
    expect(adapter.parseLine(JSON.stringify({ type: 'turn.completed', usage: {} })).finished).toEqual({ ok: true });
    expect(adapter.parseLine(JSON.stringify({ type: 'turn.failed', error: { message: 'quota' } })).finished).toEqual({ ok: false, detail: 'quota' });
  });
});
