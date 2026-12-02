import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import type { Approval, ProjectOverview, Task, ThreadDetail } from '@review-workspace/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthService } from './auth.js';
import { claimsOverlap } from './board.js';
import { ClaudeCodeAdapter, CodexAdapter, type ProviderRegistry } from './providers/index.js';
import type { TurnLaunch, TurnRequest } from './providers/types.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceStore } from './store.js';
import { WorkspaceService } from './workspace-service.js';
import { cleanupTemporary, dataDirectory, jsonRequest, repository, temporaryRoot } from './test-helpers.js';

afterEach(cleanupTemporary);

const fakeClaude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-fixtures/fake-claude.mjs');

class FakeClaudeAdapter extends ClaudeCodeAdapter {
  constructor() { super('claude'); }
  override launch(request: TurnRequest): TurnLaunch {
    const real = super.launch(request);
    return { ...real, program: process.execPath, args: [fakeClaude, ...real.args] };
  }
}

const providers = (): ProviderRegistry => new Map<'claude-code' | 'codex', ClaudeCodeAdapter | CodexAdapter>([['claude-code', new FakeClaudeAdapter()], ['codex', new CodexAdapter('codex')]]);

async function start(): Promise<{ service: WorkspaceService; server: ReviewServer; worktrees: string; auth: AuthService }> {
  const worktrees = await temporaryRoot('review-workspace-trees-');
  const service = new WorkspaceService(new WorkspaceStore(await dataDirectory()), { providers: providers(), worktreesDirectory: worktrees });
  await service.start();
  const auth = new AuthService(service.store);
  const server = await startServer(service, '127.0.0.1', 0, { auth });
  return { service, server, worktrees, auth };
}

async function waitFor<T>(read: () => Promise<T>, accept: (value: T) => boolean, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!accept(value)) {
    if (Date.now() > deadline) throw new Error(`timed out; last value: ${JSON.stringify(value).slice(0, 1_500)}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
    value = await read();
  }
  return value;
}

const body = <T>(response: { text: string }) => JSON.parse(response.text) as T;
const overview = async (server: ReviewServer, id: string) => body<ProjectOverview>(await jsonRequest(server, 'GET', `/api/v1/projects/${id}`));
const detail = async (server: ReviewServer, id: string) => body<ThreadDetail>(await jsonRequest(server, 'GET', `/api/v1/threads/${id}`));
const texts = (value: ThreadDetail) => value.events.flatMap((event) => event.item.kind === 'assistant-message' ? [event.item.text] : []);

async function project(server: ReviewServer, root: string): Promise<string> {
  const created = await jsonRequest(server, 'POST', '/api/v1/projects', { name: 'Billing', description: 'Invoices and payments', repositories: [root] });
  expect(created.status).toBe(201);
  return body<{ id: string }>(created).id;
}

describe('claims', () => {
  it('treats nested and identical paths as overlapping and siblings as separate', () => {
    expect(claimsOverlap('src/**', 'src/api/x.ts')).toBe(true);
    expect(claimsOverlap('src/api/**', 'src/api/**')).toBe(true);
    expect(claimsOverlap('src/api/**', 'src/web/**')).toBe(false);
  });
});

describe('Projects, tasks, and the shared board', () => {
  it('starts an agent on a task in a new branch and worktree, and lets it work the board over MCP', async () => {
    const root = await repository();
    const { service, server, worktrees } = await start();
    try {
      const projectId = await project(server, root);
      const other = body<Task>(await jsonRequest(server, 'POST', `/api/v1/projects/${projectId}/tasks`, { title: 'Refactor API client', claims: ['src/api/**'] }));
      const task = body<Task>(await jsonRequest(server, 'POST', `/api/v1/projects/${projectId}/tasks`, { title: 'Add retry to API', description: 'Exponential backoff.' }));
      expect(task).toMatchObject({ status: 'todo', repositoryRoot: root });

      const prompt = [
        'write retry.ts',
        'mcp whoami {}',
        'mcp claim_paths {"paths":["src/api/retry.ts"]}',
        'mcp post_update {"kind":"decision","text":"Using jittered backoff."}',
        'mcp update_task {"taskId":"' + task.id + '","status":"review"}',
      ].join('\n');
      const started = await jsonRequest(server, 'POST', `/api/v1/tasks/${task.id}/start`, { provider: 'claude-code', prompt });
      expect(started.status).toBe(201);
      const thread = body<ThreadDetail>(started).thread;
      expect(thread).toMatchObject({ role: 'worker', projectId, taskId: task.id });

      const done = await waitFor(() => detail(server, thread.id), (value) => value.thread.status === 'idle');
      const said = texts(done);
      expect(said.some((line) => line.startsWith('preamble=You are an agent working on one task'))).toBe(true);
      expect(said.find((line) => line.startsWith('mcp whoami'))).toContain(`"taskId": "${task.id}"`);
      expect(said.find((line) => line.startsWith('mcp claim_paths'))).toContain(other.id);

      const board = await waitFor(() => overview(server, projectId), (value) => value.tasks.some((item) => item.id === task.id && item.status === 'review'));
      const finished = board.tasks.find((item) => item.id === task.id)!;
      expect(finished.workUnitId).toBeTruthy();
      expect(finished.claims).toEqual(['src/api/retry.ts']);
      expect(finished.assigneeThreadId).toBe(thread.id);
      const unit = service.store.getWorkUnit(finished.workUnitId!)!;
      expect(unit.worktreePath.startsWith(worktrees)).toBe(true);
      expect(unit.branch).toMatch(/^rw\/add-retry-to-api-[0-9a-f]{6}$/);
      expect(existsSync(path.join(unit.worktreePath, 'retry.ts'))).toBe(true);
      expect(existsSync(path.join(root, 'retry.ts'))).toBe(false);
      expect(board.needsYou.map((item) => item.kind)).toContain('task-review');
      const decision = board.entries.find((entry) => entry.kind === 'decision')!;
      expect(decision).toMatchObject({ text: 'Using jittered backoff.', taskId: task.id, actor: { kind: 'agent', threadId: thread.id } });
      expect(board.entries.some((entry) => entry.kind === 'claim' && entry.text.includes('overlaps'))).toBe(true);
      expect(board.workUnits.map((item) => item.workUnitId)).toContain(unit.id);
      expect(board.counts.openTasks).toBe(2);

      const summaries = body<{ project: { id: string }; counts: ProjectOverview['counts'] }[]>(await jsonRequest(server, 'GET', '/api/v1/projects'));
      expect(summaries[0]).toMatchObject({ project: { id: projectId }, counts: { openTasks: 2 } });
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);

  it('runs an orchestrator that creates a task, starts a sub-agent, and is woken with its result', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const projectId = await project(server, root);
      const prompt = [
        'mcp-list',
        'mcp create_task {"title":"Write the changelog","claims":["CHANGELOG.md"]}',
        'mcp start_agent {"taskId":"$TASK","provider":"claude-code","prompt":"write CHANGELOG.md"}',
        'mcp start_agent {"taskId":"$TASK","provider":"claude-code","runtimeMode":"full-access"}',
      ].join('\n');
      const started = await jsonRequest(server, 'POST', `/api/v1/projects/${projectId}/orchestrator`, { provider: 'claude-code', prompt });
      expect(started.status).toBe(202);
      const orchestrator = body<ThreadDetail>(started).thread;
      expect(orchestrator).toMatchObject({ role: 'orchestrator', runtimeMode: 'plan', projectId });
      expect(orchestrator.workUnitId).toBeUndefined();

      const woken = await waitFor(() => detail(server, orchestrator.id), (value) => value.thread.status === 'idle' && texts(value).some((line) => line.includes('prompt=[workspace] Agent')));
      const said = texts(woken);
      expect(said.find((line) => line.startsWith('tools='))).toContain('start_agent');
      expect(said.find((line) => line.startsWith('tools='))).not.toContain('approval_prompt');
      expect(said.find((line) => line.startsWith('mcp start_agent:'))).toContain('"role": "worker"');
      expect(said.find((line) => line.startsWith('mcp start_agent error'))).toMatch(/Full access needs a person|already working/);
      expect(said.find((line) => line.includes('prompt=[workspace] Agent'))).toContain('Write the changelog');

      const board = await overview(server, projectId);
      const worker = board.threads.find((thread) => thread.role === 'worker')!;
      expect(worker.parentThreadId).toBe(orchestrator.id);
      expect(worker.createdBy).toMatchObject({ kind: 'agent', threadId: orchestrator.id });
      expect(board.tasks[0]!.createdBy).toMatchObject({ kind: 'agent', role: 'orchestrator' });

      // A person's follow-up goes to the same orchestrator and resumes its session.
      await jsonRequest(server, 'POST', `/api/v1/projects/${projectId}/orchestrator`, { provider: 'claude-code', prompt: 'status please' });
      const followed = await waitFor(() => detail(server, orchestrator.id), (value) => value.thread.status === 'idle' && texts(value).some((line) => line.includes('prompt=status please')));
      expect(texts(followed).find((line) => line.includes('prompt=status please'))).toMatch(/^resumed/);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);

  it('holds a supervised agent until a person allows or denies the tool', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const unit = body<{ id: string }>(await jsonRequest(server, 'POST', '/api/v1/work-units', { task: 'Supervised', worktreePath: root, baseRef: 'main' }));
      const create = (prompt: string) => jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'claude-code', runtimeMode: 'supervised', prompt });
      const first = body<ThreadDetail>(await create('ask-permission rm -rf build'));
      const pending = await waitFor(async () => body<Approval[]>(await jsonRequest(server, 'GET', '/api/v1/approvals?status=pending')), (list) => list.length === 1);
      expect(pending[0]).toMatchObject({ threadId: first.thread.id, toolName: 'Bash', summary: 'Bash: rm -rf build', status: 'pending' });
      expect((await jsonRequest(server, 'POST', `/api/v1/approvals/${pending[0]!.id}`, { decision: 'allow' })).status).toBe(200);
      const allowed = await waitFor(() => detail(server, first.thread.id), (value) => value.thread.status === 'idle');
      expect(texts(allowed)).toContain('permission=allow');
      expect(allowed.events.map((event) => event.item.kind)).toEqual(expect.arrayContaining(['approval-requested', 'approval-resolved']));
      expect((await jsonRequest(server, 'POST', `/api/v1/approvals/${pending[0]!.id}`, { decision: 'deny' })).status).toBe(409);

      const second = body<ThreadDetail>(await jsonRequest(server, 'POST', `/api/v1/threads/${first.thread.id}/turns`, { prompt: 'ask-permission git push --force' }));
      const next = await waitFor(async () => body<Approval[]>(await jsonRequest(server, 'GET', '/api/v1/approvals?status=pending')), (list) => list.length === 1);
      await jsonRequest(server, 'POST', `/api/v1/approvals/${next[0]!.id}`, { decision: 'deny', message: 'Never force-push.' });
      const denied = await waitFor(() => detail(server, first.thread.id), (value) => value.thread.status === 'idle' && texts(value).some((line) => line.startsWith('permission=deny')));
      expect(texts(denied)).toContain('permission=deny message=Never force-push.');
      void second;

      // Codex cannot route approvals through `codex exec`, so supervised is refused rather than faked.
      const codex = await jsonRequest(server, 'POST', `/api/v1/work-units/${unit.id}/threads`, { provider: 'codex', runtimeMode: 'supervised', prompt: 'hi' });
      expect(codex.status).toBe(400);
      expect(codex.text).toContain('cannot ask for approvals');
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);

  it('refuses MCP calls without a live agent token', async () => {
    const { service, server } = await start();
    try {
      const none = await rawPost(server, '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), {});
      expect(none.status).toBe(401);
      const bad = await rawPost(server, '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), { authorization: 'Bearer nope' });
      expect(bad.status).toBe(401);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 30_000);
});

/** A raw request with full control of Host, Origin, and cookies, which fetch does not allow. */
function rawPost(server: ReviewServer, pathname: string, payload: string | undefined, headers: Record<string, string>, method = 'POST'): Promise<{ status: number; text: string; headers: http.IncomingHttpHeaders }> {
  const url = new URL(server.url);
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: url.hostname, port: url.port, path: pathname, method, headers: { 'content-type': 'application/json', ...headers } }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, text, headers: response.headers }));
    });
    request.on('error', reject);
    request.end(payload);
  });
}

describe('Team access', () => {
  it('lets the local owner in without sign-in and requires a token from anyone addressing the host by another name', async () => {
    const { service, server, auth } = await start();
    try {
      const teamHost = { host: 'devbox.team:4317' };
      expect((await rawPost(server, '/api/v1/workspace', undefined, teamHost, 'GET')).status).toBe(401);
      expect((await rawPost(server, '/api/v1/session', undefined, {}, 'GET')).text).toContain('"local":true');

      const owner = await jsonRequest(server, 'POST', '/api/v1/users', { name: 'Ada' });
      expect(owner.status).toBe(201);
      const { token, user } = body<{ token: string; user: { id: string; role: string } }>(owner);
      expect(user.role).toBe('member');
      expect(token).toMatch(/^rw_[0-9a-f]{48}$/);

      expect((await rawPost(server, '/api/v1/session', JSON.stringify({ token: 'rw_wrong' }), teamHost)).status).toBe(401);
      const signIn = await rawPost(server, '/api/v1/session', JSON.stringify({ token }), teamHost);
      expect(signIn.status).toBe(200);
      const cookie = String(signIn.headers['set-cookie']).split(';')[0]!;
      expect(String(signIn.headers['set-cookie'])).toMatch(/HttpOnly; SameSite=Strict/);

      const asAda = { ...teamHost, cookie };
      expect((await rawPost(server, '/api/v1/workspace', undefined, asAda, 'GET')).status).toBe(200);
      // Same-origin page of the team host may write; another site may not, even with the cookie.
      expect((await rawPost(server, '/api/v1/projects', JSON.stringify({ name: 'X', repositories: [] }), { ...asAda, origin: 'http://devbox.team:4317' })).status).toBe(400);
      expect((await rawPost(server, '/api/v1/projects', JSON.stringify({ name: 'X', repositories: [] }), { ...asAda, origin: 'http://evil.example' })).status).toBe(403);
      // Members cannot manage users.
      expect((await rawPost(server, '/api/v1/users', JSON.stringify({ name: 'Mallory' }), asAda)).status).toBe(403);

      // Revocation: rotating the token ends the old one.
      auth.rotateToken(user.id);
      expect((await rawPost(server, '/api/v1/workspace', undefined, asAda, 'GET')).status).toBe(401);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 30_000);
});
