import type { AgentEntry, ApprovalKind, PlanStep, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { FrameworkDefinition } from './store.js';

/**
 * Turns a saved framework and an operator command into a typed action plan.
 *
 * Compilation is deterministic and pins the framework version it read, so a
 * later edit cannot change what an older run says it ran. Where a selector
 * cannot be resolved the compiler stops: the launch contract forbids silently
 * substituting an agent, so a missing model becomes an explicit choice at
 * approval rather than a quiet reassignment.
 */

export type StageRole = 'prompter' | 'reviewer' | 'executor';

export interface FrameworkStage {
  role: StageRole;
  /** Resolved against the registry by id first, then by model. */
  agentSelector: string;
  /** `{{command}}` is replaced with the operator's text. */
  instruction: string;
  requiredApprovals?: ApprovalKind[];
  /** Executors only: how many parallel implementers to fan out. */
  count?: number;
}

export interface FrameworkBody {
  stages: FrameworkStage[];
  /** One worktree per executor; the compiler refuses to share them. */
  worktreePaths?: string[];
}

export class FrameworkCompileError extends Error {
  constructor(message: string, readonly detail: { selector?: string; stage?: StageRole; available?: string[] } = {}) {
    super(message);
    this.name = 'FrameworkCompileError';
  }
}

export function parseFrameworkBody(framework: FrameworkDefinition): FrameworkBody {
  let parsed: unknown;
  try {
    parsed = JSON.parse(framework.body) as unknown;
  } catch (error) {
    throw new FrameworkCompileError(`Framework ${framework.id}@${framework.version} has a body that is not JSON: ${(error as Error).message}`);
  }
  const body = parsed as Partial<FrameworkBody>;
  if (!Array.isArray(body.stages) || body.stages.length === 0) {
    throw new FrameworkCompileError(`Framework ${framework.id}@${framework.version} defines no stages.`);
  }
  return { stages: body.stages, ...(body.worktreePaths ? { worktreePaths: body.worktreePaths } : {}) };
}

/**
 * Resolves a selector to exactly one registered agent.
 *
 * Matching by id then by model, and refusing an ambiguous model match, keeps
 * "which agent ran this" answerable from the plan alone. A selector matching two
 * registered agents is the operator's decision, not the compiler's.
 */
export function resolveAgent(selector: string, agents: readonly AgentEntry[]): AgentEntry {
  const byId = agents.find((agent) => agent.id === selector);
  if (byId !== undefined) return byId;

  const byModel = agents.filter((agent) => agent.model === selector || agent.displayName === selector);
  if (byModel.length === 1) return byModel[0]!;
  if (byModel.length > 1) {
    throw new FrameworkCompileError(
      `Selector ${selector} matches ${byModel.length} registered agents; name one so the plan records which ran.`,
      { selector, available: byModel.map((agent) => agent.id) },
    );
  }
  throw new FrameworkCompileError(
    `No registered agent matches ${selector}. Register it or choose a substitute; the compiler must not pick one.`,
    { selector, available: agents.map((agent) => agent.id) },
  );
}

export interface CompileOptions {
  planId: string;
  command: string;
  createdAt?: string;
}

/**
 * Compiles a framework into a plan.
 *
 * Stages run in order: every step of a stage depends on all steps of the one
 * before, which is what makes a prompter finish before executors start and
 * executors finish before a reviewer reads their work. Executors within a stage
 * are independent, so a fan-out actually runs in parallel.
 */
export function compileFramework(
  framework: FrameworkDefinition,
  agents: readonly AgentEntry[],
  options: CompileOptions,
): TypedActionPlan {
  const body = parseFrameworkBody(framework);
  const steps: PlanStep[] = [];
  let previousStageIds: string[] = [];
  let worktreeIndex = 0;

  for (const [stageIndex, stage] of body.stages.entries()) {
    const agent = resolveAgent(stage.agentSelector, agents);
    const count = stage.role === 'executor' ? Math.max(1, stage.count ?? 1) : 1;
    if (stage.role !== 'executor' && (stage.count ?? 1) > 1) {
      throw new FrameworkCompileError(`Stage ${stageIndex + 1} is a ${stage.role}, which cannot fan out.`, { stage: stage.role });
    }

    const stageIds: string[] = [];
    for (let instance = 0; instance < count; instance += 1) {
      const id = count > 1 ? `s${stageIndex + 1}-${stage.role}-${instance + 1}` : `s${stageIndex + 1}-${stage.role}`;
      const approvals = [...(stage.requiredApprovals ?? [])];

      let worktreePath: string | undefined;
      if (stage.role === 'executor') {
        // Each implementer needs its own worktree; the policy engine rejects a
        // plan that shares one, so the compiler must not produce that plan.
        worktreePath = body.worktreePaths?.[worktreeIndex];
        worktreeIndex += 1;
        if (count > 1 && worktreePath === undefined) {
          throw new FrameworkCompileError(
            `Framework ${framework.id}@${framework.version} fans out to ${count} executors but supplies ${body.worktreePaths?.length ?? 0} worktrees. Parallel implementers need one each.`,
            { stage: stage.role },
          );
        }
        if (worktreePath !== undefined && !approvals.includes('write')) approvals.push('write');
      }

      steps.push({
        id,
        targetAgentId: agent.id,
        message: stage.instruction.replaceAll('{{command}}', options.command),
        dependsOn: [...previousStageIds],
        requiredApprovals: approvals,
        ...(worktreePath === undefined ? {} : { worktreePath }),
      });
      stageIds.push(id);
    }
    previousStageIds = stageIds;
  }

  return {
    id: options.planId,
    command: options.command,
    steps,
    frameworkId: framework.id,
    // Pinned, so editing the framework later cannot change what this run ran.
    frameworkVersion: framework.version,
    createdAt: options.createdAt ?? new Date().toISOString(),
  };
}
