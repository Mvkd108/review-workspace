import type { ApprovalKind, PlanStep, RunRecord, RunState, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { RunProgress } from '@review-workspace/conductor-core';

/**
 * Pure derivations for the command center. The conductor's states, phases, and
 * approvals are a vocabulary owned by the launch contract, so the labels below
 * map each contract value to operator-facing copy instead of inventing names.
 */

export type StepPhase = 'pending' | 'dispatched' | 'finished' | 'failed' | 'skipped';

const RUN_STATE_COPY: Record<RunState, string> = {
  planned: 'Planned',
  'awaiting-approval': 'Awaiting approval',
  running: 'Running',
  blocked: 'Blocked',
  cancelled: 'Cancelled',
  failed: 'Failed',
  complete: 'Complete',
};

export function runStateCopy(state: RunState): string {
  return RUN_STATE_COPY[state];
}

/** CSS tone per run state, so the timeline reads at a glance. */
export function runStateTone(state: RunState): string {
  switch (state) {
    case 'running': return 'blue';
    case 'blocked': return 'amber';
    case 'cancelled': return 'muted';
    case 'failed': return 'red';
    case 'complete': return 'accent';
    default: return 'neutral';
  }
}

const PHASE_COPY: Record<StepPhase, string> = {
  pending: 'Pending',
  dispatched: 'Dispatched',
  finished: 'Finished',
  failed: 'Failed',
  skipped: 'Skipped',
};

export function phaseCopy(phase: StepPhase): string {
  return PHASE_COPY[phase];
}

const APPROVAL_LABELS: Record<ApprovalKind, string> = {
  planning: 'Planning decision',
  write: 'Write to a worktree',
  command: 'Run a command',
  'create-worktree': 'Create a worktree',
  'fan-out': 'Fan out to multiple agents',
  'elevated-permission': 'Elevated tool permission',
  cancellation: 'Cancellation',
  'final-acceptance': 'Final acceptance',
};

export function approvalLabel(kind: ApprovalKind): string {
  return APPROVAL_LABELS[kind];
}

/**
 * The approval categories a plan requires, derived from its shape the same way
 * the policy engine derives them: union of the steps' required approvals, plus
 * fan-out when more than one agent is addressed. A run may continue only with
 * what its plan needs, and the operator already approved exactly that to start
 * it, so answering a blocked run re-grants this same set.
 */
export function requiredApprovalsFor(plan: TypedActionPlan): ApprovalKind[] {
  const kinds = new Set<ApprovalKind>();
  for (const step of plan.steps) {
    for (const kind of step.requiredApprovals) kinds.add(kind);
  }
  if (new Set(plan.steps.map((step: PlanStep) => step.targetAgentId)).size > 1) kinds.add('fan-out');
  return [...kinds];
}

/**
 * The role of a step, taken from the compiler's step ids rather than trusted
 * from the plan. The executor derives the same way, so the surface and the
 * mechanism cannot disagree about who asked a question.
 */
export type StageRole = 'prompter' | 'reviewer' | 'executor';

export function stepRoleOf(stepId: string): StageRole {
  if (stepId.includes('-executor')) return 'executor';
  if (stepId.includes('-reviewer')) return 'reviewer';
  return 'prompter';
}

/**
 * The question a blocked run is waiting on. Only an operator-routed question
 * blocks a run, so a blocked run's last question event is the one the operator
 * must answer; the answer endpoint continues the same vendor session.
 */
export function operatorQuestion(run: RunRecord): { stepId: string; text: string } | undefined {
  const questions = run.events.filter((event) => event.kind === 'question');
  const last = questions[questions.length - 1];
  return last === undefined ? undefined : { stepId: last.stepId, text: last.text ?? '' };
}

/** A bounded session identifier for the record, never a transcript path. */
export function boundedSession(sessionId: string): string {
  return sessionId.length <= 12 ? sessionId : `${sessionId.slice(0, 12)}…`;
}

/** The one thing the operator should do next for a run, if anything. */
export function nextAction(progress: RunProgress): { text: string; kind: 'input' | 'action' | 'watch' | 'done' } | null {
  const { run, steps } = progress;
  if (run.acceptedAt !== undefined) return { text: 'Accepted.', kind: 'done' };
  switch (run.state) {
    case 'blocked':
      return { text: 'Answer the question to continue.', kind: 'input' };
    case 'awaiting-approval':
      return { text: 'Approve to dispatch the first step.', kind: 'action' };
    case 'running':
      return steps.some((step) => step.phase === 'dispatched')
        ? { text: 'Watch the turn; approve requests as they arrive.', kind: 'watch' }
        : { text: 'A step is about to dispatch.', kind: 'watch' };
    case 'failed':
      return { text: 'Inspect the failure, then retry or correct.', kind: 'action' };
    case 'cancelled':
      return { text: 'The run was cancelled; side effects are not undone.', kind: 'done' };
    case 'planned':
      return { text: 'Review the plan, then approve or reject it.', kind: 'action' };
    case 'complete':
      return run.acceptedAt === undefined
        ? { text: 'Review the change in Verify, then accept it.', kind: 'action' }
        : { text: 'Accepted.', kind: 'done' };
    default:
      return null;
  }
}

export interface TimelinePhase {
  label: string;
  state: 'done' | 'active' | 'pending';
  detail?: string;
}

/**
 * The run timeline phases: controller planning through human acceptance.
 * Check execution and review findings are resolved from the Verify work units
 * the run's worktrees map to, so the timeline describes the whole loop, not
 * just the vendor turn.
 */
export function timelinePhases(progress: RunProgress, linkedViews: Array<{ hasGateRuns: boolean; hasFindings: boolean }>): TimelinePhase[] {
  const { run, steps } = progress;
  const sessionCreated = steps.some((step) => step.sessionId !== undefined);
  const dispatched = steps.some((step) => step.phase === 'dispatched' || step.phase === 'finished' || step.phase === 'failed');
  const approved = run.state !== 'planned' && run.state !== 'awaiting-approval';
  const hasEvents = run.events.some((event) => event.kind === 'output');
  const hasQuestions = run.events.some((event) => event.kind === 'question' || event.kind === 'permission-request');
  const hasChecks = linkedViews.some((view) => view.hasGateRuns);
  const hasFindings = linkedViews.some((view) => view.hasFindings);
  const hasCorrection = run.plan.parentRunId !== undefined
    || run.events.some((event) => event.text?.includes('Correction') || event.text?.includes('correction'));

  const phase = (label: string, state: TimelinePhase['state'], detail?: string): TimelinePhase =>
    detail === undefined ? { label, state } : { label, state, detail };

  const phases: TimelinePhase[] = [
    phase('Controller planning', 'done'),
    phase('Model resolution', sessionCreated || approved ? 'done' : run.state === 'running' ? 'active' : 'pending'),
    phase('Approval', approved ? 'done' : run.state === 'awaiting-approval' ? 'active' : 'pending'),
    phase('Worktree assignment', run.plan.steps.some((step) => step.worktreePath !== undefined) ? 'done' : 'pending'),
    phase('Session creation', sessionCreated ? 'done' : run.state === 'running' ? 'active' : 'pending'),
    phase('Dispatch', dispatched ? 'done' : run.state === 'running' ? 'active' : 'pending'),
    phase('Provider events', hasEvents ? 'done' : run.state === 'running' ? 'active' : 'pending', hasEvents ? `${run.events.filter((event) => event.kind === 'output').length} event(s)` : undefined),
    phase('Questions and permissions', hasQuestions ? 'done' : run.state === 'blocked' ? 'active' : 'pending', hasQuestions ? 'answers recorded' : undefined),
    phase('Check execution', hasChecks ? 'done' : 'pending'),
    phase('Review findings', hasFindings ? 'done' : 'pending'),
    phase('Retries or correction', hasCorrection ? 'done' : 'pending', hasCorrection ? 'correction run linked' : undefined),
    phase('Completion', run.state === 'complete' || run.state === 'cancelled' || run.state === 'failed' ? 'done' : run.state === 'running' ? 'active' : 'pending'),
    phase('Human acceptance', run.acceptedAt !== undefined ? 'done' : run.state === 'complete' ? 'active' : 'pending'),
  ];
  return phases;
}
