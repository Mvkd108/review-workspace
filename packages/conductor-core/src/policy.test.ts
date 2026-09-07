import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentEntry, ApprovalKind, PlanStep, TypedActionPlan } from '@review-workspace/conductor-schema';
import { EMPTY_POLICY, authorise, evaluatePlan, requiredApprovals } from './policy.js';
import { beginRun, transition } from './pipeline.js';
import { Executor } from './executor.js';
import { MemoryLeaseStore, WorktreeLeases } from './leases.js';
import { RunStore } from './run-store.js';

const capabilities = {
  canCreateSession: true, canResumeSession: true, canForkSession: false,
  canStream: true, canCancel: true, handlesPermissions: true,
  runtime: 'local' as const, auth: 'subscription' as const,
};

function agent(id: string): AgentEntry {
  return { id, displayName: id, provider: 'test', model: 'test-model', capabilities, roles: ['executor'] };
}

function step(id: string, overrides: Partial<PlanStep> = {}): PlanStep {
  return { id, targetAgentId: 'sol', message: `do ${id}`, dependsOn: [], requiredApprovals: [], ...overrides };
}

function plan(steps: PlanStep[]): TypedActionPlan {
  return { id: 'run-1', command: 'do the thing', steps, createdAt: new Date().toISOString() };
}

describe('required approvals', () => {
  it('collects what the steps declare', () => {
    expect(requiredApprovals(plan([
      step('a', { requiredApprovals: ['write'] }),
      step('b', { requiredApprovals: ['command', 'write'] }),
    ]))).toEqual(['write', 'command']);
  });

  it('derives fan-out from the plan shape rather than trusting the compiler', () => {
    // A plan addressing two agents is a fan-out whether or not it said so, or a
    // compiler that omitted the flag would route around the gate.
    const decision = requiredApprovals(plan([
      step('a', { targetAgentId: 'sol' }),
      step('b', { targetAgentId: 'grok' }),
    ]));
    expect(decision).toContain('fan-out');
  });

  it('does not call a single-agent plan a fan-out', () => {
    expect(requiredApprovals(plan([step('a'), step('b')]))).not.toContain('fan-out');
  });
});

describe('structural admissibility', () => {
  it('refuses a target that is not registered, rather than substituting one', () => {
    const decision = evaluatePlan(plan([step('a', { targetAgentId: 'ghost' })]), [agent('sol')]);
    expect(decision.admissible).toBe(false);
    expect(decision.rejections[0]?.code).toBe('unknown-agent');
    expect(decision.rejections[0]?.detail).toMatch(/must not pick one silently/);
  });

  it('refuses a dependency cycle', () => {
    const decision = evaluatePlan(plan([
      step('a', { dependsOn: ['b'] }),
      step('b', { dependsOn: ['a'] }),
    ]), [agent('sol')]);
    expect(decision.admissible).toBe(false);
    expect(decision.rejections.map((rejection) => rejection.code)).toContain('cyclic-dependency');
  });

  it('refuses a dependency that is not in the plan', () => {
    const decision = evaluatePlan(plan([step('a', { dependsOn: ['nowhere'] })]), [agent('sol')]);
    expect(decision.rejections.map((rejection) => rejection.code)).toContain('unknown-dependency');
  });

  it('refuses two steps writing one worktree', () => {
    // One writer per worktree is a safety rule, so no approval can grant it.
    const decision = evaluatePlan(plan([
      step('a', { worktreePath: 'C:/w/one' }),
      step('b', { worktreePath: 'C:/w/one' }),
    ]), [agent('sol')]);
    expect(decision.admissible).toBe(false);
    expect(decision.rejections.map((rejection) => rejection.code)).toContain('shared-worktree');
  });

  it('allows parallel steps in separate worktrees', () => {
    expect(evaluatePlan(plan([
      step('a', { worktreePath: 'C:/w/one' }),
      step('b', { worktreePath: 'C:/w/two' }),
    ]), [agent('sol')]).admissible).toBe(true);
  });
});

describe('standing policy', () => {
  it('pre-approves a category the operator granted', () => {
    const decision = evaluatePlan(
      plan([step('a', { requiredApprovals: ['write'] })]),
      [agent('sol')],
      { preApproved: ['write'], denied: [] },
    );
    expect(decision.preApproved).toEqual(['write']);
    expect(decision.outstanding).toEqual([]);
  });

  it('never lets final acceptance be pre-approved', () => {
    // The type forbids it and the engine enforces it, because a standing policy
    // may make a run quiet but may not decide the work is acceptable.
    const decision = evaluatePlan(
      plan([step('a', { requiredApprovals: ['final-acceptance'] })]),
      [agent('sol')],
      { preApproved: ['write', 'command'], denied: [] },
    );
    expect(decision.outstanding).toContain('final-acceptance');
    expect(decision.preApproved).not.toContain('final-acceptance');
  });

  it('lets a denial beat a pre-approval of the same category', () => {
    const decision = evaluatePlan(
      plan([step('a', { requiredApprovals: ['command'] })]),
      [agent('sol')],
      { preApproved: ['command'], denied: ['command'] },
    );
    expect(decision.admissible).toBe(false);
    expect(decision.rejections.map((rejection) => rejection.code)).toContain('denied-approval');
  });
});

describe('authorisation immediately before execution', () => {
  const registry = [agent('sol')];

  it('refuses when an approval the plan requires was never granted', () => {
    const result = authorise(plan([step('a', { requiredApprovals: ['write'] })]), registry, []);
    expect(result.authorised).toBe(false);
    if (!result.authorised) expect(result.missing).toEqual(['write']);
  });

  it('authorises once the missing approval is granted', () => {
    const result = authorise(plan([step('a', { requiredApprovals: ['write'] })]), registry, ['write']);
    expect(result.authorised).toBe(true);
  });

  it('refuses a structurally impossible plan whatever was granted', () => {
    const every: ApprovalKind[] = ['planning', 'write', 'command', 'create-worktree', 'fan-out', 'elevated-permission', 'cancellation', 'final-acceptance'];
    const result = authorise(plan([step('a', { targetAgentId: 'ghost' })]), registry, every);
    expect(result.authorised).toBe(false);
  });

  it('refuses a fan-out that was never previewed, even when every declared approval was granted', () => {
    // The gate re-derives what the plan needs. A caller that skipped the preview
    // cannot execute on a stale idea of what was required.
    const twoAgents = plan([step('a', { targetAgentId: 'sol' }), step('b', { targetAgentId: 'grok' })]);
    const result = authorise(twoAgents, [agent('sol'), agent('grok')], [], EMPTY_POLICY);
    expect(result.authorised).toBe(false);
    if (!result.authorised) expect(result.missing).toContain('fan-out');
  });
});

describe('capability requirements control planning', () => {
  const restartSafeAgent = (id: string, restartSafe: boolean, operatorQuestions: boolean): AgentEntry => ({
    ...agent(id),
    capabilities: { ...capabilities, restartSafe, operatorQuestions },
  });

  it('blocks a plan whose step requires restart-safe execution from an agent that cannot prove it', () => {
    const decision = evaluatePlan(
      plan([step('s1-executor-1', { requiresRestartSafe: true })]),
      [restartSafeAgent('sol', false, false)],
    );
    expect(decision.admissible).toBe(false);
    const rejection = decision.rejections.find((entry) => entry.code === 'unsupported-capability');
    expect(rejection).toBeTruthy();
    if (rejection !== undefined) expect(rejection.detail).toMatch(/restart-safe/);
  });

  it('allows a plan whose step requires restart-safe execution from an agent that proves it', () => {
    const decision = evaluatePlan(
      plan([step('s1-executor-1', { requiresRestartSafe: true })]),
      [restartSafeAgent('sol', true, true)],
    );
    expect(decision.admissible).toBe(true);
    expect(decision.rejections).toEqual([]);
  });

  it('blocks a plan whose step requires operator-question continuation from an agent that cannot surface questions', () => {
    const decision = evaluatePlan(
      plan([step('s1-executor-1', { requiresOperatorQuestions: true })]),
      [restartSafeAgent('sol', true, false)],
    );
    expect(decision.admissible).toBe(false);
    const rejection = decision.rejections.find((entry) => entry.code === 'unsupported-capability');
    expect(rejection).toBeTruthy();
    if (rejection !== undefined) expect(rejection.detail).toMatch(/operator-question/);
  });

  it('the executor refuses a capability-requiring plan the same way it refuses any inadmissible plan', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'policy-exec-'));
    const database = new DatabaseSync(join(dataDir, 'conductor.db'));
    const store = new RunStore(database);
    const registry = [restartSafeAgent('sol', false, false)];
    const planUnderTest = plan([step('s1-executor-1', { requiresRestartSafe: true })]);
    const progress = transition(beginRun(planUnderTest), 'awaiting-approval');
    const executor = new Executor({
      adapters: new Map(),
      agents: registry,
      leases: new WorktreeLeases(new MemoryLeaseStore(), { isProcessAlive: () => true }),
      store,
    });
    const result = await executor.run(progress, []);
    expect(result.outcome).toBe('unauthorised');
    database.close();
  });
});
