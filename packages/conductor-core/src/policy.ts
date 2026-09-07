import type { AgentEntry, ApprovalKind, PlanStep, TypedActionPlan } from '@review-workspace/conductor-schema';

/**
 * The deterministic policy engine: the only component permitted to authorise
 * execution.
 *
 * A model may interpret an operator command into a `TypedActionPlan`. It may not
 * run one. Everything here is a pure function of the plan, the registry, and the
 * operator's standing policy, so an authorisation decision is reproducible and
 * reviewable after the fact — which a model's judgement would not be.
 *
 * The launch contract calls a protected side effect executed without its
 * approval a vulnerability rather than a bug. This module is where that is
 * enforced.
 */

/**
 * Approvals the operator has pre-granted for a category of side effect.
 *
 * `final-acceptance` is deliberately absent from what may be pre-approved. A
 * standing policy may make a run quiet; it may never decide that the resulting
 * work is acceptable.
 */
export type PreApprovable = Exclude<ApprovalKind, 'final-acceptance'>;

export interface StandingPolicy {
  /** Categories the operator has pre-granted for this workspace. */
  preApproved: readonly PreApprovable[];
  /**
   * Categories refused outright. A denial always wins: neither a standing
   * pre-approval nor a framework may widen it.
   */
  denied: readonly ApprovalKind[];
}

export const EMPTY_POLICY: StandingPolicy = { preApproved: [], denied: [] };

export type PlanRejection =
  | { code: 'unknown-agent'; stepId: string; detail: string }
  | { code: 'denied-approval'; stepId: string; detail: string }
  | { code: 'unknown-dependency'; stepId: string; detail: string }
  | { code: 'cyclic-dependency'; stepId: string; detail: string }
  | { code: 'shared-worktree'; stepId: string; detail: string }
  | { code: 'duplicate-step'; stepId: string; detail: string }
  | { code: 'unsupported-capability'; stepId: string; detail: string };

export interface PlanDecision {
  /** False when the plan can never run as written, whatever the operator says. */
  admissible: boolean;
  rejections: PlanRejection[];
  /** Approvals still required from the operator, in a stable order. */
  outstanding: ApprovalKind[];
  /** Approvals satisfied by standing policy, shown in the preview as such. */
  preApproved: ApprovalKind[];
}

const APPROVAL_ORDER: readonly ApprovalKind[] = [
  'planning', 'write', 'command', 'create-worktree', 'fan-out',
  'elevated-permission', 'cancellation', 'final-acceptance',
];

function sortApprovals(kinds: Iterable<ApprovalKind>): ApprovalKind[] {
  return [...new Set(kinds)].sort((a, b) => APPROVAL_ORDER.indexOf(a) - APPROVAL_ORDER.indexOf(b));
}

/**
 * Approvals a plan needs, before any standing policy is applied.
 *
 * Fan-out is derived from the plan's shape rather than trusted from the step
 * that declared it: a plan addressing more than one agent is a fan-out whether
 * or not whoever compiled it said so.
 */
export function requiredApprovals(plan: TypedActionPlan): ApprovalKind[] {
  const kinds = new Set<ApprovalKind>();
  for (const step of plan.steps) for (const kind of step.requiredApprovals) kinds.add(kind);
  if (new Set(plan.steps.map((step) => step.targetAgentId)).size > 1) kinds.add('fan-out');
  return sortApprovals(kinds);
}

/** Steps whose dependencies form a cycle, so the plan could never complete. */
function findCycles(steps: readonly PlanStep[]): Set<string> {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const state = new Map<string, 'visiting' | 'done'>();
  const cyclic = new Set<string>();

  const visit = (id: string, stack: string[]): void => {
    const seen = state.get(id);
    if (seen === 'done') return;
    if (seen === 'visiting') {
      for (const member of stack.slice(stack.indexOf(id))) cyclic.add(member);
      return;
    }
    state.set(id, 'visiting');
    for (const next of byId.get(id)?.dependsOn ?? []) {
      if (byId.has(next)) visit(next, [...stack, id]);
    }
    state.set(id, 'done');
  };

  for (const step of steps) visit(step.id, []);
  return cyclic;
}

/**
 * Decides whether a plan may run, and what the operator must still approve.
 *
 * Rejections are structural: no operator approval can make a plan with a
 * dependency cycle or an unregistered target agent runnable. Outstanding
 * approvals are the opposite — the plan is fine, it just is not authorised yet.
 */
export function evaluatePlan(
  plan: TypedActionPlan,
  agents: readonly AgentEntry[],
  policy: StandingPolicy = EMPTY_POLICY,
): PlanDecision {
  const rejections: PlanRejection[] = [];
  const known = new Set(agents.map((agent) => agent.id));
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const stepIds = new Set<string>();
  const cyclic = findCycles(plan.steps);
  // A worktree may host one writer, so two steps naming the same one is a
  // conflict the operator cannot approve away.
  const worktreeOwner = new Map<string, string>();

  for (const step of plan.steps) {
    if (stepIds.has(step.id)) {
      rejections.push({ code: 'duplicate-step', stepId: step.id, detail: `Step id ${step.id} appears more than once.` });
    }
    stepIds.add(step.id);

    if (!known.has(step.targetAgentId)) {
      rejections.push({
        code: 'unknown-agent',
        stepId: step.id,
        detail: `No registered agent ${step.targetAgentId}. Register it or choose a substitute; the controller must not pick one silently.`,
      });
    } else {
      // Capability declarations must control planning: a step that requires a
      // capability the target agent cannot prove is structurally rejected,
      // before dispatch, exactly like an unregistered agent.
      const agent = agentById.get(step.targetAgentId);
      if (step.requiresRestartSafe === true && agent?.capabilities.restartSafe !== true) {
        rejections.push({
          code: 'unsupported-capability',
          stepId: step.id,
          detail: `Step requires restart-safe execution, but agent ${step.targetAgentId} cannot reconcile a dispatch after a host restart (capability restartSafe is not proven). Choose an agent that can, or drop the requirement.`,
        });
      }
      if (step.requiresOperatorQuestions === true && agent?.capabilities.operatorQuestions !== true) {
        rejections.push({
          code: 'unsupported-capability',
          stepId: step.id,
          detail: `Step requires operator-question continuation, but agent ${step.targetAgentId} cannot surface and continue an operator question in the same session (capability operatorQuestions is not proven). Choose an agent that can, or drop the requirement.`,
        });
      }
    }

    for (const dependency of step.dependsOn) {
      if (!plan.steps.some((candidate) => candidate.id === dependency)) {
        rejections.push({ code: 'unknown-dependency', stepId: step.id, detail: `Depends on ${dependency}, which is not in this plan.` });
      }
    }

    if (cyclic.has(step.id)) {
      rejections.push({ code: 'cyclic-dependency', stepId: step.id, detail: 'This step is part of a dependency cycle and could never run.' });
    }

    if (step.worktreePath !== undefined) {
      const owner = worktreeOwner.get(step.worktreePath);
      if (owner !== undefined) {
        rejections.push({
          code: 'shared-worktree',
          stepId: step.id,
          detail: `Worktree ${step.worktreePath} is already written by step ${owner}. Parallel implementers need separate worktrees.`,
        });
      } else {
        worktreeOwner.set(step.worktreePath, step.id);
      }
    }

    for (const kind of step.requiredApprovals) {
      if (policy.denied.includes(kind)) {
        rejections.push({ code: 'denied-approval', stepId: step.id, detail: `${kind} is denied by standing policy and cannot be approved for this run.` });
      }
    }
  }

  const required = requiredApprovals(plan);
  const preApproved = required.filter(
    (kind) => kind !== 'final-acceptance' && !policy.denied.includes(kind) && (policy.preApproved as readonly ApprovalKind[]).includes(kind),
  );
  const outstanding = required.filter((kind) => !preApproved.includes(kind));

  return {
    admissible: rejections.length === 0,
    rejections,
    outstanding: sortApprovals(outstanding),
    preApproved: sortApprovals(preApproved),
  };
}

export type Authorisation =
  | { authorised: true }
  | { authorised: false; reason: string; missing: ApprovalKind[] };

/**
 * The gate immediately before execution.
 *
 * Separate from `evaluatePlan` on purpose: evaluation renders a preview, and
 * this decides. A caller that skipped the preview still cannot execute, because
 * the granted set is checked here against what the plan actually requires.
 */
export function authorise(
  plan: TypedActionPlan,
  agents: readonly AgentEntry[],
  granted: readonly ApprovalKind[],
  policy: StandingPolicy = EMPTY_POLICY,
): Authorisation {
  const decision = evaluatePlan(plan, agents, policy);
  if (!decision.admissible) {
    return {
      authorised: false,
      reason: decision.rejections.map((rejection) => `${rejection.stepId}: ${rejection.detail}`).join(' '),
      missing: [],
    };
  }

  const satisfied = new Set<ApprovalKind>([...decision.preApproved, ...granted]);
  const missing = decision.outstanding.filter((kind) => !satisfied.has(kind));
  if (missing.length > 0) {
    return { authorised: false, reason: `Missing approval: ${missing.join(', ')}.`, missing };
  }
  return { authorised: true };
}
