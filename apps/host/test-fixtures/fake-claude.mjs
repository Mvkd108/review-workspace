// A stand-in for `claude -p --output-format stream-json`, used by host tests.
// It speaks the same line protocol and behaves according to the prompt:
//   "write <name>"            creates <name> in the working directory
//   "sleep"                   keeps the turn open until killed
//   "crash"                   exits non-zero with a stderr message and no result record
//   "mcp <tool> <json>"       calls a workspace MCP tool through the real bridge (repeatable, one per line)
//   "ask-permission <cmd>"    asks the --permission-prompt-tool before "running" cmd
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => { const index = args.indexOf(name); return index === -1 ? undefined : args[index + 1]; };
const sessionId = flag('--resume') ?? flag('--session-id') ?? 'no-session';
const emit = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const say = (text) => emit({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'text', text }] } });

function mcpClient() {
  const configPath = flag('--mcp-config');
  if (!configPath) return undefined;
  const server = JSON.parse(readFileSync(configPath, 'utf8')).mcpServers.workspace;
  const child = spawn(server.command, server.args, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...server.env } });
  let buffer = '';
  const waiting = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const message = JSON.parse(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
    }
  });
  let next = 1;
  const request = (method, params) => new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  return {
    async init() {
      await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake', version: '0' } });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    },
    call: (name, argumentsValue) => request('tools/call', { name, arguments: argumentsValue }),
    list: () => request('tools/list', {}),
    close: () => child.stdin.end(),
  };
}

let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { prompt += chunk; });
process.stdin.on('end', async () => {
  emit({ type: 'system', subtype: 'init', session_id: sessionId, cwd: process.cwd() });
  // The host may prepend a context preamble; the instructions follow the last separator.
  const instructions = prompt.includes('\n\n---\n\n') ? prompt.slice(prompt.lastIndexOf('\n\n---\n\n') + 7) : prompt;
  if (instructions.includes('crash')) {
    process.stderr.write('fatal: simulated provider crash\n');
    process.exit(3);
  }
  const resumed = args.includes('--resume');
  say(`${resumed ? 'resumed' : 'new'} mode=${flag('--permission-mode')} prompt=${instructions}`);
  if (prompt !== instructions) say(`preamble=${prompt.slice(0, prompt.lastIndexOf('\n\n---\n\n')).split('\n')[0]}`);

  const calls = [...instructions.matchAll(/^mcp (\S+) (.*)$/gm)];
  const permission = instructions.match(/ask-permission (.+)/);
  if (calls.length || permission || instructions.includes('mcp-list')) {
    const client = mcpClient();
    if (!client) say('no-mcp');
    else {
      await client.init();
      if (instructions.includes('mcp-list')) {
        const listed = await client.list();
        say(`tools=${listed.result.tools.map((tool) => tool.name).join(',')}`);
      }
      let lastTaskId = '';
      for (const [, name, json] of calls) {
        const reply = await client.call(name, JSON.parse(json.replaceAll('$TASK', lastTaskId)));
        try { lastTaskId = JSON.parse(reply.result.content[0].text).created?.id ?? lastTaskId; } catch { /* not JSON */ }
        say(`mcp ${name}${reply.result?.isError ? ' error' : ''}: ${reply.result?.content?.[0]?.text ?? JSON.stringify(reply.error)}`);
      }
      if (permission) {
        const tool = flag('--permission-prompt-tool');
        const reply = await client.call(tool.replace(/^mcp__workspace__/, ''), { tool_name: 'Bash', input: { command: permission[1] }, tool_use_id: 'perm-1' });
        const decision = JSON.parse(reply.result.content[0].text);
        say(`permission=${decision.behavior}${decision.message ? ` message=${decision.message}` : ''}`);
      }
      client.close();
    }
  }
  const write = instructions.match(/write (\S+)/);
  if (write) {
    emit({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'tool_use', id: 'tool-1', name: 'Write', input: { file_path: write[1], content: 'written by the fake agent\n' } }] } });
    writeFileSync(write[1], 'written by the fake agent\n');
    emit({ type: 'user', session_id: sessionId, message: { content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'ok', is_error: false }] } });
  }
  // "put <path>::<content>" writes exact content (\n escapes) through the Write tool, with a rationale first.
  let toolIndex = 2;
  for (const [, file, raw] of instructions.matchAll(/^put (\S+?)::(.*)$/gm)) {
    const content = raw.replaceAll('\\n', '\n');
    say(`Writing ${file} because the task needs it.`);
    const id = `tool-${toolIndex++}`;
    emit({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'tool_use', id, name: 'Write', input: { file_path: `${process.cwd()}/${file}`, content } }] } });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    emit({ type: 'user', session_id: sessionId, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', is_error: false }] } });
  }
  if (instructions.includes('sleep')) {
    setInterval(() => {}, 1_000);
    return;
  }
  emit({ type: 'result', subtype: 'success', is_error: false, session_id: sessionId, result: 'done' });
});
