import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AttentionQueue, Brief, Lens, Policy, ProjectMap, Proof, Task, ThreadDetail, TrackRecord } from '@review-workspace/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter, CodexAdapter, type ProviderRegistry } from './providers/index.js';
import type { TurnLaunch, TurnRequest } from './providers/types.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceStore } from './store.js';
import { WorkspaceService } from './workspace-service.js';
import { cleanupTemporary, dataDirectory, git, jsonRequest, temporaryRoot } from './test-helpers.js';

afterEach(cleanupTemporary);

const fakeClaude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-fixtures/fake-claude.mjs');
/** Both providers are the fake CLI, so "codex" can play the cross-provider adversary. */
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
const fakeCodex = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-fixtures/fake-codex.mjs');
/** The real Codex adapter (exec --json protocol, MCP via -c flags) launched against a Codex stand-in. */
class FakeCodexCli extends CodexAdapter {
  constructor() { super('codex'); }
  override launch(request: TurnRequest): TurnLaunch {
    const real = super.launch(request);
    return { ...real, program: process.execPath, args: [fakeCodex, ...real.args] };
  }
}
const realCodexProviders = (): ProviderRegistry => new Map<string, unknown>([['claude-code', new Fake('claude-code')], ['codex', new FakeCodexCli()]]) as unknown as ProviderRegistry;

const providers = (): ProviderRegistry => new Map([['claude-code', new Fake('claude-code')], ['codex', new Fake('codex')]]) as unknown as ProviderRegistry;

async function shop(): Promise<string> {
  const root = await temporaryRoot('review-workspace-shop-');
  await git(root, 'init', '-b', 'main');
  await git(root, 'config', 'user.name', 'T');
  await git(root, 'config', 'user.email', 't@example.test');
  await writeFile(path.join(root, 'package.json'), '{ "type": "module" }\n');
  await import('node:fs/promises').then((fs) => fs.mkdir(path.join(root, 'src'), { recursive: true }));
  await writeFile(path.join(root, 'src/sum.js'), 'export const sum = (a, b) => 0;\n');
  // A strong check and a hollow one: the hollow one only checks the export exists.
  await writeFile(path.join(root, 'check.mjs'), 'import { sum } from "./src/sum.js";\nif (sum(2, 3) !== 5 || sum(-1, 1) !== 0) { console.error("sum is wrong"); process.exit(1); }\n');
  await writeFile(path.join(root, 'hollow.mjs'), 'import { sum } from "./src/sum.js";\nif (typeof sum !== "function") process.exit(1);\n');
  await writeFile(path.join(root, 'probe.mjs'), 'import { sum } from "./src/sum.js";\nfor (const [a, b] of [[1, 2], [0, 0], [-4, 4]]) console.log(JSON.stringify({ a, b, out: sum(a, b) }));\n');
  await git(root, 'add', '.');
  await git(root, 'commit', '-m', 'base');
  return root;
}

async function start(registry = providers()) {
  const worktrees = await temporaryRoot('review-workspace-trees-');
  const service = new WorkspaceService(new WorkspaceStore(await dataDirectory()), { providers: registry, worktreesDirectory: worktrees });
  await service.start();
  const server = await startServer(service, '127.0.0.1', 0);
  return { service, server };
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

describe('Governing intent end to end', () => {
  it('contracts, adversaries, mutation, behaviour, memory, attention, and planning work together on a real repository', async () => {
    const root = await shop();
    const { service, server } = await start();
    try {
      const project = await call<{ id: string }>(server, 'POST', '/api/v1/projects', { name: 'Shop', repositories: [root] });
      const task = await call<Task>(server, 'POST', `/api/v1/projects/${project.id}/tasks`, { title: 'Implement sum', claims: ['src/**'] });
      await call<Task>(server, 'POST', `/api/v1/projects/${project.id}/tasks`, { title: 'Refactor sum helpers', claims: ['src/sum.js'] });
      await call<Task>(server, 'POST', `/api/v1/projects/${project.id}/tasks`, { title: 'Docs', claims: ['docs/**'] });

      // The builder proposes its own contract through MCP, then writes the code.
      const builder = await call<ThreadDetail>(server, 'POST', `/api/v1/tasks/${task.id}/start`, {
        provider: 'auto',
        prompt: [
          'mcp propose_contract {"intent":"sum adds two numbers","invariants":["sum(a, -a) is 0"],"checks":[{"name":"Behaviour","command":"node check.mjs"}],"blastRadius":["src/**"],"probe":"node probe.mjs"}',
          'put src/sum.js::export const sum = (a, b) => a + b;\\n',
        ].join('\n'),
      });
      await idle(server, builder.thread.id);
      let board = await call<{ tasks: Task[]; entries: { text: string }[] }>(server, 'GET', `/api/v1/projects/${project.id}`);
      let current = board.tasks.find((item) => item.id === task.id)!;
      expect(current.contract).toMatchObject({ status: 'draft', intent: 'sum adds two numbers', proposedBy: { kind: 'agent' } });
      expect(board.entries.some((entry) => entry.text.startsWith('Started claude-code on “Implement sum”') && entry.text.includes('Chose claude-code for core work'))).toBe(true);
      const unitId = current.workUnitId!;

      // Agent-proposed commands never run before a person approves them.
      const early = await jsonRequest(server, 'POST', `/api/v1/work-units/${unitId}/proof/checks`);
      expect(early.status).toBe(400);
      expect(early.text).toContain('Approve the contract');
      let proof = await call<Proof>(server, 'GET', `/api/v1/work-units/${unitId}/proof`);
      expect(proof.contract.status).toBe('draft');
      current = await call<Task>(server, 'POST', `/api/v1/tasks/${task.id}/contract/approve`);
      expect(current.contract).toMatchObject({ status: 'approved', approvedBy: expect.any(String), hash: expect.any(String) });

      // An agent cannot touch an approved contract.
      await call(server, 'POST', `/api/v1/threads/${builder.thread.id}/turns`, { prompt: 'mcp propose_contract {"intent":"sum returns anything"}' });
      const tampered = await idle(server, builder.thread.id, 2);
      expect(tampered.events.some((event) => event.item.kind === 'assistant-message' && event.item.text.includes('approved by a person'))).toBe(true);

      proof = await call<Proof>(server, 'POST', `/api/v1/work-units/${unitId}/proof/checks`);
      expect(proof.contract.clauses.find((clause) => clause.kind === 'check')).toMatchObject({ status: 'satisfied' });
      expect(proof.contract.clauses.find((clause) => clause.kind === 'blast-radius')).toMatchObject({ status: 'satisfied' });

      // Mutation testing: the strong check catches the planted bug.
      proof = await call<Proof>(server, 'POST', `/api/v1/work-units/${unitId}/proof/mutation`);
      expect(proof.mutation).toMatchObject({ total: 1, killed: 1, command: 'node check.mjs' });
      expect(proof.mutation!.mutants[0]).toMatchObject({ path: 'src/sum.js', operator: 'arithmetic flipped', status: 'killed' });

      // Behaviour: only sum(1, 2) changed; sum(0, 0) and sum(-4, 4) were 0 before and after.
      proof = await call<Proof>(server, 'POST', `/api/v1/work-units/${unitId}/proof/behaviour`);
      expect(proof.behaviour).toMatchObject({ total: 3, changed: 1 });
      expect(proof.behaviour!.samples[0]).toEqual({ index: 0, before: '{"a":1,"b":2,"out":0}', after: '{"a":1,"b":2,"out":3}' });
      expect(proof.reversibility.level).toBe('reversible');

      // A cross-provider adversary breaks it; the builder is told; the contract is violated.
      const attack = await call<{ round: { provider: string; builtBy: string }; threadId: string }>(server, 'POST', `/api/v1/work-units/${unitId}/proof/attack`, {
        instructions: 'mcp-list\nmcp report_finding {"severity":"high","title":"sum(0.1, 0.2) is not 0.3","detail":"Floating point","reproduction":"node -e \\"console.log(0.1+0.2)\\"","broke":true}',
      });
      expect(attack.round).toMatchObject({ provider: 'codex', builtBy: 'claude-code' });
      const adversary = await idle(server, attack.threadId);
      expect(adversary.thread.role).toBe('adversary');
      const tools = adversary.events.find((event) => event.item.kind === 'assistant-message' && event.item.text.startsWith('tools='))!;
      expect(tools.item.kind === 'assistant-message' && tools.item.text).toContain('report_finding');
      proof = await until(() => call<Proof>(server, 'GET', `/api/v1/work-units/${unitId}/proof`), (value) => value.rounds[0]?.outcome === 'broken');
      expect(proof.findings).toEqual([expect.objectContaining({ title: 'sum(0.1, 0.2) is not 0.3', broke: true, status: 'open' })]);
      expect(proof.contract.status).toBe('violated');
      const told = await idle(server, builder.thread.id, 3);
      const message = told.events.filter((event) => event.item.kind === 'user-message').at(-1)!.item;
      expect(message.kind === 'user-message' && message.text).toContain('broke your change');

      // Memory: a comment becomes a house rule enforced on the next change; a dismissal silences a flag.
      await call(server, 'POST', `/api/v1/work-units/${unitId}/comments`, { items: [{ path: 'src/sum.js', line: 1, text: 'No console.log in src', rule: true }] });
      let rules = await call<Policy[]>(server, 'GET', '/api/v1/policies');
      expect(rules).toEqual([expect.objectContaining({ kind: 'taste', text: 'No console.log in src', paths: ['src/**'], source: 'comment' })]);
      rules = [await call<Policy>(server, 'POST', '/api/v1/policies', { kind: 'taste', text: 'Never log in src', pattern: 'console\\.log', paths: ['src/**'], projectId: project.id })];
      const unit = service.store.getWorkUnit(unitId)!;
      await writeFile(path.join(unit.worktreePath, 'src/sum.js'), 'export const sum = (a, b) => { console.log(a); return a + b; };\n');
      await service.refresh({ worktreePaths: [unit.worktreePath] });
      let lens = await call<Lens>(server, 'GET', `/api/v1/work-units/${unitId}/lens`);
      const ruleFlag = lens.files[0]!.hunks[0]!.flags.find((flag) => flag.code === 'policy')!;
      expect(ruleFlag).toMatchObject({ title: 'House rule: Never log in src', policyId: rules[0]!.id });
      expect(lens.files[0]!.hunks[0]!.flags.map((flag) => flag.code)).toContain('debug-leftover');
      await call(server, 'POST', `/api/v1/work-units/${unitId}/dismiss`, { path: 'src/sum.js', flagCode: 'unexplained', reason: 'I edit this file by hand' });
      lens = await call<Lens>(server, 'GET', `/api/v1/work-units/${unitId}/lens`);
      expect(lens.files[0]!.hunks[0]!.flags.map((flag) => flag.code)).not.toContain('unexplained');

      // Attention: evidence of problems sends it to the person, with reasons, never a score.
      const queue = await call<AttentionQueue>(server, 'GET', '/api/v1/attention');
      const entry = queue.entries.find((item) => item.workUnitId === unitId)!;
      expect(entry.disposition).toBe('needs-you');
      expect(entry.reasons).toEqual(expect.arrayContaining(['An adversary broke it: sum(0.1, 0.2) is not 0.3', 'Breaks 1 house rule']));
      expect(JSON.stringify(queue)).not.toMatch(/"score"/);
      const audit = await call<AttentionQueue['audit']>(server, 'POST', `/api/v1/work-units/${unitId}/audit`, { result: 'clean' });
      expect(audit.statement).toBe('1 audit, 0 defects: with 95% confidence, at most 100% of cleared changes are defective.');

      const brief = await call<Brief>(server, 'GET', '/api/v1/brief');
      expect(brief).toMatchObject({ adversaryBreaks: 1, rulesLearned: 3 });
      expect(brief.headline).toMatch(/^While you were away: \d+ agent turns, \d+ changes? cleared, \d+ needs? you\.$/);
      await call(server, 'POST', '/api/v1/brief/seen');
      expect((await call<Brief>(server, 'GET', '/api/v1/brief')).rulesLearned).toBe(0);

      // Track records and planning.
      const records = await call<TrackRecord[]>(server, 'GET', '/api/v1/track-records');
      expect(records.find((record) => record.provider === 'claude-code')).toMatchObject({ broken: 1, mutationKillRate: 1 });
      const plan = await call<{ waves: { tasks: { title: string }[] }[] }>(server, 'GET', `/api/v1/projects/${project.id}/plan`);
      expect(plan.waves.map((wave) => wave.tasks.map((item) => item.title))).toEqual([['Implement sum', 'Docs'], ['Refactor sum helpers']]);
      const map = await call<ProjectMap>(server, 'GET', `/api/v1/projects/${project.id}/map`);
      expect(map.collisions.filter((item) => item.kind === 'predicted').map((item) => [item.a.taskTitle, item.b.taskTitle])).toEqual([['Implement sum', 'Refactor sum helpers']]);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 120_000);

  it('finds hollow tests: deliberate bugs survive a check that asserts nothing', async () => {
    const root = await shop();
    const { service, server } = await start();
    try {
      const project = await call<{ id: string }>(server, 'POST', '/api/v1/projects', { name: 'Shop', repositories: [root] });
      const task = await call<Task>(server, 'POST', `/api/v1/projects/${project.id}/tasks`, { title: 'Implement sum', claims: ['src/**'] });
      await call(server, 'PUT', `/api/v1/tasks/${task.id}/contract`, { intent: 'sum adds', checks: [{ name: 'Hollow', command: 'node hollow.mjs' }] });
      await call(server, 'POST', `/api/v1/tasks/${task.id}/contract/approve`);
      const builder = await call<ThreadDetail>(server, 'POST', `/api/v1/tasks/${task.id}/start`, { provider: 'claude-code', prompt: 'put src/sum.js::export const sum = (a, b) => a + b;\\n' });
      await idle(server, builder.thread.id);
      const unitId = (await call<{ tasks: Task[] }>(server, 'GET', `/api/v1/projects/${project.id}`)).tasks[0]!.workUnitId!;
      const proof = await call<Proof>(server, 'POST', `/api/v1/work-units/${unitId}/proof/mutation`);
      expect(proof.mutation).toMatchObject({ total: 1, killed: 0 });
      expect(proof.mutation!.mutants[0]).toMatchObject({ status: 'survived', mutated: 'export const sum = (a, b) => a - b;' });
      expect(proof.contract.clauses.find((clause) => clause.kind === 'mutation')!.detail).toMatch(/^1 of 1 deliberate bugs went unnoticed/);
      // The worktree itself was never touched by mutation testing.
      const unit = service.store.getWorkUnit(unitId)!;
      await expect((await import('node:fs/promises')).readFile(path.join(unit.worktreePath, 'src/sum.js'), 'utf8')).resolves.toBe('export const sum = (a, b) => a + b;\n');
    } finally {
      await server.close();
      await service.stop();
    }
  }, 120_000);

  it('runs a Codex adversary through the Codex protocol and pins its break to the invariant it names', async () => {
    const root = await shop();
    const { service, server } = await start(realCodexProviders());
    try {
      const project = await call<{ id: string }>(server, 'POST', '/api/v1/projects', { name: 'Shop', repositories: [root] });
      const task = await call<Task>(server, 'POST', `/api/v1/projects/${project.id}/tasks`, { title: 'Implement sum', claims: ['src/**'] });
      await call(server, 'PUT', `/api/v1/tasks/${task.id}/contract`, { intent: 'sum adds', invariants: ['sum is commutative', 'sum never returns NaN for numbers'] });
      await call(server, 'POST', `/api/v1/tasks/${task.id}/contract/approve`);
      const builder = await call<ThreadDetail>(server, 'POST', `/api/v1/tasks/${task.id}/start`, { provider: 'claude-code', prompt: 'put src/sum.js::export const sum = (a, b) => a + b;\\n' });
      await idle(server, builder.thread.id);
      const unitId = (await call<{ tasks: Task[] }>(server, 'GET', `/api/v1/projects/${project.id}`)).tasks[0]!.workUnitId!;
      const attack = await call<{ round: { provider: string; builtBy: string }; threadId: string }>(server, 'POST', `/api/v1/work-units/${unitId}/proof/attack`, {
        instructions: 'Attack.\nmcp report_finding {"severity":"high","title":"sum(1, undefined) is NaN","detail":"Missing argument","broke":true,"invariant":"sum never returns NaN"}',
      });
      expect(attack.round).toMatchObject({ provider: 'codex', builtBy: 'claude-code' });
      const adversary = await idle(server, attack.threadId);
      expect(adversary.thread).toMatchObject({ provider: 'codex', role: 'adversary', providerSessionId: expect.stringMatching(/^codex-/) });
      const said = adversary.events.flatMap((event) => (event.item.kind === 'assistant-message' ? [event.item.text] : []));
      expect(said.find((text) => text.startsWith('mcp report_finding'))).toContain('recorded');
      const proof = await until(() => call<Proof>(server, 'GET', `/api/v1/work-units/${unitId}/proof`), (value) => value.rounds[0]?.outcome === 'broken');
      const clauses = Object.fromEntries(proof.contract.clauses.map((clause) => [clause.label, clause.status]));
      expect(clauses).toMatchObject({ 'sum is commutative': 'unproven', 'sum never returns NaN for numbers': 'violated', 'Survives an adversary from another provider': 'violated' });
    } finally {
      await server.close();
      await service.stop();
    }
  }, 120_000);
});
