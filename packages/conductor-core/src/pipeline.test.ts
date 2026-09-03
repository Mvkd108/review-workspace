import { describe, expect, it } from 'vitest';
import type { PlanStep, RunState, TypedActionPlan } from '@review-workspace/conductor-schema';
import {
  IllegalTransitionError, beginRun, canTransition, isRunComplete, isTerminal,
  markDispatched, markFailed, markFinished, planRecovery, readySteps, transition, unreachableSteps,
} from './pipeline.js';

function step(id: string, dependsOn: string[] = []): PlanStep {
  return { id, targetAgentId: 'sol', message: `do ${id}`, dependsOn, requiredApprovals: [] };
}

function plan(steps: PlanStep[]): TypedActionPlan {
  return { id: 'run-1', command: 'go', steps, createdAt: new Date().toISOString() };
}

const approved = (steps: PlanStep[]) => transition(transition(beginRun(plan(steps)), 'awaiting-approval'), 'running');

describe('run lifecycle', () => {
  it('walks the approval path before it can run', () => {
    expect(canTransition('planned', 'running')).toBe(false);
    expect(canTransition('planned', 'awaiting-approval')).toBe(true);
    expect(canTransition('awaiting-approval', 'running')).toBe(true);
  });

  it('refuses an illegal transition rather than ignoring it', () => {
    // A run that slid silently out of `blocked` would have skipped the question
    // that blocked it, and nothing downstream would know the gate was passed.
    const progress = beginRun(plan([step('a')]));
    expect(() => transition(progress, 'complete')).toThrow(IllegalTransitionError);
  });

  it('treats every ending as final', () => {
    for (const state of ['cancelled', 'failed', 'complete'] satisfies RunState[]) {
      expect(isTerminal(state)).toBe(true);
      expect(canTransition(state, 'running')).toBe(false);
    }
  });

  it('lets a blocked run resume once its question is answered', () => {
    const progress = transition(approved([step('a')]), 'blocked');
    expect(transition(progress, 'running').run.state).toBe('running');
  });

  it('stamps a finish time only on a terminal state', () => {
    const running = approved([step('a')]);
    expect(running.run.finishedAt).toBeUndefined();
    expect(transition(running, 'complete').run.finishedAt).toBeDefined();
  });
});

describe('dependency ordering', () => {
  it('offers only steps whose dependencies finished', () => {
    let progress = approved([step('a'), step('b', ['a']), step('c', ['b'])]);
    expect(readySteps(progress).map((entry) => entry.id)).toEqual(['a']);

    progress = markFinished(markDispatched(progress, 'a'), 'a');
    expect(readySteps(progress).map((entry) => entry.id)).toEqual(['b']);
  });

  it('offers independent steps together, so a fan-out runs in parallel', () => {
    const progress = approved([step('a'), step('b'), step('c', ['a'])]);
    expect(readySteps(progress).map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('does not release a dependent when its dependency failed', () => {
    // The plan said b needed a. Running b anyway would execute something the
    // operator never approved in that order.
    const progress = markFailed(markDispatched(approved([step('a'), step('b', ['a'])]), 'a'), 'a');
    expect(readySteps(progress)).toEqual([]);
    expect(unreachableSteps(progress).map((entry) => entry.id)).toEqual(['b']);
  });

  it('propagates unreachability through a chain', () => {
    const progress = markFailed(markDispatched(approved([step('a'), step('b', ['a']), step('c', ['b'])]), 'a'), 'a');
    expect(unreachableSteps(progress).map((entry) => entry.id).sort()).toEqual(['b', 'c']);
  });

  it('counts a run complete when every step finished or was skipped', () => {
    let progress = approved([step('a'), step('b')]);
    progress = markFinished(markDispatched(progress, 'a'), 'a');
    expect(isRunComplete(progress)).toBe(false);
    expect(isRunComplete({ ...progress, steps: progress.steps.map((entry) => entry.stepId === 'b' ? { ...entry, phase: 'skipped' } : entry) })).toBe(true);
  });
});

describe('restart recovery', () => {
  it('resumes a run where nothing had been sent', () => {
    const recovery = planRecovery(approved([step('a'), step('b', ['a'])]));
    expect(recovery.ambiguous).toEqual([]);
    expect(recovery.resumable.map((entry) => entry.id)).toEqual(['a']);
  });

  it('refuses to resend a step that was dispatched without a recorded outcome', () => {
    // The message may have arrived and been acted on, or never left. Nothing in
    // the record separates the two, so resending risks doing an approved action
    // twice — which the launch contract counts as a failure.
    const progress = markDispatched(approved([step('a'), step('b', ['a'])]), 'a', 'session-7');
    const recovery = planRecovery(progress);

    expect(recovery.resumable).toEqual([]);
    expect(recovery.ambiguous).toEqual([{ stepId: 'a', sessionId: 'session-7', dispatchedAt: expect.any(String) }]);
  });

  it('resumes normally once the dispatched step recorded an outcome', () => {
    let progress = markDispatched(approved([step('a'), step('b', ['a'])]), 'a', 'session-7');
    progress = markFinished(progress, 'a');

    const recovery = planRecovery(progress);
    expect(recovery.ambiguous).toEqual([]);
    expect(recovery.resumable.map((entry) => entry.id)).toEqual(['b']);
  });

  it('carries the session id so an ambiguous step can be inspected rather than guessed', () => {
    const progress = markDispatched(approved([step('a')]), 'a', 'session-7');
    expect(planRecovery(progress).ambiguous[0]?.sessionId).toBe('session-7');
  });

  it('records the dispatch before the outcome, so a crash between them is visible', () => {
    // Ordering is the property under test: a record written after the send is
    // lost by a crash in between, and the restart cannot tell it happened.
    const progress = markDispatched(approved([step('a')]), 'a');
    expect(progress.steps[0]?.phase).toBe('dispatched');
    expect(progress.steps[0]?.dispatchedAt).toBeDefined();
    expect(progress.steps[0]?.finishedAt).toBeUndefined();
  });
});
