import { describe, expect, it } from 'vitest';
import type { PlanStep, TypedActionPlan } from '@review-workspace/conductor-schema';
import { blocksRun, routeQuestion, type AgentQuestion } from './questions.js';

function step(id: string): PlanStep {
  return { id, targetAgentId: 'sol', message: 'go', dependsOn: [], requiredApprovals: [] };
}

function plan(ids: string[]): TypedActionPlan {
  return { id: 'run-1', command: 'go', steps: ids.map(step), createdAt: new Date().toISOString() };
}

function question(overrides: Partial<AgentQuestion> = {}): AgentQuestion {
  return { runId: 'run-1', stepId: 's2-executor', askedByRole: 'executor', text: 'which timeout?', ...overrides };
}

const full = plan(['s1-prompter', 's2-executor', 's3-reviewer']);

describe('routing an implementer question', () => {
  it('sends it to the reviewer rather than the operator', () => {
    // The operator asked to be left alone except at planning and review, so the
    // framework answers its own implementers.
    const route = routeQuestion(question(), full);
    expect(route.to).toBe('reviewer');
    expect(blocksRun(route)).toBe(false);
  });

  it('falls back to the prompter when the framework has no reviewer', () => {
    const route = routeQuestion(question(), plan(['s1-prompter', 's2-executor']));
    expect(route.to).toBe('planner');
    expect(blocksRun(route)).toBe(false);
  });

  it('reaches the operator when the framework has neither', () => {
    const route = routeQuestion(question(), plan(['s1-executor']));
    expect(route.to).toBe('operator');
    expect(blocksRun(route)).toBe(true);
  });
});

describe('what reaches the operator', () => {
  it('routes a scope change to the operator even with a reviewer available', () => {
    // Approving a plan is approving its scope, so changing it is never delegated.
    const route = routeQuestion(question({ changesScope: true }), full);
    expect(route.to).toBe('operator');
    expect(route.reason).toMatch(/scope/);
  });

  it('routes an escalated question to the operator, and cannot loop', () => {
    const route = routeQuestion(question({ escalatedFrom: 's3-reviewer' }), full);
    expect(route.to).toBe('operator');
    expect(route.reason).toMatch(/s3-reviewer/);
  });

  it('routes a planner or reviewer question straight to the operator', () => {
    // There is nobody above them to ask.
    for (const role of ['prompter', 'reviewer'] as const) {
      expect(routeQuestion(question({ askedByRole: role }), full).to).toBe('operator');
    }
  });
});

describe('what stops the run', () => {
  it('blocks only on an operator question', () => {
    expect(blocksRun(routeQuestion(question(), full))).toBe(false);
    expect(blocksRun(routeQuestion(question({ changesScope: true }), full))).toBe(true);
  });
});
