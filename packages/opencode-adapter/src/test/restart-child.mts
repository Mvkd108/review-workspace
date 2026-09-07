import { readFile, writeFile } from 'node:fs/promises';
import { OpenCodeAdapter } from '../adapter.ts';
import { spawnScript } from '../test-support/fake-cli.ts';
import { FileSessionStore } from '@review-workspace/conductor-core';

/**
 * A genuinely separate Node process ("process 2") that resumes a session whose
 * durable identity was created by "process 1" (the test). It proves the resume
 * path crosses a real process boundary: the adapter here is a fresh object with
 * empty in-memory state, sharing only the on-disk session store.
 *
 * args: --storeDir <dir> --sessionId <token> --scenario <json file> --message <text> --outFile <path>
 */

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const storeDir = arg('--storeDir');
const sessionId = arg('--sessionId');
const message = arg('--message');
const scenarioFile = arg('--scenario');
const outFile = arg('--outFile');
if (storeDir === undefined || sessionId === undefined || message === undefined || scenarioFile === undefined || outFile === undefined) {
  throw new Error('restart-child requires --storeDir, --sessionId, --scenario, --message, and --outFile.');
}

const scenario = JSON.parse(await readFile(scenarioFile, 'utf8'));
const spawnArgs: string[] = [];
const scripted = spawnScript(scenario);

const adapter = new OpenCodeAdapter({
  id: 'opencode',
  model: 'opencode/gpt-5-codex',
  sessionStore: new FileSessionStore(storeDir),
  spawn: (command, args) => {
    spawnArgs.push(...args);
    return scripted(command, args);
  },
});

await adapter.resumeSession(sessionId);
const events: string[] = [];
for await (const event of adapter.send(sessionId, message)) events.push(event.kind);
await adapter.close();
await writeFile(outFile, JSON.stringify({ spawnArgs, events }));
