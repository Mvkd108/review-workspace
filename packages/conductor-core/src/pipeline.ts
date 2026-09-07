import type { NormalizedEvent, PlanStep, RunRecord, RunState, TypedActionPlan } from '@review-workspace/conductor-schema';

/**
 * The deterministic run lifecycle.
 *
 * Every transition is explicit and illegal ones throw rather than being ignored,
 * because a run that quietly slid from `blocked` back to `running` would have
 * skipped the question that blocked it — and the operator would never know a
 * gate had been passed.
 */

const LEGAL_TRANSITIONS: Readonly<Record<RunState, readonly RunState[]>> = {
  planned: ['awaiting-approval', 'cancelled'],
  'awaiting-approval': ['running', 'cancelled'],
  // `blocked` is reachable from running when a question or permission stops it.
  running: ['blocked', 'cancelled', 'failed', 'complete'],
  // A blocked run resumes only after its question is answered, or is abandoned.
  blocked: ['running', 'cancelled', 'failed'],
  cancelled: [],
  failed: [],
  complete: [],
};

export function canTransition(from: RunState, to: RunState): boolean {
  return LEGAL_TRANSITIONS[from].includes(to);
}

export function isTerminal(state: RunState): boolean {
  return LEGAL_TRANSITIONS[state].length === 0;
}

export class IllegalTransitionError extends Error {
  constructor(readonly from: RunState, readonly to: RunState) {
    super(`A run cannot move from ${from} to ${to}.`);
    this.name = 'IllegalTransitionError';
  }
}

/**
 * How far one step got, recorded before and after the send so a restart can tell
 * the difference.
 *
 * `dispatched` is the state that matters. It means the message left this process
 * but no completion was recorded — which is exactly the window a crash opens,
 * and the reason a restart must not assume either outcome.
 */
export type StepPhase = 'pending' | 'dispatched' | 'finished' | 'failed' | 'skipped';

export interface StepProgress {
  stepId: string;
  phase: StepPhase;
  /** Set once the adapter accepted the send, so a resend can be detected. */
  dispatchedAt?: string;
  finishedAt?: string;
  /** The vendor session the step is bound to, needed to resume it. */
  sessionId?: string;
}

export interface RunProgress {
  run: RunRecord;
  steps: StepProgress[];
}

export function beginRun(plan: TypedActionPlan, startedAt = new Date().toISOString()): RunProgress {
  return {
    run: { id: plan.id, plan, state: 'planned', approvals: [], events: [], startedAt },
    steps: plan.steps.map((step) => ({ stepId: step.id, phase: 'pending' })),
  };
}

export function transition(progress: RunProgress, to: RunState, at = new Date().toISOString()): RunProgress {
  const from = progress.run.state;
  if (!canTransition(from, to)) throw new IllegalTransitionError(from, to);
  const run: RunRecord = {
    ...progress.run,
    state: to,
    ...(isTerminal(to) ? { finishedAt: at } : {}),
  };
  return { ...progress, run };
}

export function recordEvent(progress: RunProgress, event: NormalizedEvent): RunProgress {
  return { ...progress, run: { ...progress.run, events: [...progress.run.events, event] } };
}

/**
 * Records the operator's final acceptance. This is the one act no policy can
 * pre-approve: `complete` describes the pipeline, `acceptedAt` records that a
 * human said the result is acceptable. It is legal for any state, because
 * acceptance is a statement about the operator, not about the run's position
 * in its lifecycle.
 */
export function markAccepted(progress: RunProgress, at = new Date().toISOString()): RunProgress {
  return { ...progress, run: { ...progress.run, acceptedAt: at } };
}

function phaseOf(progress: RunProgress, stepId: string): StepPhase {
  return progress.steps.find((step) => step.stepId === stepId)?.phase ?? 'pending';
}

/**
 * Steps whose dependencies have all finished and which have not started.
 *
 * A dependency that failed or was skipped does not release its dependents: the
 * plan said this step needed that one, and running it anyway would execute a
 * plan the operator never approved.
 */
export function readySteps(progress: RunProgress): PlanStep[] {
  return progress.run.plan.steps.filter((step) => {
    if (phaseOf(progress, step.id) !== 'pending') return false;
    return step.dependsOn.every((dependency) => phaseOf(progress, dependency) === 'finished');
  });
}

/** Steps that can never run now, because something they depend on did not finish. */
export function unreachableSteps(progress: RunProgress): PlanStep[] {
  const blocked = new Set(
    progress.steps.filter((step) => step.phase === 'failed' || step.phase === 'skipped').map((step) => step.stepId),
  );
  if (blocked.size === 0) return [];
  const unreachable: PlanStep[] = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const step of progress.run.plan.steps) {
      if (blocked.has(step.id) || phaseOf(progress, step.id) !== 'pending') continue;
      if (step.dependsOn.some((dependency) => blocked.has(dependency))) {
        blocked.add(step.id);
        unreachable.push(step);
        grew = true;
      }
    }
  }
  return unreachable;
}

function withStep(progress: RunProgress, stepId: string, patch: Partial<StepProgress>): RunProgress {
  return {
    ...progress,
    steps: progress.steps.map((step) => (step.stepId === stepId ? { ...step, ...patch } : step)),
  };
}

/**
 * Records that a step's message is about to leave this process.
 *
 * Written before the send, never after. The ordering is the whole point: a
 * record written afterwards is lost by a crash in between, and the restart has
 * no way to know a message was already delivered.
 */
export function markDispatched(progress: RunProgress, stepId: string, sessionId?: string, at = new Date().toISOString()): RunProgress {
  return withStep(progress, stepId, { phase: 'dispatched', dispatchedAt: at, ...(sessionId ? { sessionId } : {}) });
}

export function markFinished(progress: RunProgress, stepId: string, at = new Date().toISOString()): RunProgress {
  return withStep(progress, stepId, { phase: 'finished', finishedAt: at });
}

export function markFailed(progress: RunProgress, stepId: string, at = new Date().toISOString()): RunProgress {
  return withStep(progress, stepId, { phase: 'failed', finishedAt: at });
}

export function markSkipped(progress: RunProgress, stepId: string): RunProgress {
  return withStep(progress, stepId, { phase: 'skipped' });
}

export function isRunComplete(progress: RunProgress): boolean {
  return progress.steps.every((step) => step.phase === 'finished' || step.phase === 'skipped');
}

export interface AmbiguousStep {
  stepId: string;
  sessionId?: string;
  dispatchedAt?: string;
}

export interface RecoveryPlan {
  /** Safe to run: nothing was sent for these. */
  resumable: PlanStep[];
  /**
   * Sent, with no recorded outcome. These must not be resent automatically.
   *
   * The message may have arrived and been acted on, or never left. Nothing in
   * the record distinguishes the two, and the adapters cannot be assumed to
   * offer an idempotency key, so resending risks executing an operator-approved
   * action twice. The launch contract names duplicate execution a failure, so
   * the honest move is to stop and ask rather than guess.
   */
  ambiguous: AmbiguousStep[];
}

/**
 * What a restart may safely do with a run it found part-finished.
 *
 * Deliberately conservative in one direction only. A step that never dispatched
 * resumes silently; a step that dispatched without an outcome always surfaces,
 * even though most of the time it did complete. Being wrong about a resend costs
 * a duplicate side effect; being wrong about a stall costs a question.
 */
export function planRecovery(progress: RunProgress): RecoveryPlan {
  const ambiguous = progress.steps
    .filter((step) => step.phase === 'dispatched')
    .map((step) => ({
      stepId: step.stepId,
      ...(step.sessionId ? { sessionId: step.sessionId } : {}),
      ...(step.dispatchedAt ? { dispatchedAt: step.dispatchedAt } : {}),
    }));
  return { resumable: ambiguous.length > 0 ? [] : readySteps(progress), ambiguous };
}
