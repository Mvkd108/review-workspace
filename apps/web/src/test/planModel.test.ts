import { describe, expect, it } from 'vitest';
import type { NormalizedEvent, RunRecord, TypedActionPlan } from '@review-workspace/conductor-schema';
import {
  approvalLabel, boundedSession, operatorQuestion, phaseCopy, requiredApprovalsFor, runStateCopy, runStateTone, stepRoleOf,
} from '../features/command-center/planModel';

function event(kind: NormalizedEvent['kind'], stepId: string, text?: string): NormalizedEvent {
  return { id: `${stepId}-${kind}`, runId: 'r', stepId, at: new Date().toISOString(), kind, ...(text === undefined ? {} : { text }) };
}

function run(events: NormalizedEvent[], state: RunRecord['state'] = 'blocked'): RunRecord {
  const plan: TypedActionPlan = {
    id: 'r', command: 'go', createdAt: new Date().toISOString(),
    steps: [
      { id: 's1-executor-1', targetAgentId: 'sol', message: 'go', dependsOn: [], requiredApprovals: [] },
    ],
  };
  return { id: 'r', plan, state, approvals: [], events, startedAt: new Date().toISOString() };
}

describe('run state copy', () => {
  it('names every contract state without inventing vocabulary', () => {
    expect(runStateCopy('planned')).toBe('Planned');
    expect(runStateCopy('awaiting-approval')).toBe('Awaiting approval');
    expect(runStateCopy('running')).toBe('Running');
    expect(runStateCopy('blocked')).toBe('Blocked');
    expect(runStateCopy('cancelled')).toBe('Cancelled');
    expect(runStateCopy('failed')).toBe('Failed');
    expect(runStateCopy('complete')).toBe('Complete');
  });

  it('maps every state to a pill tone', () => {
    expect(runStateTone('running')).toBe('blue');
    expect(runStateTone('blocked')).toBe('amber');
    expect(runStateTone('complete')).toBe('accent');
    expect(runStateTone('failed')).toBe('red');
  });
});

describe('step phases', () => {
  it('labels all five phases', () => {
    expect(phaseCopy('pending')).toBe('Pending');
    expect(phaseCopy('dispatched')).toBe('Dispatched');
    expect(phaseCopy('finished')).toBe('Finished');
    expect(phaseCopy('failed')).toBe('Failed');
    expect(phaseCopy('skipped')).toBe('Skipped');
  });

  it('derives the role from the compiler step id, never from the plan', () => {
    expect(stepRoleOf('s1-prompter')).toBe('prompter');
    expect(stepRoleOf('s2-executor-1')).toBe('executor');
    expect(stepRoleOf('s3-reviewer')).toBe('reviewer');
  });
});

describe('approval labels', () => {
  it('explains every approval kind in operator language', () => {
    expect(approvalLabel('planning')).toBe('Planning decision');
    expect(approvalLabel('write')).toBe('Write to a worktree');
    expect(approvalLabel('command')).toBe('Run a command');
    expect(approvalLabel('create-worktree')).toBe('Create a worktree');
    expect(approvalLabel('fan-out')).toBe('Fan out to multiple agents');
    expect(approvalLabel('elevated-permission')).toBe('Elevated tool permission');
    expect(approvalLabel('cancellation')).toBe('Cancellation');
    expect(approvalLabel('final-acceptance')).toBe('Final acceptance');
  });
});

describe('operator question derivation', () => {
  it('returns the last question event of a blocked run', () => {
    const blocked = run([
      event('started', 's1-executor-1'),
      event('output', 's1-executor-1', 'Before writing, one question:'),
      event('question', 's1-executor-1', 'Retry WebSocket reconnects too?'),
    ]);
    expect(operatorQuestion(blocked)).toEqual({ stepId: 's1-executor-1', text: 'Retry WebSocket reconnects too?' });
  });

  it('returns undefined when nothing blocked the run', () => {
    expect(operatorQuestion(run([event('started', 's1-executor-1')], 'running'))).toBeUndefined();
    expect(operatorQuestion(run([], 'complete'))).toBeUndefined();
  });
});

describe('bounded session ids', () => {
  it('never leaks the full vendor session id to the surface', () => {
    expect(boundedSession('short')).toBe('short');
    expect(boundedSession('1234567890abcdef')).toBe('1234567890ab…');
  });
});

describe('plan-required approvals', () => {
  it('derives the union of step approvals plus fan-out from the plan shape', () => {
    const plan: TypedActionPlan = {
      id: 'p', command: 'go', createdAt: new Date().toISOString(),
      steps: [
        { id: 's1-prompter', targetAgentId: 'sol', message: 'plan', dependsOn: [], requiredApprovals: ['planning'] },
        { id: 's2-executor-1', targetAgentId: 'sol', message: 'do', dependsOn: ['s1-prompter'], requiredApprovals: ['write', 'command'] },
      ],
    };
    expect(requiredApprovalsFor(plan)).toEqual(['planning', 'write', 'command']);
  });

  it('adds fan-out when the plan addresses more than one agent, whatever the steps declare', () => {
    const plan: TypedActionPlan = {
      id: 'p', command: 'go', createdAt: new Date().toISOString(),
      steps: [
        { id: 's1-prompter', targetAgentId: 'sol', message: 'plan', dependsOn: [], requiredApprovals: ['planning'] },
        { id: 's2-executor-1', targetAgentId: 'grok', message: 'do', dependsOn: ['s1-prompter'], requiredApprovals: [] },
      ],
    };
    expect(requiredApprovalsFor(plan)).toEqual(['planning', 'fan-out']);
  });
});
