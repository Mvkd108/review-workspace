import { describe, expect, it } from 'vitest';
import type { AgentCapabilities, AgentEntry, TypedActionPlan } from '@review-workspace/conductor-schema';
import { assemblePlan, interpretRequest, parseRequest, resolveName } from './controller.js';
import { evaluatePlan, requiredApprovals } from './policy.js';
import { readySteps, beginRun, transition } from './pipeline.js';

const CAPABILITIES: AgentCapabilities = {
  canCreateSession: true, canResumeSession: true, canForkSession: true,
  canStream: true, canCancel: true, handlesPermissions: true,
  runtime: 'cloud', auth: 'subscription',
};

function agent(id: string, displayName = id, model = id): AgentEntry {
  return {
    id, displayName, provider: 'openai', model, capabilities: CAPABILITIES,
    roles: ['prompter', 'reviewer', 'executor', 'controller'],
  };
}

const AGENTS = [
  agent('astra', 'Astra', 'gpt-astra'),
  agent('terra', 'Terra', 'gpt-terra'),
  agent('opus', 'Opus', 'gpt-opus'),
  agent('fable', 'Fable', 'gpt-fable'),
];

/** Two agents sharing the display name "Terra", to exercise ambiguity. */
const TWO_TERRA = [
  agent('astra', 'Astra', 'gpt-astra'),
  agent('terra-1', 'Terra', 'gpt-terra'),
  agent('terra-2', 'Terra', 'gpt-terra'),
  agent('opus', 'Opus', 'gpt-opus'),
];

const WORKTREES = ['C:\\w\\impl-1', 'C:\\w\\impl-2'];

function options(request: string, worktrees = WORKTREES) {
  return {
    planId: 'plan-1',
    request,
    worktrees,
    defaults: { planner: 'astra', implementer: 'terra', reviewer: 'opus' },
  };
}

describe('controller request parsing', () => {
  it('extracts planner, implementer fan-out, reviewer, and the objective', () => {
    const parsed = parseRequest('Use Astra to plan, two Terra workers to implement separate parts, and Opus or Fable to review: add retry handling');
    expect(parsed.planner).toBe('Astra');
    expect(parsed.implementers).toEqual({ name: 'Terra', count: 2 });
    expect(parsed.reviewer).toBe('Opus or Fable');
    expect(parsed.objective).toBe('add retry handling');
  });

  it('falls back to defaults when a role is not named', () => {
    const result = interpretRequest('Add retry handling', AGENTS, options('Add retry handling'));
    expect(result.outcome).toBe('plan');
    if (result.outcome === 'plan') {
      const targets = result.plan.steps.map((step) => step.targetAgentId);
      expect(targets).toEqual(['astra', 'terra', 'opus']);
    }
  });
});

describe('controller routing and ambiguity', () => {
  it('routes each step to the exact named model', () => {
    const result = interpretRequest('Use Astra to plan, Terra to implement, and Opus to review: add retry handling', AGENTS, options('x'));
    expect(result.outcome).toBe('plan');
    if (result.outcome === 'plan') {
      expect(result.plan.steps.map((step) => step.targetAgentId)).toEqual(['astra', 'terra', 'opus']);
      expect(result.decision.admissible).toBe(true);
    }
  });

  it('stops with a question when a name matches more than one agent', () => {
    const result = interpretRequest('Use Terra to implement: add retry handling', TWO_TERRA, options('x'));
    expect(result.outcome).toBe('question');
    if (result.outcome === 'question') {
      expect(result.options?.sort()).toEqual(['terra-1', 'terra-2']);
      expect(result.text).toMatch(/matches 2 registered agents/);
    }
  });

  it('stops with a question when the operator offers an X or Y choice', () => {
    const result = interpretRequest('Use Astra to plan, Terra to implement, and Opus or Fable to review: add retry handling', AGENTS, options('x'));
    expect(result.outcome).toBe('question');
    if (result.outcome === 'question') {
      expect(result.options?.sort()).toEqual(['fable', 'opus']);
    }
  });

  it('rejects an unknown model with the catalogue in the reply', () => {
    const result = interpretRequest('Use Ghost to plan: add retry handling', AGENTS, options('x'));
    expect(result.outcome).toBe('rejected');
    if (result.outcome === 'rejected') {
      expect(result.reason).toMatch(/No registered agent matches "Ghost"/);
      expect(result.available).toContain('astra');
    }
  });

  it('resolves aliases from the operator vocabulary', () => {
    const result = resolveName('sol', AGENTS, { sol: 'astra' });
    expect(result.status === 'agent' && result.agent.id).toBe('astra');
  });
});

describe('controller plan validation', () => {
  it('never returns a plan whose steps are unvalidated free-form output', () => {
    // A controller that emitted garbage steps would be rejected by the same
    // policy engine the executor relies on, before anything could dispatch.
    const freeForm = {
      id: 'run-x', command: 'anything', createdAt: new Date().toISOString(),
      steps: [
        { id: 'a', targetAgentId: 'ghost', message: 'go', dependsOn: [], requiredApprovals: [] },
      ],
    };
    const decision = evaluatePlan(freeForm, AGENTS);
    expect(decision.admissible).toBe(false);
    expect(decision.rejections.some((rejection) => rejection.code === 'unknown-agent')).toBe(true);
  });

  it('marks parallel implementers as fan-out derived from the plan shape', () => {
    const result = interpretRequest('Use Astra to plan, two Terra workers to implement separate parts, and Opus to review: add retry handling', AGENTS, options('x'));
    expect(result.outcome).toBe('plan');
    if (result.outcome === 'plan') {
      expect(result.decision.outstanding).toContain('fan-out');
      expect(result.plan.steps.filter((step) => step.id.startsWith('s2-'))).toHaveLength(2);
    }
  });

  it('rejects two writers on one worktree', () => {
    // Malicious or buggy controller output: both implementers point at the
    // same worktree. The policy engine refuses it structurally.
    const plan: TypedActionPlan = {
      id: 'run-x', command: 'x', createdAt: new Date().toISOString(),
      steps: [
        { id: 's1-prompter', targetAgentId: 'astra', message: 'plan', dependsOn: [], requiredApprovals: ['planning'] },
        { id: 's2-executor-1', targetAgentId: 'terra', message: 'do', dependsOn: ['s1-prompter'], requiredApprovals: ['write'], worktreePath: 'C:\\w\\impl-1' },
        { id: 's2-executor-2', targetAgentId: 'terra', message: 'do', dependsOn: ['s1-prompter'], requiredApprovals: ['write'], worktreePath: 'C:\\w\\impl-1' },
      ],
    };
    const decision = evaluatePlan(plan, AGENTS);
    expect(decision.admissible).toBe(false);
    expect(decision.rejections.some((rejection) => rejection.code === 'shared-worktree')).toBe(true);
  });

  it('schedules parallel implementers as ready together after the planner', () => {
    const result = interpretRequest('Use Astra to plan, two Terra workers to implement separate parts, and Opus to review: add retry handling', AGENTS, options('x'));
    expect(result.outcome).toBe('plan');
    if (result.outcome !== 'plan') return;
    const progress = transition(beginRun(result.plan), 'awaiting-approval');
    const ready = readySteps(progress).map((step) => step.id);
    expect(ready).toContain('s1-prompter');
    // Implementers depend on the planner; reviewer depends on both.
    expect(result.plan.steps.find((step) => step.id === 's3-reviewer')?.dependsOn.sort()).toEqual(['s2-executor-1', 's2-executor-2']);
    expect(requiredApprovals(result.plan)).toEqual(['planning', 'write', 'command', 'fan-out']);
  });
});

describe('controller questions and revision', () => {
  it('asks for isolated worktrees before parallel dispatch can be approved', () => {
    const result = interpretRequest('Use Astra to plan, two Terra workers to implement separate parts, and Opus to review: add retry handling', AGENTS, options('x', ['C:\\w\\impl-1']));
    expect(result.outcome).toBe('question');
    if (result.outcome === 'question') expect(result.text).toMatch(/2 parallel implementers need 2 isolated worktree/);
  });

  it('re-plans a revised request without reusing the old plan', () => {
    const first = interpretRequest('Use Astra to plan, Terra to implement, and Opus to review: add retry handling', AGENTS, options('first', ['C:\\w\\impl-1']));
    expect(first.outcome).toBe('plan');
    const revised = interpretRequest('Use Astra to plan, Terra to implement, and Fable to review: add retry handling', AGENTS, { ...options('revised'), planId: 'plan-2' });
    expect(revised.outcome).toBe('plan');
    if (first.outcome === 'plan' && revised.outcome === 'plan') {
      expect(revised.plan.id).not.toBe(first.plan.id);
      expect(revised.plan.steps.find((step) => step.id === 's3-reviewer')?.targetAgentId).toBe('fable');
    }
  });
});

describe('assemblePlan', () => {
  it('produces an admissible ordered plan for a fully named request', () => {
    const roles = parseRequest('Use Astra to plan, Terra to implement, and Opus to review: add retry handling');
    const { plan, decision } = assemblePlan(roles, AGENTS, options('x'));
    expect(decision.admissible).toBe(true);
    expect(plan.steps.map((step) => step.id)).toEqual(['s1-prompter', 's2-executor-1', 's3-reviewer']);
  });
});
