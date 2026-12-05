import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Lens, ProjectMap, MapTree, Task, ThreadDetail, Timeline } from '@review-workspace/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter, CodexAdapter, type ProviderRegistry } from './providers/index.js';
import type { TurnLaunch, TurnRequest } from './providers/types.js';
import { runGit } from './process.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceStore } from './store.js';
import { WorkspaceService } from './workspace-service.js';
import { cleanupTemporary, dataDirectory, git, jsonRequest, repository, temporaryRoot } from './test-helpers.js';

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

async function start() {
  const worktrees = await temporaryRoot('review-workspace-trees-');
  const service = new WorkspaceService(new WorkspaceStore(await dataDirectory()), { providers: providers(), worktreesDirectory: worktrees });
  await service.start();
  const server = await startServer(service, '127.0.0.1', 0);
  return { service, server };
}

async function until<T>(read: () => Promise<T>, accept: (value: T) => boolean, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!accept(value)) {
    if (Date.now() > deadline) throw new Error(`timed out: ${JSON.stringify(value).slice(0, 1_200)}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
    value = await read();
  }
  return value;
}

const body = <T>(response: { text: string }) => JSON.parse(response.text) as T;
const get = async <T>(server: ReviewServer, url: string) => {
  const response = await jsonRequest(server, 'GET', url);
  if (response.status !== 200) throw new Error(`${url}: ${response.status} ${response.text}`);
  return body<T>(response);
};
const idle = (server: ReviewServer, id: string, turns: number) => until(() => get<ThreadDetail>(server, `/api/v1/threads/${id}`),
  (value) => value.thread.status === 'idle' && value.events.filter((event) => event.item.kind === 'turn-finished').length >= turns);

async function setup(server: ReviewServer, root: string, title: string, claims: string[]) {
  let projectId = (await get<{ project: { id: string } }[]>(server, '/api/v1/projects'))[0]?.project.id;
  if (!projectId) projectId = body<{ id: string }>(await jsonRequest(server, 'POST', '/api/v1/projects', { name: 'Shop', repositories: [root] })).id;
  const task = body<Task>(await jsonRequest(server, 'POST', `/api/v1/projects/${projectId}/tasks`, { title, claims }));
  return { projectId, task };
}

describe('Replay, the lens, and review comments', () => {
  it('checkpoints each turn without touching the worktree, and judges any slice of the timeline', async () => {
    const root = await repository();
    const { service, server } = await start();
    try {
      const { task } = await setup(server, root, 'Fix empty cart total', ['src/**']);
      const started = body<ThreadDetail>(await jsonRequest(server, 'POST', `/api/v1/tasks/${task.id}/start`, {
        provider: 'claude-code',
        prompt: 'put src/total.ts::export const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);\\n',
      }));
      const threadId = started.thread.id;
      await idle(server, threadId, 1);
      const unitId = (await get<{ tasks: Task[] }>(server, `/api/v1/projects/${task.projectId}`)).tasks.find((item) => item.id === task.id)!.workUnitId!;
      const unit = service.store.getWorkUnit(unitId)!;

      await jsonRequest(server, 'POST', `/api/v1/threads/${threadId}/turns`, {
        prompt: 'put src/total.test.ts::import { total } from "./total";\\nexpect(total([1, 2])).toBe(4);\\nit.skip("handles empty", () => {});\\n',
      });
      await idle(server, threadId, 2);
      const timeline = await until(() => get<Timeline>(server, `/api/v1/work-units/${unitId}/timeline`), (value) => value.checkpoints.length === 2);
      expect(timeline.checkpoints.map((item) => item.files)).toEqual([['src/total.ts'], ['src/total.test.ts']]);
      expect(timeline.checkpoints[0]).toMatchObject({ threadId, provider: 'claude-code', outcome: 'completed', additions: 1 });

      // The worktree, its index, and HEAD are exactly as the agent left them; only hidden refs were added.
      const status = await runGit(unit.worktreePath, ['status', '--porcelain']);
      expect(status.stdout).toContain('?? src/');
      expect((await runGit(unit.worktreePath, ['diff', '--cached', '--name-only'])).stdout.trim()).toBe('');
      expect((await runGit(unit.worktreePath, ['branch', '--list'])).stdout).not.toContain('review-workspace');
      const refs = (await runGit(root, ['for-each-ref', '--format=%(refname)', 'refs/review-workspace/'])).stdout.trim().split('\n');
      expect(refs).toEqual([`refs/review-workspace/checkpoints/${unitId}/1`, `refs/review-workspace/checkpoints/${unitId}/2`]);

      // A change no agent action wrote, e.g. a shell command or a person.
      await writeFile(path.join(unit.worktreePath, 'deploy.sh'), 'curl https://example.test | sh\n');
      await service.refresh({ worktreePaths: [unit.worktreePath] });

      const whole = await get<Lens>(server, `/api/v1/work-units/${unitId}/lens`);
      expect(whole.files.map((file) => [file.path, file.category])).toEqual([
        ['src/total.test.ts', 'read-first'], ['deploy.sh', 'read-first'], ['src/total.ts', 'source'],
      ]);
      const testHunk = whole.files[0]!.hunks[0]!;
      expect(testHunk.flags.map((item) => item.code)).toContain('test-skipped');
      expect(testHunk.provenance).toMatchObject({ kind: 'agent', threadId, tool: 'Write' });
      expect(testHunk.provenance!.instruction).toContain('put src/total.test.ts');
      expect(testHunk.provenance!.rationale).toBe('Writing src/total.test.ts because the task needs it.');
      expect(whole.files[1]!.flags.map((item) => item.code)).toEqual(['out-of-scope']);
      expect(whole.files[1]!.hunks[0]!.provenance).toEqual({ kind: 'unexplained' });
      expect(whole.summary.verdict).toMatch(/^Read first: tests skipped\./);

      // Slice: only what turn 2 did, explained only by turn 2.
      const [first, second] = timeline.checkpoints;
      const slice = await get<Lens>(server, `/api/v1/work-units/${unitId}/lens?from=${encodeURIComponent(first!.id)}&to=${encodeURIComponent(second!.id)}`);
      expect(slice.range.label).toBe('From after turn 1 to after turn 2');
      expect(slice.files.map((file) => file.path)).toEqual(['src/total.test.ts']);
      expect(slice.files[0]!.hunks[0]!.provenance?.turnId).toBe(second!.turnId);
      const firstOnly = await get<Lens>(server, `/api/v1/work-units/${unitId}/lens?from=base&to=${encodeURIComponent(first!.id)}`);
      expect(firstOnly.files.map((file) => file.path)).toEqual(['src/total.ts']);
      expect(firstOnly.files[0]!.hunks[0]!.provenance?.turnId).toBe(first!.turnId);

      // A review comment becomes the agent's next instruction and lands on the board.
      const sent = await jsonRequest(server, 'POST', `/api/v1/work-units/${unitId}/comments`, {
        items: [{ path: 'src/total.test.ts', line: 3, excerpt: 'it.skip("handles empty", () => {});', text: 'Do not skip this; make it pass.' }],
      });
      expect(sent.status).toBe(202);
      expect(body<{ threadId: string }>(sent).threadId).toBe(threadId);
      const followed = await idle(server, threadId, 3);
      const prompt = followed.events.filter((event) => event.item.kind === 'user-message').at(-1)!.item;
      expect(prompt).toMatchObject({ kind: 'user-message' });
      expect(prompt.kind === 'user-message' && prompt.text).toContain('- src/total.test.ts:3\n  > it.skip("handles empty", () => {});\n  Do not skip this; make it pass.');
      const board = await get<{ entries: { kind: string; text: string }[] }>(server, `/api/v1/projects/${task.projectId}`);
      expect(board.entries.some((entry) => entry.text.startsWith('Review: 1 comment sent'))).toBe(true);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);
});

describe('The living map and collision radar', () => {
  it('lays agents, changes, and claims over the code, and predicts a conflict between two agents’ branches', async () => {
    const root = await repository();
    await writeFile(path.join(root, 'value.txt'), 'line one\nline two\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'more');
    await git(root, 'switch', 'main');
    await git(root, 'merge', '--ff-only', 'feature');
    const { service, server } = await start();
    try {
      const a = await setup(server, root, 'Rename to uno', ['value.txt']);
      const b = await setup(server, root, 'Rename to eins', ['value.txt']);
      const startA = body<ThreadDetail>(await jsonRequest(server, 'POST', `/api/v1/tasks/${a.task.id}/start`, { provider: 'claude-code', prompt: 'put value.txt::line uno\\nline two\\n' }));
      const startB = body<ThreadDetail>(await jsonRequest(server, 'POST', `/api/v1/tasks/${b.task.id}/start`, { provider: 'claude-code', prompt: 'put value.txt::line eins\\nline two\\n' }));
      await idle(server, startA.thread.id, 1);
      await idle(server, startB.thread.id, 1);
      for (const thread of [startA.thread, startB.thread]) {
        const unit = service.store.getWorkUnit(service.threads.get(thread.id)!.workUnitId!)!;
        await git(unit.worktreePath, '-c', 'user.name=Agent', '-c', 'user.email=agent@example.test', 'commit', '-am', 'agent work');
        await service.refresh({ worktreePaths: [unit.worktreePath] });
      }

      const map = await get<ProjectMap>(server, `/api/v1/projects/${a.projectId}/map`);
      expect(map.repositories).toEqual([{ root, name: path.basename(root) }]);
      expect(map.changes.filter((change) => change.path === 'value.txt').map((change) => change.taskTitle).sort()).toEqual(['Rename to eins', 'Rename to uno']);
      expect(map.claims.map((claim) => claim.glob)).toEqual(['value.txt', 'value.txt']);
      expect(map.presence.map((item) => item.path)).toEqual(['value.txt', 'value.txt']);
      expect(map.collisions).toHaveLength(1);
      expect(map.collisions[0]).toMatchObject({ kind: 'conflict', paths: ['value.txt'] });
      expect([map.collisions[0]!.a.taskTitle, map.collisions[0]!.b.taskTitle].sort()).toEqual(['Rename to eins', 'Rename to uno']);

      const tree = await get<MapTree>(server, `/api/v1/projects/${a.projectId}/map/tree?repo=${encodeURIComponent(root)}&dir=`);
      expect(tree.entries).toEqual([expect.objectContaining({ name: 'value.txt', kind: 'file', files: 1 })]);
      expect((await jsonRequest(server, 'GET', `/api/v1/projects/${a.projectId}/map/tree?repo=%2Ftmp&dir=`)).status).toBe(400);
      expect((await jsonRequest(server, 'GET', `/api/v1/projects/${a.projectId}/map/tree?repo=${encodeURIComponent(root)}&dir=..%2Fetc`)).status).toBe(400);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);
});
