import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentSummarizer, buildPrompt, extractTurns, isLoopbackEndpoint, tidy } from './agent-summary.js';
import { parseArgs } from './cli-options.js';

const temporary: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const directory of temporary.splice(0)) {
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

/** A stand-in for the local model, so tests never depend on one being installed. */
async function stubModel(reply: string | null): Promise<{ endpoint: string; prompts: string[] }> {
  const prompts: string[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      prompts.push(JSON.parse(body).prompt as string);
      if (reply === null) {
        response.writeHead(500).end('{}');
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ response: reply }));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { endpoint: `http://127.0.0.1:${port}`, prompts };
}

async function transcript(name: string, entries: unknown[]): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'review-workspace-summary-'));
  temporary.push(root);
  const file = path.join(root, name);
  await writeFile(file, entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
  return file;
}

describe('Local-only enforcement', () => {
  it('accepts loopback addresses and rejects anything else', () => {
    expect(isLoopbackEndpoint('http://127.0.0.1:11434')).toBe(true);
    expect(isLoopbackEndpoint('http://localhost:11434')).toBe(true);
    expect(isLoopbackEndpoint('https://api.openai.com')).toBe(false);
    expect(isLoopbackEndpoint('http://192.168.1.10:11434')).toBe(false);
    expect(isLoopbackEndpoint('not a url')).toBe(false);
  });

  it('refuses to construct a summarizer that would send transcripts off the machine', () => {
    expect(() => new AgentSummarizer({ endpoint: 'https://api.example.com', model: 'm' }, () => {}))
      .toThrow(/loopback/);
  });

  it('refuses a remote summary endpoint at the command line', () => {
    expect(() => parseArgs(['--summarize', '--summary-endpoint', 'https://api.example.com']))
      .toThrow(/loopback/);
  });

  it('leaves summarisation off unless it is asked for', () => {
    expect(parseArgs([]).summarize).toBe(false);
  });
});

describe('Transcript excerpting', () => {
  it('reads user asks and agent replies from a Codex rollout', () => {
    const turns = extractTurns([
      JSON.stringify({ type: 'session_meta', payload: { cwd: 'C:/work' } }),
      JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Add retry handling' } }),
      JSON.stringify({ type: 'event_msg', payload: { type: 'agent_message', message: 'Adding a backoff helper.' } }),
    ].join('\n'), 'codex');

    expect(turns).toEqual([
      { role: 'user', text: 'Add retry handling' },
      { role: 'agent', text: 'Adding a backoff helper.' },
    ]);
  });

  it('reads a Claude Code turn and ignores tool results posing as user entries', () => {
    const turns = extractTurns([
      JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'Fix the flaky test' }] } }),
      JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '<tool_result>noise</tool_result>' }] } }),
      JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Looking at the timer.' }], stop_reason: 'end_turn' } }),
    ].join('\n'), 'claude-code');

    expect(turns.map((turn) => turn.text)).toEqual(['Fix the flaky test', 'Looking at the timer.']);
  });

  it('survives a partially written line without losing the rest', () => {
    const turns = extractTurns([
      JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'First' } }),
      '{"type":"event_msg","payload":{"type":"user_mess',
      JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Second' } }),
    ].join('\n'), 'codex');

    expect(turns.map((turn) => turn.text)).toEqual(['First', 'Second']);
  });

  it('asks for one short factual sentence and forbids speculation', () => {
    const prompt = buildPrompt([{ role: 'user', text: 'Add retry handling' }]);
    expect(prompt).toMatch(/ONE sentence/);
    expect(prompt).toMatch(/Do not speculate/);
    expect(prompt).toContain('USER: Add retry handling');
  });
});

describe('Summary tidying', () => {
  it('strips reasoning blocks, labels, and quotes, and bounds the length', () => {
    expect(tidy('<think>weighing options</think>\nRefactoring the API client.')).toBe('Refactoring the API client.');
    expect(tidy('Summary: Adding retry handling.')).toBe('Adding retry handling.');
    expect(tidy('"Adding retry handling."')).toBe('Adding retry handling.');
    expect(tidy('x'.repeat(400)).length).toBeLessThanOrEqual(160);
  });
});

describe('Summarizer behaviour', () => {
  it('summarises a transcript once and serves the cached result while it is unchanged', async () => {
    const { endpoint, prompts } = await stubModel('Refining the meetings page layout.');
    const file = await transcript('sess.jsonl', [
      { type: 'event_msg', payload: { type: 'user_message', message: 'Tidy the meetings page' } },
    ]);

    let updates = 0;
    const summarizer = new AgentSummarizer({ endpoint, model: 'test-model' }, () => { updates += 1; });
    expect(summarizer.get(file, 1)).toBeUndefined();

    summarizer.request(file, 1, 'codex');
    await vi.waitFor(() => expect(updates).toBe(1));

    const summary = summarizer.get(file, 1);
    expect(summary?.text).toBe('Refining the meetings page layout.');
    expect(summary?.model).toBe('test-model');

    // An unchanged transcript must not be summarised again.
    summarizer.request(file, 1, 'codex');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(prompts).toHaveLength(1);

    // A moved mtime means the session wrote more, so the summary is stale.
    expect(summarizer.get(file, 2)).toBeUndefined();
  });

  it('does not let a failing update callback escape as an unhandled rejection', async () => {
    // The callback runs from the queue, outside any request or timer, so a
    // rejection that escapes here terminates the daemon under Node's default
    // policy. This reproduces the crash: the summary succeeded, the republish
    // that followed it did not.
    const { endpoint } = await stubModel('Refactoring the client.');
    const file = await transcript('sess.jsonl', [
      { type: 'event_msg', payload: { type: 'user_message', message: 'Refactor the client' } },
    ]);

    const escaped: unknown[] = [];
    const onUnhandled = (reason: unknown) => escaped.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      // A republish that rejects, the way one touching a closing store would.
      const summarizer = new AgentSummarizer(
        { endpoint, model: 'test-model' },
        async () => { throw new Error('republish failed'); },
      );
      summarizer.request(file, 1, 'codex');
      await vi.waitFor(() => expect(summarizer.get(file, 1)).toBeDefined());
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }

    expect(escaped).toEqual([]);
  });

  it('leaves the summary absent when no local model answers', async () => {
    const { endpoint } = await stubModel(null);
    const file = await transcript('sess.jsonl', [
      { type: 'event_msg', payload: { type: 'user_message', message: 'Anything' } },
    ]);

    let updates = 0;
    const summarizer = new AgentSummarizer({ endpoint, model: 'test-model' }, () => { updates += 1; });
    summarizer.request(file, 1, 'codex');
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(summarizer.get(file, 1)).toBeUndefined();
    expect(updates).toBe(0);
  });
});
