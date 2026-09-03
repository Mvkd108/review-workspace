import type { TypedActionPlan } from '@review-workspace/conductor-schema';
import type { StageRole } from './compiler.js';

/**
 * Where an agent's question goes.
 *
 * The operator asked to be left alone except at planning and review, so a
 * question from an implementer is answered by the framework's planner or
 * reviewer first. Only what those cannot settle reaches the operator.
 *
 * The escalation is one-way and cannot loop: an implementer's question may be
 * escalated once, and a planner's question goes straight to the operator,
 * because there is nobody above the planner to ask.
 */

export interface AgentQuestion {
  runId: string;
  stepId: string;
  /** The role of the step that asked, taken from the plan rather than trusted. */
  askedByRole: StageRole;
  text: string;
  /**
   * True when the answer would change what the run is trying to do, rather than
   * how. Scope belongs to the operator, since approving a plan is approving its
   * scope.
   */
  changesScope?: boolean;
  /** Set when a planner or reviewer already tried and could not answer. */
  escalatedFrom?: string;
}

export type QuestionRoute =
  | { to: 'planner' | 'reviewer'; stepId: string; reason: string }
  | { to: 'operator'; reason: string };

/** Which step in the plan holds a role, if any. */
export function findRoleStep(plan: TypedActionPlan, role: StageRole): string | undefined {
  return plan.steps.find((step) => step.id.includes(`-${role}`))?.id;
}

/**
 * Routes one question.
 *
 * Ordered by what the operator would want to be interrupted for. A scope change
 * always reaches them; an already-escalated question reaches them because the
 * designated answerer declined; and a question from a planner or reviewer
 * reaches them because those are the roles that would otherwise answer it.
 */
export function routeQuestion(question: AgentQuestion, plan: TypedActionPlan): QuestionRoute {
  if (question.changesScope === true) {
    return { to: 'operator', reason: 'The answer would change what the run is doing, and scope is what the operator approved.' };
  }
  if (question.escalatedFrom !== undefined) {
    return { to: 'operator', reason: `Escalated by ${question.escalatedFrom}, which could not settle it.` };
  }
  if (question.askedByRole !== 'executor') {
    return { to: 'operator', reason: `A ${question.askedByRole} has no designated answerer above it.` };
  }

  const reviewer = findRoleStep(plan, 'reviewer');
  if (reviewer !== undefined) {
    return { to: 'reviewer', stepId: reviewer, reason: 'An implementer question goes to the framework reviewer before the operator.' };
  }
  const planner = findRoleStep(plan, 'prompter');
  if (planner !== undefined) {
    return { to: 'planner', stepId: planner, reason: 'No reviewer in this framework, so the prompter answers implementer questions.' };
  }
  return { to: 'operator', reason: 'This framework defines no reviewer or prompter to answer for the implementer.' };
}

/**
 * Whether a routed question should stop the run.
 *
 * Only an operator question blocks. One routed to a reviewer or planner is
 * answered inside the pipeline, which is the whole point of routing it there —
 * blocking on it would interrupt the operator by another name.
 */
export function blocksRun(route: QuestionRoute): boolean {
  return route.to === 'operator';
}
