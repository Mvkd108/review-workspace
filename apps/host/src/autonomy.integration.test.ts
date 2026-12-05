import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HousekeepingReport, HousekeepingStatus, Project, Proof, Task, ThreadDetail } from '@review-workspace/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { HousekeepingService } from './housekeeping.js';
import { runGit } from './process.js';
import { ClaudeCodeAdapter, type ProviderRegistry } from './providers/index.js';
import type { TurnLaunch, TurnRequest } from './providers/types.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceStore } from './store.js';
import { WorkspaceService } from './workspace-service.js';
import { cleanupTemporary, dataDirectory, git, jsonRequest, temporaryRoot } from './test-helpers.js';

afterEach(cleanupTemporary, 30_000);

const fakeClaude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-fixtures/fake-claude.mjs');
class Fake extends ClaudeCodeAdapter {
  constructor(kindName: 'claude-code' | 'codex') {
    super('claude');
    (this as { kind: string }).kind = kindName;
  }
  override launch(request: TurnRequest): TurnLaunch {
    const real = super.launch(request);
    return { ...real, program: process.execPath, args: [fakeClaude, ...real.args] };
  }
}
const providers = (): ProviderRegistry => new Map([['claude-code', new Fake('claude-code')], ['codex', new Fake('codex')]]) as unknown as ProviderRegistry;

async function shop(): Promise<string> {
  const root = await temporaryRoot('review-workspace-shop-');
  await git(root, 'init', '-b', 'main');
  await git(root, 'config', 'user.name', 'T');
  await git(root, 'config', 'user.email', 't@example.test');
  await mkdir(path.join(root, 'src'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), '{ "type": "module" }\n');
  await writeFile(path.join(root, 'src/sum.js'), 'export const sum = (a, b) => 0;\n');
  await git(root, 'add', '.');
  await git(root, 'commit', '-m', 'base');
  return root;
}

async function start() {
  const worktrees = await temporaryRoot('review-workspace-trees-');
  const service = new WorkspaceService(new WorkspaceStore(await dataDirectory()), { providers: providers(), worktreesDirectory: worktrees });
  await service.start();
  const server = await startServer(service, '127.0.0.1', 0);
  return { service, server, worktrees };
}

async function until<T>(read: () => Promise<T>, accept: (value: T) => boolean, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!accept(value)) {
    if (Date.now() > deadline) throw new Error(`timed out: ${JSON.stringify(value).slice(0, 1_500)}`);
    await new Promise((resolve) => setTimeout(resolve, 80));
    value = await read();
  }
  return value;
}
const body = <T>(response: { text: string; status: number }) => {
  if (response.status >= 400) throw new Error(`${response.status} ${response.text}`);
  return (response.text ? JSON.parse(response.text) : undefined) as T;
};
const call = async <T>(server: ReviewServer, method: string, url: string, payload?: unknown) => body<T>(await jsonRequest(server, method, url, payload));
const idle = (server: ReviewServer, id: string, turns = 1) => until(() => call<ThreadDetail>(server, 'GET', `/api/v1/threads/${id}`),
  (value) => value.thread.status === 'idle' && value.events.filter((event) => event.item.kind === 'turn-finished').length >= turns);
const board = (server: ReviewServer, projectId: string) => call<{ project: Project; tasks: Task[]; entries: { kind: string; text: string }[] }>(server, 'GET', `/api/v1/projects/${projectId}`);

/** A project with one task whose builder has written a change. */
async function built(server: ReviewServer, root: string, prompt = 'put src/sum.js::export const sum = (a, b) => a + b;\\n') {
  const project = await call<Project>(server, 'POST', '/api/v1/projects', { name: 'Shop', repositories: [root] });
  const task = await call<Task>(server, 'POST', `/api/v1/projects/${project.id}/tasks`, { title: 'Implement sum', claims: ['src/**'] });
  const builder = await call<ThreadDetail>(server, 'POST', `/api/v1/tasks/${task.id}/start`, { provider: 'claude-code', prompt });
  await idle(server, builder.thread.id);
  const current = (await board(server, project.id)).tasks.find((item) => item.id === task.id)!;
  return { project, task: current, builder, unitId: current.workUnitId! };
}

describe('Auto-attack', () => {
  it('starts a cross-provider adversary when a task moves to review, once per diff', async () => {
    const root = await shop();
    const { service, server } = await start();
    try {
      const { project, task, unitId } = await built(server, root);
      await call<Task>(server, 'PATCH', `/api/v1/tasks/${task.id}`, { status: 'review' });
      const proof = await until(() => call<Proof>(server, 'GET', `/api/v1/work-units/${unitId}/proof`), (value) => value.rounds.length === 1);
      expect(proof.rounds[0]).toMatchObject({ trigger: 'auto', provider: 'codex', builtBy: 'claude-code' });
      await idle(server, proof.rounds[0]!.threadId);
      await until(() => call<Proof>(server, 'GET', `/api/v1/work-units/${unitId}/proof`), (value) => value.rounds[0]!.outcome !== 'running');
      expect((await board(server, project.id)).entries.some((entry) => entry.text.startsWith('The task moved to review, so I started a codex adversary'))).toBe(true);

      // Back to work and to review with the same diff: no second round.
      await call<Task>(server, 'PATCH', `/api/v1/tasks/${task.id}`, { status: 'in-progress' });
      await call<Task>(server, 'PATCH', `/api/v1/tasks/${task.id}`, { status: 'review' });
      expect(await service.proof.autoAttack(task.id)).toBe('already-attacked');
      expect((await call<Proof>(server, 'GET', `/api/v1/work-units/${unitId}/proof`)).rounds).toHaveLength(1);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);

  it('waits for the builder to finish when it moves its own task to review mid-turn', async () => {
    const root = await shop();
    const { service, server } = await start();
    try {
      const project = await call<Project>(server, 'POST', '/api/v1/projects', { name: 'Shop', repositories: [root] });
      const task = await call<Task>(server, 'POST', `/api/v1/projects/${project.id}/tasks`, { title: 'Implement sum', claims: ['src/**'] });
      const builder = await call<ThreadDetail>(server, 'POST', `/api/v1/tasks/${task.id}/start`, {
        provider: 'claude-code',
        prompt: ['put src/sum.js::export const sum = (a, b) => a + b;\\n', `mcp update_task {"taskId":"${task.id}","status":"review"}`].join('\n'),
      });
      await idle(server, builder.thread.id);
      expect((await board(server, project.id)).tasks[0]!.status).toBe('review');
      const proof = await until(() => call<Proof>(server, 'GET', `/api/v1/work-units/${builder.thread.workUnitId}/proof`), (value) => value.rounds.length === 1);
      expect(proof.rounds[0]).toMatchObject({ trigger: 'auto', provider: 'codex' });
      await idle(server, proof.rounds[0]!.threadId);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);

  it('respects the project switch and the limit of automatic rounds', async () => {
    const root = await shop();
    const { service, server } = await start();
    try {
      const { project, task } = await built(server, root);
      const updated = await call<Project>(server, 'PATCH', `/api/v1/projects/${project.id}`, { settings: { autoAttack: false, maxAutoRounds: 99 } });
      expect(updated.settings).toEqual({ autoAttack: false, maxAutoRounds: 10 });
      await call<Task>(server, 'PATCH', `/api/v1/tasks/${task.id}`, { status: 'review' });
      expect(await service.proof.autoAttack(task.id)).toBe('off');

      await call<Project>(server, 'PATCH', `/api/v1/projects/${project.id}`, { settings: { autoAttack: true, maxAutoRounds: 0 } });
      expect(await service.proof.autoAttack(task.id)).toBe('limit');
      expect(await service.proof.autoAttack(task.id)).toBe('limit');
      const blockers = (await board(server, project.id)).entries.filter((entry) => entry.kind === 'blocker' && entry.text.includes('automatic adversary round'));
      expect(blockers).toHaveLength(1);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);
});

describe('Housekeeping', () => {
  it('removes only what the host made and the policy lets go', async () => {
    const root = await shop();
    const { service, server, worktrees } = await start();
    try {
      const { unitId, builder } = await built(server, root);
      // Two more turns: three checkpoints.
      await call(server, 'POST', `/api/v1/threads/${builder.thread.id}/turns`, { prompt: 'put src/a.js::a\\n' });
      await idle(server, builder.thread.id, 2);
      await call(server, 'POST', `/api/v1/threads/${builder.thread.id}/turns`, { prompt: 'put src/b.js::b\\n' });
      await idle(server, builder.thread.id, 3);
      const unit = service.store.getWorkUnit(unitId)!;
      await until(async () => service.store.listCheckpoints(unitId).length, (count) => count === 3);

      // Scratch checkouts as the host makes them: detached worktrees with linked dependencies.
      const scratch = path.join(worktrees, '.scratch');
      const dependencies = await temporaryRoot('review-workspace-deps-');
      await writeFile(path.join(dependencies, 'keep.txt'), 'keep');
      for (const key of ['adversary-1', 'adversary-2', 'adversary-3', 'mutation-old', 'mutation-new']) {
        const dir = path.join(scratch, unitId, key);
        await mkdir(path.dirname(dir), { recursive: true });
        await runGit(unit.worktreePath, ['worktree', 'add', '--detach', dir, 'HEAD'], 60_000);
        await symlink(dependencies, path.join(dir, 'node_modules'));
      }
      const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      await utimes(path.join(scratch, unitId, 'mutation-old'), old, old);
      await mkdir(path.join(scratch, 'gone-unit', 'probe'), { recursive: true });
      const run = path.join(service.store.dataDirectory, 'run');
      await mkdir(run, { recursive: true });
      await writeFile(path.join(run, 'stale-turn.json'), '{}');
      await writeFile(path.join(run, 'notes.txt'), 'not ours');

      const housekeeping = new HousekeepingService({ store: service.store, scratchRoot: scratch, runDirectory: run, anyRunning: () => false }, { maxCheckpointsPerUnit: 1 });
      const pending = housekeeping.status().pending;
      expect(pending.dryRun).toBe(true);
      expect(pending.actions.map((action) => action.kind).sort()).toEqual(['checkpoints', 'run-file', 'scratch', 'scratch', 'scratch', 'scratch']);
      expect(existsSync(path.join(scratch, unitId, 'adversary-1'))).toBe(true);

      const report = await housekeeping.run();
      expect(report.errors).toEqual([]);
      expect(existsSync(path.join(scratch, unitId, 'adversary-1'))).toBe(false);
      expect(existsSync(path.join(scratch, unitId, 'adversary-2'))).toBe(true);
      expect(existsSync(path.join(scratch, unitId, 'adversary-3'))).toBe(true);
      expect(existsSync(path.join(scratch, unitId, 'mutation-old'))).toBe(false);
      expect(existsSync(path.join(scratch, unitId, 'mutation-new'))).toBe(true);
      expect(existsSync(path.join(scratch, 'gone-unit'))).toBe(false);
      expect(await readFile(path.join(dependencies, 'keep.txt'), 'utf8')).toBe('keep');
      expect(existsSync(unit.worktreePath)).toBe(true);
      expect(existsSync(path.join(run, 'stale-turn.json'))).toBe(false);
      expect(existsSync(path.join(run, 'notes.txt'))).toBe(true);

      // The oldest two checkpoints are gone from the database and from git.
      expect(service.store.listCheckpoints(unitId).map((checkpoint) => checkpoint.id)).toEqual([`${unitId}:3`]);
      const refs = await runGit(unit.worktreePath, ['for-each-ref', '--format=%(refname)', `refs/review-workspace/checkpoints/${unitId}`], 10_000);
      expect(refs.stdout.trim().split('\n')).toEqual([`refs/review-workspace/checkpoints/${unitId}/3`]);
      const worktreeList = await runGit(unit.worktreePath, ['worktree', 'list', '--porcelain'], 10_000);
      expect(worktreeList.stdout).not.toContain('adversary-1');

      // A second run finds nothing to do.
      expect((await housekeeping.run()).actions).toEqual([]);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);

  it('reports and runs over HTTP', async () => {
    const { service, server } = await start();
    try {
      const status = await call<HousekeepingStatus>(server, 'GET', '/api/v1/housekeeping');
      expect(status.last).toBeUndefined();
      expect(status.policy).toMatchObject({ keepAdversaryCheckouts: 2, maxCheckpointsPerUnit: 300 });
      const report = await call<HousekeepingReport>(server, 'POST', '/api/v1/housekeeping');
      expect(report.dryRun).toBe(false);
      expect((await call<HousekeepingStatus>(server, 'GET', '/api/v1/housekeeping')).last?.at).toBe(report.at);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);
});
