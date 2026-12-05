import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type { Thread, ThreadDetail, ThreadStreamEvent } from '@review-workspace/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter, type ProviderAdapter, type ProviderRegistry } from './providers/index.js';
import type { TurnLaunch, TurnRequest } from './providers/types.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceStore } from './store.js';
import { WorkspaceService } from './workspace-service.js';
import { cleanupTemporary, dataDirectory, jsonRequest, rawRequest, registerUnit, repository, snapshotBody, viewOf } from './test-helpers.js';

afterEach(cleanupTemporary);

const fakeClaude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-fixtures/fake-claude.mjs');

/** The real Claude Code adapter, launched through Node against the fake CLI so tests are platform-neutral. */
class FakeClaudeAdapter extends ClaudeCodeAdapter {
  constructor(private readonly script = fakeClaude) { super('claude'); }
  override launch(request: TurnRequest): TurnLaunch {
    const real = super.launch(request);
    return { ...real, program: process.execPath, args: [this.script, ...real.args] };
  }
}

class MissingBinaryAdapter extends ClaudeCodeAdapter {
  constructor() { super('review-workspace-no-such-agent-binary'); }
}

function providers(adapter: ProviderAdapter = new FakeClaudeAdapter()): ProviderRegistry {
  return new Map([['claude-code', adapter]]);
}

async function start(registry = providers(), dataDir?: string): Promise<{ service: WorkspaceService; server: ReviewServer; dataDir: string }> {
  const resolved = dataDir ?? await dataDirectory();
  const service = new WorkspaceService(new WorkspaceStore(resolved), { providers: registry });
  await service.start();
  const server = await startServer(service, '127.0.0.1', 0);
  return { service, server, dataDir: resolved };
}

async function waitFor<T>(read: () => Promise<T>, accept: (value: T) => boolean, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!accept(value)) {
    if (Date.now() > deadline) throw new Error(`timed out; last value: ${JSON.stringify(value).slice(0, 600)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    value = await read();
  }
  return value;
}

async function detail(server: ReviewServer, id: string): Promise<ThreadDetail> {
  const response = await jsonRequest(server, 'GET', `/api/v1/threads/${id}`);
  expect(response.status).toBe(200);
  return JSON.parse(response.text) as ThreadDetail;
}

const idle = (value: ThreadDetail) => value.thread.status === 'idle';

describe('Managed threads', () => {
  it('runs a turn in the worktree, persists ordered events, and resumes the provider session', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const unit = await registerUnit(server, root);
      const created = await jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', prompt: 'write agent.txt please' });
      expect(created.status).toBe(201);
      const thread = (JSON.parse(created.text) as ThreadDetail).thread;
      expect(thread.runtimeMode).toBe('auto-accept-edits');
      expect(thread.title).toBe('write agent.txt please');

      const first = await waitFor(() => detail(server, thread.id), idle);
      expect(first.thread.lastTurnOutcome).toBe('completed');
      expect(first.thread.providerSessionId).toMatch(/^[0-9a-f-]{36}$/);
      expect(first.events.map((event) => event.seq)).toEqual(first.events.map((_, index) => index + 1));
      expect(first.events.map((event) => event.item.kind)).toEqual(['user-message', 'turn-started', 'assistant-message', 'tool-call', 'tool-result', 'turn-finished']);
      const reply = first.events.find((event) => event.item.kind === 'assistant-message')!.item;
      expect(reply).toMatchObject({ text: 'new mode=acceptEdits prompt=write agent.txt please' });

      // The agent's edit is ordinary Git evidence, judged like any other change.
      expect(await readFile(path.join(root, 'agent.txt'), 'utf8')).toContain('fake agent');
      await service.refresh({ worktreePaths: [unit.worktreePath] });
      expect(viewOf(await snapshotBody(server), unit.id).change?.files.map((file) => file.path)).toContain('agent.txt');

      const followUp = await jsonRequest(server, 'POST', `/api/v1/threads/${thread.id}/turns`, { prompt: 'and again', runtimeMode: 'plan' });
      expect(followUp.status).toBe(202);
      const second = await waitFor(() => detail(server, thread.id), (value) => idle(value) && value.events.length > first.events.length);
      const lastReply = [...second.events].reverse().find((event) => event.item.kind === 'assistant-message')!.item;
      expect(lastReply).toMatchObject({ text: 'resumed mode=plan prompt=and again' });
      expect(second.thread.runtimeMode).toBe('plan');
      expect(second.thread.providerSessionId).toBe(first.thread.providerSessionId);

      const listed = JSON.parse((await jsonRequest(server, 'GET', `/api/v1/work-units/${unit.id}/threads`)).text) as Thread[];
      expect(listed.map((item) => item.id)).toEqual([thread.id]);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 30_000);

  it('reports a running turn as agent activity, refuses a concurrent turn, and stops on request', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const unit = await registerUnit(server, root);
      const created = JSON.parse((await jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', prompt: 'sleep' })).text) as ThreadDetail;
      expect(created.thread.status).toBe('running');

      const working = await waitFor(() => snapshotBody(server), (snapshot) => viewOf(snapshot, unit.id).agentActivity.state === 'working');
      expect(viewOf(working, unit.id).agentActivity.sessions[0]).toMatchObject({ agentLabel: 'claude-code', lastTurnComplete: false });

      const concurrent = await jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', prompt: 'second' });
      expect(concurrent.status).toBe(409);

      const stopped = await jsonRequest(server, 'POST', `/api/v1/threads/${created.thread.id}/stop`);
      expect(stopped.status).toBe(200);
      expect((JSON.parse(stopped.text) as Thread)).toMatchObject({ status: 'idle', lastTurnOutcome: 'interrupted' });
      const after = await detail(server, created.thread.id);
      expect(after.events.at(-1)?.item).toMatchObject({ kind: 'turn-finished', outcome: 'interrupted' });
      await waitFor(() => snapshotBody(server), (snapshot) => viewOf(snapshot, unit.id).agentActivity.state !== 'working');
    } finally {
      await server.close();
      await service.stop();
    }
  }, 30_000);

  it('streams thread events over SSE with replay after a sequence number', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const unit = await registerUnit(server, root);
      const created = JSON.parse((await jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', prompt: 'hello' })).text) as ThreadDetail;
      await waitFor(() => detail(server, created.thread.id), idle);
      const controller = new AbortController();
      const response = await fetch(`${server.url}/api/v1/threads/${created.thread.id}/events?after=2`, { signal: controller.signal });
      expect(response.headers.get('content-type')).toBe('text/event-stream');
      const reader = response.body!.getReader();
      let text = '';
      while (!text.includes('turn-finished')) text += new TextDecoder().decode((await reader.read()).value);
      controller.abort();
      const messages = text.split('\n\n').filter((block) => block.includes('data: ')).map((block) => JSON.parse(block.slice(block.indexOf('data: ') + 6)) as ThreadStreamEvent);
      expect(messages[0]?.type).toBe('thread.updated');
      const seqs = messages.flatMap((message) => message.type === 'thread.event' ? [message.event.seq] : []);
      expect(seqs[0]).toBe(3);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 30_000);

  it('records a failed turn with the provider error, including a missing binary', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const unit = await registerUnit(server, root);
      const created = JSON.parse((await jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', prompt: 'crash' })).text) as ThreadDetail;
      const failed = await waitFor(() => detail(server, created.thread.id), idle);
      expect(failed.events.at(-1)?.item).toMatchObject({ kind: 'turn-finished', outcome: 'failed', detail: 'fatal: simulated provider crash' });
    } finally {
      await server.close();
      await service.stop();
    }

    const missing = await start(providers(new MissingBinaryAdapter()));
    try {
      const unit = await registerUnit(missing.server, await repository());
      const created = JSON.parse((await jsonRequest(missing.server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', prompt: 'hi' })).text) as ThreadDetail;
      const failed = await waitFor(() => detail(missing.server, created.thread.id), idle);
      expect(failed.thread.lastTurnOutcome).toBe('failed');
      expect(JSON.stringify(failed.events.at(-1)?.item)).toContain('REVIEW_WORKSPACE_CLAUDE_BIN');
    } finally {
      await missing.server.close();
      await missing.service.stop();
    }
  }, 30_000);

  it('validates input and refuses archived units, unknown providers, and unsafe model names', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const unit = await registerUnit(server, root);
      const base = `/api/v1/work-units/${unit.id}/threads`;
      expect((await jsonRequest(server, 'POST', base, { provider: 'claude-code', prompt: '  ' })).status).toBe(400);
      expect((await jsonRequest(server, 'POST', base, { provider: 'cursor', prompt: 'hi' })).status).toBe(400);
      expect((await jsonRequest(server, 'POST', base, { provider: 'claude-code', prompt: 'hi', runtimeMode: 'yolo' })).status).toBe(400);
      expect((await jsonRequest(server, 'POST', base, { provider: 'claude-code', prompt: 'hi', model: 'opus; rm -rf /' })).status).toBe(400);
      expect((await jsonRequest(server, 'GET', '/api/v1/threads/nope')).status).toBe(404);
      await jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/archive`);
      expect((await jsonRequest(server, 'POST', base, { provider: 'claude-code', prompt: 'hi' })).status).toBe(404);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 30_000);

  it('refuses cross-origin mutations, including preflight-free text/plain posts', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const unit = await registerUnit(server, root);
      const evil = await rawRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, {
        headers: { origin: 'http://evil.example', 'content-type': 'text/plain' },
        body: JSON.stringify({ provider: 'claude-code', prompt: 'write pwned.txt', runtimeMode: 'full-access' }),
      });
      expect(evil.status).toBe(403);
      expect(service.threads.list(unit.id)).toEqual([]);
      const local = await rawRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, {
        headers: { origin: 'http://127.0.0.1:5173', 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'claude-code', prompt: 'hi' }),
      });
      expect(local.status).toBe(201);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 30_000);

  it('marks a turn cut off by a host restart as interrupted', async () => {
    const root = await repository();
    const first = await start();
    let threadId = '';
    try {
      const unit = await registerUnit(first.server, root);
      threadId = (JSON.parse((await jsonRequest(first.server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', prompt: 'hello' })).text) as ThreadDetail).thread.id;
      await waitFor(() => detail(first.server, threadId), idle);
    } finally {
      await first.server.close();
      await first.service.stop();
    }
    // Simulate a host that died mid-turn.
    const db = new DatabaseSync(path.join(first.dataDir, 'review-workspace.db'));
    db.prepare("UPDATE threads SET status = 'running' WHERE id = ?").run(threadId);
    db.close();

    const second = await start(providers(), first.dataDir);
    try {
      const recovered = await detail(second.server, threadId);
      expect(recovered.thread).toMatchObject({ status: 'idle', lastTurnOutcome: 'interrupted' });
      expect(recovered.events.at(-1)?.item).toMatchObject({ kind: 'turn-finished', outcome: 'interrupted' });
    } finally {
      await second.server.close();
      await second.service.stop();
    }
  }, 30_000);
});
