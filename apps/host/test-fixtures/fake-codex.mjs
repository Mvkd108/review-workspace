// A stand-in for `codex exec --json`, used by host tests and demos. It reads the
// prompt from stdin, speaks Codex's JSON event stream, and reaches the workspace
// MCP server the way Codex does: from `-c mcp_servers.workspace.command=…` and
// `-c mcp_servers.workspace.args=[…]`. Lines "mcp <tool> <json>" call tools.
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const config = {};
for (let index = 0; index < args.length; index += 1) {
  if (args[index] !== '-c') continue;
  const [key, ...rest] = args[index + 1].split('=');
  config[key] = JSON.parse(rest.join('='));
}
const resumeIndex = args.indexOf('resume');
const threadId = resumeIndex !== -1 ? args[resumeIndex + 1] : `codex-${Math.random().toString(16).slice(2, 10)}`;
const emit = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
let item = 0;
const say = (text) => emit({ type: 'item.completed', item: { id: `item_${item++}`, type: 'agent_message', text } });

function mcp() {
  const command = config['mcp_servers.workspace.command'];
  if (!command) return undefined;
  const child = spawn(command, config['mcp_servers.workspace.args'], { stdio: ['pipe', 'pipe', 'inherit'] });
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
  return { request, close: () => child.stdin.end() };
}

let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { prompt += chunk; });
process.stdin.on('end', async () => {
  emit({ type: 'thread.started', thread_id: threadId });
  emit({ type: 'turn.started' });
  const instructions = prompt.includes('\n\n---\n\n') ? prompt.slice(prompt.lastIndexOf('\n\n---\n\n') + 7) : prompt;
  say(`${resumeIndex !== -1 ? 'resumed' : 'new'} codex prompt=${instructions.split('\n')[0]}`);
  const calls = [...instructions.matchAll(/^mcp (\S+) (.*)$/gm)];
  if (calls.length) {
    const client = mcp();
    if (!client) say('no-mcp');
    else {
      await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake-codex', version: '0' } });
      for (const [, name, json] of calls) {
        emit({ type: 'item.started', item: { id: `item_${item}`, type: 'mcp_tool_call', server: 'workspace', tool: name, status: 'in_progress' } });
        const reply = await client.request('tools/call', { name, arguments: JSON.parse(json) });
        emit({ type: 'item.completed', item: { id: `item_${item++}`, type: 'mcp_tool_call', server: 'workspace', tool: name, status: reply.result?.isError ? 'failed' : 'completed' } });
        say(`mcp ${name}${reply.result?.isError ? ' error' : ''}: ${reply.result?.content?.[0]?.text ?? JSON.stringify(reply.error)}`);
      }
      client.close();
    }
  }
  const verdict = instructions.match(/^verdict (.*)$/m);
  if (verdict) say(verdict[1]);
  emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
});
