export const CONDUCTOR_SCHEMA_VERSION = '0.3.0' as const;

/**
 * What a backing agent runtime is able to do, so routing and previews never
 * promise an operation the runtime cannot perform.
 */
export interface AgentCapabilities {
  canCreateSession: boolean;
  canResumeSession: boolean;
  canForkSession: boolean;
  canStream: boolean;
  canCancel: boolean;
  handlesPermissions: boolean;
  runtime: 'local' | 'cloud';
  auth: 'subscription' | 'api-key' | 'none';
  /**
   * True only when the adapter can reconcile a dispatch after a host-process
   * restart — reload the durable session, prove whether a message landed, and
   * resume the same provider session without guessing. A step that requires
   * this is rejected by the policy engine when the target agent lacks it.
   */
  restartSafe?: boolean;
  /**
   * True only when the backend can emit an operator question and continue the
   * same provider session after the operator answers. Headless runners that
   * apply configured permission rules instead of asking never set this.
   */
  operatorQuestions?: boolean;
}

/**
 * A registered agent the conductor may route steps to, together with the
 * boundaries the runtime will respect.
 */
export interface AgentEntry {
  id: string;
  displayName: string;
  provider: string;
  model: string;
  vendorSessionId?: string;
  projectId?: string;
  worktreePath?: string;
  capabilities: AgentCapabilities;
  roles: Array<'prompter' | 'reviewer' | 'executor' | 'controller'>;
}

/**
 * Where a run sits in the deterministic policy-engine lifecycle. `complete`
 * describes the pipeline only and never means the work is correct or
 * acceptable; Git and trusted checks are the only completion authority.
 */
export type RunState =
  | 'planned'
  | 'awaiting-approval'
  | 'running'
  | 'blocked'
  | 'cancelled'
  | 'failed'
  | 'complete';

/**
 * The classes of side effect an operator may be asked to approve before the
 * engine executes them.
 */
export type ApprovalKind =
  | 'planning'
  | 'write'
  | 'command'
  | 'create-worktree'
  | 'fan-out'
  | 'elevated-permission'
  | 'cancellation'
  | 'final-acceptance';

/**
 * One unit of routed work the engine executes once its dependencies and
 * approvals are satisfied.
 */
export interface PlanStep {
  id: string;
  targetAgentId: string;
  message: string;
  dependsOn: string[];
  requiredApprovals: ApprovalKind[];
  worktreePath?: string;
  /**
   * True when this step must be restart-safe: after a host-process restart the
   * adapter must be able to prove whether its dispatch landed and resume the
   * same provider session. The policy engine rejects the plan if the target
   * agent's capabilities do not include `restartSafe`.
   */
  requiresRestartSafe?: boolean;
  /**
   * True when this step must be able to surface an operator question and
   * continue the same provider session after the answer. The policy engine
   * rejects the plan if the target agent's capabilities do not include
   * `operatorQuestions`.
   */
  requiresOperatorQuestions?: boolean;
}

/**
 * The compiled, typed form of an operator command; the only input the policy
 * engine is allowed to execute.
 */
export interface TypedActionPlan {
  id: string;
  command: string;
  steps: PlanStep[];
  frameworkId?: string;
  /** The store-allocated ordinal this run pinned, so an edit cannot change it. */
  frameworkVersion?: number;
  /** Set on a correction run that continues work from another run. */
  parentRunId?: string;
  createdAt: string;
}

/**
 * A relaying-safe account of what happened in a step. Raw tool output and
 * secrets are not carried here.
 */
export interface NormalizedEvent {
  id: string;
  runId: string;
  stepId: string;
  at: string;
  kind: 'started' | 'output' | 'question' | 'permission-request' | 'finished' | 'failed';
  text?: string;
}

/**
 * The durable record of one run, sufficient to reproduce, resume, and audit it.
 */
export interface RunRecord {
  id: string;
  plan: TypedActionPlan;
  state: RunState;
  approvals: ApprovalKind[];
  events: NormalizedEvent[];
  startedAt: string;
  finishedAt?: string;
  /**
   * Set only by the operator's explicit final acceptance. `complete` describes
   * the pipeline; `acceptedAt` records the one thing a policy can never
   * pre-approve — the human saying the result is acceptable.
   */
  acceptedAt?: string;
}
