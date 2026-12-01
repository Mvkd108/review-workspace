// A stand-in for `claude -p --output-format stream-json`, used by host tests.
// It speaks the same line protocol and behaves according to the prompt:
//   "write <name>"  creates <name> in the working directory
//   "sleep"         keeps the turn open until killed
//   "crash"         exits non-zero with a stderr message and no result record
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (name) => { const index = args.indexOf(name); return index === -1 ? undefined : args[index + 1]; };
const sessionId = flag('--resume') ?? flag('--session-id') ?? 'no-session';
const emit = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { prompt += chunk; });
process.stdin.on('end', () => {
  emit({ type: 'system', subtype: 'init', session_id: sessionId, cwd: process.cwd() });
  if (prompt.includes('crash')) {
    process.stderr.write('fatal: simulated provider crash\n');
    process.exit(3);
  }
  const resumed = args.includes('--resume');
  emit({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'text', text: `${resumed ? 'resumed' : 'new'} mode=${flag('--permission-mode')} prompt=${prompt}` }] } });
  const write = prompt.match(/write (\S+)/);
  if (write) {
    emit({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'tool_use', id: 'tool-1', name: 'Write', input: { file_path: write[1] } }] } });
    writeFileSync(write[1], 'written by the fake agent\n');
    emit({ type: 'user', session_id: sessionId, message: { content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'ok', is_error: false }] } });
  }
  if (prompt.includes('sleep')) {
    setInterval(() => {}, 1_000);
    return;
  }
  emit({ type: 'result', subtype: 'success', is_error: false, session_id: sessionId, result: 'done' });
});
