import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentEntry, PlanStep, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { AgentAdapter } from './adapter.js';
import { Executor } from './executor.js';
import { MemoryLeaseStore, WorktreeLeases } from './leases.js';
import { beginRun, planRecovery, transition } from './pipeline.js';
import { ConductorStore } from './store.js';

const temporary: string[] = [];
afterEach(async () => {
  for (const directory of temporary.splice(0)) {
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

async function store(): Promise<ConductorStore> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'conductor-exec-'));
  temporary.push(directory);
  return new ConductorStore(directory);
}

const capabilities = {
  canCreateSession: true, canResumeSession: true, canForkSession: false,
  canStream: true, canCancel: true, handlesPermissions: true,
  runtime: 'local' as const, auth: 'subscription' as const,
};

function agent(id: string): AgentEntry {
  return { id, displayName: id, provider: 'test', model: `${id}-model`, capabilities, roles: ['executor'] };
}

/** An adapter whose whole session emits one scripted sequence. */
function scripted(id: string, events: { kind: 'output' | 'question' | 'finished' | 'failed'; text?: string }[]): AgentAdapter {
  let counter = 0;
  return {
    id,
    capabilities: () => capabilities,
    createSession: async () => ({ sessionId: `${id}-session-${(counter += 1)}` }),
    resumeSession: async () => {},
    async *send(sessionId) {
      for (const event of events) {
        yield { id: `${sessionId}-${event.kind}`, runId: '', stepId: '', at: new Date().toISOString(), ...event };
      }
    },
    cancel: async () => {},
  };
}

function step(id: string, overrides: Partial<PlanStep> = {}): PlanStep {
  return { id, targetAgentId: 'sol', message: 'go', dependsOn: [], requiredApprovals: [], ...overrides };
}

function plan(steps: PlanStep[]): TypedActionPlan {
  return { id: `run-${Math.random().toString(36).slice(2, 8)}`, command: 'go', steps, createdAt: new Date().toISOString() };
}

const finishes = scripted('sol', [{ kind: 'output', text: 'working' }, { kind: 'finished' }]);

function executor(conductor: ConductorStore, adapters: [string, AgentAdapter][], agents = [agent('sol')]) {
  return new Executor({
    adapters: new Map(adapters),
    agents,
    leases: new WorktreeLeases(new MemoryLeaseStore(), { isProcessAlive: () => true }),
    store: conductor.runs,
  });
}

describe('running an approved plan', () => {
  it('refuses to execute without the approvals the plan requires', async () => {
    // The gate is re-checked here, so a caller that skipped the preview still
    // cannot execute.
    const conductor = await store();
    const progress = transition(beginRun(plan([step('a', { requiredApprovals: ['write'] })])), 'awaiting-approval');
    const result = await executor(conductor, [['sol', finishes]]).run(progress, []);

    expect(result.outcome).toBe('unauthorised');
    if (result.outcome === 'unauthorised') expect(result.missing).toEqual(['write']);
    conductor.close();
  });

  it('runs a plan to completion once approved and persists the record', async () => {
    const conductor = await store();
    const progress = transition(beginRun(plan([step('a'), step('b', { dependsOn: ['a'] })])), 'awaiting-approval');
    const result = await executor(conductor, [['sol', finishes]]).run(progress, []);

    expect(result.outcome).toBe('complete');
    const reloaded = conductor.runs.load(progress.run.id);
    expect(reloaded?.run.state).toBe('complete');
    expect(reloaded?.steps.map((entry) => entry.phase)).toEqual(['finished', 'finished']);
    conductor.close();
  });

  it('does not run a dependent when its dependency failed', async () => {
    const conductor = await store();
    const fails = scripted('sol', [{ kind: 'failed', text: 'nope' }]);
    const progress = transition(beginRun(plan([step('a'), step('b', { dependsOn: ['a'] })])), 'awaiting-approval');
    const result = await executor(conductor, [['sol', fails]]).run(progress, []);

    expect(result.outcome).toBe('failed');
    const reloaded = conductor.runs.load(progress.run.id);
    expect(reloaded?.steps.find((entry) => entry.stepId === 'b')?.phase).toBe('skipped');
    conductor.close();
  });

  it('fails a step whose agent has no adapter rather than choosing another', async () => {
    const conductor = await store();
    const progress = transition(beginRun(plan([step('a', { targetAgentId: 'sol' })])), 'awaiting-approval');
    const result = await executor(conductor, [], [agent('sol')]).run(progress, []);

    expect(result.outcome).toBe('failed');
    conductor.close();
  });
});

describe('questions during a run', () => {
  it('keeps going when an implementer question is answered inside the framework', async () => {
    // Only the executor asks; the prompter and reviewer run clean. Adapters are
    // keyed by agent, so the asking step needs its own agent.
    const conductor = await store();
    const asks = scripted('grok', [{ kind: 'question', text: 'which timeout?' }, { kind: 'finished' }]);
    const progress = transition(beginRun(plan([
      step('s1-prompter'),
      step('s2-executor', { targetAgentId: 'grok', dependsOn: ['s1-prompter'] }),
      step('s3-reviewer', { dependsOn: ['s2-executor'] }),
    ])), 'awaiting-approval');

    const result = await executor(conductor, [['sol', finishes], ['grok', asks]], [agent('sol'), agent('grok')])
      .run(progress, ['fan-out']);
    expect(result.outcome).toBe('complete');
    conductor.close();
  });

  it('blocks when the prompter asks, because nothing sits above it to answer', async () => {
    const conductor = await store();
    const asks = scripted('sol', [{ kind: 'question', text: 'what am I planning?' }, { kind: 'finished' }]);
    const progress = transition(beginRun(plan([
      step('s1-prompter'), step('s2-executor', { dependsOn: ['s1-prompter'] }), step('s3-reviewer', { dependsOn: ['s2-executor'] }),
    ])), 'awaiting-approval');

    const result = await executor(conductor, [['sol', asks]]).run(progress, []);
    expect(result.outcome).toBe('blocked');
    if (result.outcome === 'blocked') expect(result.question.askedByRole).toBe('prompter');
    conductor.close();
  });

  it('blocks the run when the question has to reach the operator', async () => {
    // No reviewer or prompter in this plan, so nobody else can answer.
    const conductor = await store();
    const asks = scripted('sol', [{ kind: 'question', text: 'ship it?' }, { kind: 'finished' }]);
    const progress = transition(beginRun(plan([step('s1-executor')])), 'awaiting-approval');

    const result = await executor(conductor, [['sol', asks]]).run(progress, []);
    expect(result.outcome).toBe('blocked');
    if (result.outcome === 'blocked') expect(result.route.to).toBe('operator');
    expect(conductor.runs.load(progress.run.id)?.run.state).toBe('blocked');
    conductor.close();
  });
});

describe('worktree leases during a run', () => {
  it('fails a step whose worktree is already held rather than writing anyway', async () => {
    const conductor = await store();
    const leases = new WorktreeLeases(new MemoryLeaseStore(), { isProcessAlive: () => true });
    leases.acquire('C:/w/one', 'other-run', 'other-step');

    const progress = transition(beginRun(plan([step('a', { worktreePath: 'C:/w/one', requiredApprovals: ['write'] })])), 'awaiting-approval');
    const result = await new Executor({
      adapters: new Map([['sol', finishes]]), agents: [agent('sol')], leases, store: conductor.runs,
    }).run(progress, ['write']);

    expect(result.outcome).toBe('failed');
    conductor.close();
  });

  it('releases the worktree after the step, so a later run can take it', async () => {
    const conductor = await store();
    const leases = new WorktreeLeases(new MemoryLeaseStore(), { isProcessAlive: () => true });
    const progress = transition(beginRun(plan([step('a', { worktreePath: 'C:/w/one', requiredApprovals: ['write'] })])), 'awaiting-approval');

    await new Executor({
      adapters: new Map([['sol', finishes]]), agents: [agent('sol')], leases, store: conductor.runs,
    }).run(progress, ['write']);

    expect(leases.held()).toEqual([]);
    conductor.close();
  });
});

describe('restart', () => {
  it('reloads an unfinished run and refuses to resend its dispatched step', async () => {
    // Simulates a crash between the dispatch record and the outcome: the store
    // has `dispatched` with no finish, which is exactly the ambiguous window.
    const conductor = await store();
    const progress = transition(beginRun(plan([step('a'), step('b', { dependsOn: ['a'] })])), 'awaiting-approval');
    conductor.runs.save(transition(progress, 'running'));
    conductor.runs.recordDispatch(progress.run.id, 'a', new Date().toISOString(), 'session-7');
    conductor.close();

    const reopened = new ConductorStore(conductor.dataDirectory);
    const unfinished = reopened.runs.listUnfinished();
    expect(unfinished).toHaveLength(1);

    const recovery = planRecovery(unfinished[0]!);
    expect(recovery.resumable).toEqual([]);
    expect(recovery.ambiguous).toEqual([{ stepId: 'a', sessionId: 'session-7', dispatchedAt: expect.any(String) }]);
    reopened.close();
  });

  it('does not list a finished run as needing a decision', async () => {
    const conductor = await store();
    const progress = transition(beginRun(plan([step('a')])), 'awaiting-approval');
    await executor(conductor, [['sol', finishes]]).run(progress, []);

    expect(conductor.runs.listUnfinished()).toEqual([]);
    conductor.close();
  });
});
