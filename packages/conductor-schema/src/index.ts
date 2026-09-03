export const CONDUCTOR_SCHEMA_VERSION = '0.1.0' as const;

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
}
