export const WORKSPACE_SCHEMA_VERSION = '0.10.0' as const;

/**
 * How current the evidence in a snapshot is. `fresh` means every active work
 * unit reflects the latest inspection; `inspecting` means a reconciliation is
 * running and the snapshot contains partial or prior evidence; `stale` means
 * the workspace cannot confirm current evidence (a change is awaiting
 * reinspection, a watch path degraded, or an inspection failed) even though no
 * reconciliation is in flight. Readiness claims must never be presented as
 * current while the status is anything other than `fresh`.
 */
export type WorkspaceSnapshotStatus = 'fresh' | 'inspecting' | 'stale';

export type WorkUnitKind = 'unmanaged' | 'managed';
export type AgentLabel = 'claude-code' | 'cursor' | 'codex' | 'other';
/**
 * Operator-controlled persistence of a registration. The workspace never
 * derives this value; only explicit archive/unarchive operations change it.
 */
export type WorkUnitVisibility = 'active' | 'archived';
/**
 * Derived observability of the worktree. Review state (needs review, blocked,
 * ready, clean) is separate and reported through mergeReadiness and attention,
 * never through lifecycle.
 */
export type WorkUnitLifecycle = 'observing' | 'unavailable';
export type RiskLevel = 'low' | 'medium' | 'high';
export type MergeReadinessStatus = 'ready' | 'blocked' | 'unknown';
export type GateRunStatus = 'running' | 'passed' | 'failed' | 'error' | 'stale';
export type AgentActivityState = 'working' | 'idle' | 'stalled' | 'unknown';

export interface TaskScope {
  allowedGlobs: string[];
  inferredPathTokens: string[];
  confirmed: boolean;
}

export interface WorkUnit {
  id: string;
  kind: WorkUnitKind;
  task: string;
  agentLabel?: AgentLabel;
  agentDisplayName?: string;
  repositoryId: string;
  repositoryRoot: string;
  worktreePath: string;
  branch: string;
  baseRef: string;
  lifecycle: WorkUnitLifecycle;
  visibility: WorkUnitVisibility;
  scope: TaskScope;
  createdAt: string;
  updatedAt: string;
}

/**
 * A single agent session observed through the agent's own transcript file.
 * These records come from transcripts the workspace only reads; agents the
 * host runs itself are managed threads (see Thread).
 *
 * This is advisory: a transcript reports what the agent believes it did, and
 * activity never affects merge readiness. The raw transcript path is
 * deliberately not part of the public contract, and message content and tool
 * output never enter snapshots or this API.
 */
export interface AgentSession {
  sessionId: string;
  agentLabel: AgentLabel;
  /** Working directory the session reported for itself. */
  cwd: string;
  state: AgentActivityState;
  lastActivityAt: string;
  /** False when the most recent turn has no completion record in the transcript. */
  lastTurnComplete: boolean;
}

/**
 * Advisory agent state for a worktree, derived from agent-owned transcripts.
 * It describes what an agent reports it is doing; only Git says what changed,
 * so this never feeds merge readiness.
 */
export interface AgentActivity {
  state: AgentActivityState;
  lastActivityAt?: string;
  /** Sessions bound to this worktree, most recently active first. */
  sessions: AgentSession[];
}

export type ChangeFileStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'untracked';

export interface ChangeFile {
  path: string;
  previousPath?: string;
  status: ChangeFileStatus;
  additions: number;
  deletions: number;
  binary: boolean;
  reviewed: boolean;
}

export interface ChangeSummary {
  baseCommit?: string;
  headCommit: string;
  branch: string;
  dirty: boolean;
  ahead: number;
  behind: number;
  files: ChangeFile[];
  additions: number;
  deletions: number;
  topLevelAreas: string[];
  trackedDiffHash: string;
  untrackedContentHash: string;
  fingerprint: string;
  lastChangedAt: string;
}

export interface GateDefinition {
  id: string;
  repositoryId: string;
  name: string;
  program: string;
  args: string[];
  cwd?: string;
  envAllowlist: string[];
  timeoutMs: number;
  required: boolean;
  definitionHash: string;
  approvedAt: string;
}

export interface GateRun {
  id: string;
  gateId: string;
  workUnitId: string;
  status: GateRunStatus;
  definitionHash: string;
  worktreeFingerprint: string;
  startedAt: string;
  finishedAt?: string;
  exitCode?: number;
  durationMs?: number;
  output: string;
}

export interface RiskReason {
  code: string;
  label: string;
  detail: string;
  weight: number;
}

export interface RiskAssessment {
  level: RiskLevel;
  reasons: RiskReason[];
  /** Internal ordering signal. User interfaces must not display this value. */
  sortScore: number;
}

export interface AttentionItem {
  id: string;
  workUnitId: string;
  kind: 'merge-conflict' | 'gate-failed' | 'gate-stale' | 'scope' | 'risk' | 'ready-for-review' | 'unavailable' | 'agent-working' | 'agent-stalled';
  severity: RiskLevel;
  title: string;
  detail: string;
}

export interface MergeReadiness {
  status: MergeReadinessStatus;
  reasons: string[];
}

export interface WorkUnitView {
  workUnit: WorkUnit;
  change: ChangeSummary | null;
  agentActivity: AgentActivity;
  risk: RiskAssessment;
  mergeReadiness: MergeReadiness;
  gateDefinitions: GateDefinition[];
  gateProposals: GateProposal[];
  gateRuns: GateRun[];
  attention: AttentionItem[];
  queueTier: number;
}

export interface WorkspaceSnapshot {
  schemaVersion: typeof WORKSPACE_SCHEMA_VERSION;
  seq: number;
  generatedAt: string;
  workUnits: WorkUnitView[];
  /** Evidence currency; absent means the snapshot predates the status model. */
  status?: WorkspaceSnapshotStatus;
  /** When this snapshot's evidence was last captured. */
  inspectedAt?: string;
  /** Human-readable reason when status is `stale`. */
  staleReason?: string;
}

export interface WorkUnitRegistration {
  task: string;
  worktreePath: string;
  baseRef?: string;
  kind?: WorkUnitKind;
  agentLabel?: AgentLabel;
  agentDisplayName?: string;
  allowedGlobs?: string[];
}

export interface GateDefinitionInput {
  name: string;
  program: string;
  args?: string[];
  cwd?: string;
  envAllowlist?: string[];
  timeoutMs?: number;
  required?: boolean;
}

export interface GateProposal extends GateDefinitionInput {
  proposalHash: string;
  sourcePath: string;
}

export interface ReviewedFilesInput {
  files: string[];
  reviewed: boolean;
}

export type WorkspaceEvent = {
  type: 'workspace.snapshot';
  seq: number;
  snapshot: WorkspaceSnapshot;
};

// ---------------------------------------------------------------------------
// Managed threads (0.5.0). A thread is the durable
// conversation bound to a work unit, a turn is one user-to-agent run, a
// provider is the agent runtime the host drives, and the runtime mode is the
// thread's permission policy. Threads never feed merge readiness: only Git and
// trusted gates do.
// ---------------------------------------------------------------------------

/** The agent runtimes the host can drive. */
export type ProviderKind = 'claude-code' | 'codex';

/**
 * Permission policy for a thread, mapped onto each provider's native flags.
 * `plan` is read-only; `auto-accept-edits` allows file edits; `auto` uses the
 * provider's own automatic review; `full-access` runs without prompts.
 */
export type RuntimeMode = 'plan' | 'supervised' | 'auto-accept-edits' | 'auto' | 'full-access';

/** A worker does a task in a worktree; an orchestrator plans and drives workers for a project. */
export type ThreadRole = 'worker' | 'orchestrator' | 'adversary' | 'designer';

/** `running` while a turn's provider process is alive; otherwise `idle`. */
export type ThreadStatus = 'idle' | 'running';

export type TurnOutcome = 'completed' | 'failed' | 'interrupted';

export interface Thread {
  id: string;
  /** The worktree this thread works in. Absent for an orchestrator, which runs read-only at the project root. */
  workUnitId?: string;
  role: ThreadRole;
  projectId?: string;
  taskId?: string;
  /** The thread that started this one, for sub-agents in a swarm. */
  parentThreadId?: string;
  createdBy?: Actor;
  provider: ProviderKind;
  runtimeMode: RuntimeMode;
  /** Provider model override; absent means the provider's default. */
  model?: string;
  title: string;
  status: ThreadStatus;
  /** The provider's own session identifier, used to resume the conversation. */
  providerSessionId?: string;
  /** Outcome of the most recent finished turn. */
  lastTurnOutcome?: TurnOutcome;
  createdAt: string;
  updatedAt: string;
}

export type ThreadItem =
  | { kind: 'user-message'; text: string }
  | { kind: 'assistant-message'; text: string }
  | { kind: 'reasoning'; text: string }
  | {
      kind: 'tool-call';
      toolCallId: string;
      name: string;
      summary: string;
      /** Files the tool writes, as the agent named them (absolute or worktree-relative). */
      paths?: string[];
      /** Text the tool wrote, clipped; lets the lens trace a hunk to the edit that produced it. */
      added?: string;
    }
  | { kind: 'tool-result'; toolCallId: string; output: string; isError: boolean }
  | { kind: 'turn-started'; runtimeMode: RuntimeMode; model?: string }
  | { kind: 'turn-finished'; outcome: TurnOutcome; detail?: string; durationMs: number }
  | { kind: 'notice'; text: string }
  | { kind: 'approval-requested'; approvalId: string; toolName: string; summary: string }
  | { kind: 'approval-resolved'; approvalId: string; decision: 'allow' | 'deny'; by: string; message?: string };

/** One persisted fact in a thread. `seq` is dense and ordered per thread. */
export interface ThreadEvent {
  threadId: string;
  seq: number;
  turnId: string;
  at: string;
  item: ThreadItem;
}

export interface ThreadDetail {
  thread: Thread;
  events: ThreadEvent[];
}

export interface ThreadCreateInput {
  provider: ProviderKind;
  /** Link the thread to a task on the board. */
  taskId?: string;
  prompt: string;
  runtimeMode?: RuntimeMode;
  model?: string;
  title?: string;
}

export interface TurnInput {
  prompt: string;
  runtimeMode?: RuntimeMode;
  model?: string;
}

/** Messages on `GET /threads/{id}/events`. */
export type ThreadStreamEvent =
  | { type: 'thread.event'; event: ThreadEvent }
  | { type: 'thread.updated'; thread: Thread };


// ---------------------------------------------------------------------------
// Projects, tasks, and the shared board (0.6.0). A project groups the repos of
// one product. Tasks are the units of work agents and people pick up; the
// board is the shared context every agent reads and writes through the host's
// MCP server: who works on what, which paths are claimed, decisions, blockers.
// ---------------------------------------------------------------------------

export type Actor =
  | { kind: 'human'; userId: string; name: string }
  | { kind: 'agent'; threadId: string; provider: ProviderKind; role: ThreadRole; name: string }
  | { kind: 'system'; name: string };

export interface Project {
  id: string;
  name: string;
  description: string;
  /** Canonical repository roots that belong to this product. */
  repositories: string[];
  /** How the workspace behaves for this project. Absent fields take their defaults. */
  settings?: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

/** Per-project behaviour (0.10.0). */
export interface ProjectSettings {
  /** Start an adversary automatically when a task moves to review. Default true. */
  autoAttack?: boolean;
  /** Automatic adversary rounds per change before a person must ask for another. Default 3. */
  maxAutoRounds?: number;
}

export interface ProjectInput {
  name: string;
  description?: string;
  repositories: string[];
  settings?: ProjectSettings;
}

export type TaskStatus = 'todo' | 'in-progress' | 'blocked' | 'review' | 'done' | 'cancelled';

export interface Task {
  id: string;
  projectId: string;
  parentTaskId?: string;
  title: string;
  description: string;
  status: TaskStatus;
  /** The repository the task's worktree is created from. */
  repositoryRoot?: string;
  /** The work unit (worktree) the task runs in, once started. */
  workUnitId?: string;
  /** The thread currently assigned to the task. */
  assigneeThreadId?: string;
  /** Path globs the task claims, so parallel agents avoid colliding. */
  claims: string[];
  /** What must be true when this task is done; agents may propose it, only a person approves it. */
  contract?: TaskContract;
  createdBy: Actor;
  createdAt: string;
  updatedAt: string;
}

export interface TaskInput {
  title: string;
  description?: string;
  parentTaskId?: string;
  repositoryRoot?: string;
  claims?: string[];
}

export interface TaskPatch {
  title?: string;
  description?: string;
  status?: TaskStatus;
  claims?: string[];
}

/** Start an agent on a task: creates the task's branch and worktree if needed, then a worker thread. */
export interface StartTaskInput {
  /** `auto` routes to the provider with the best track record for this kind of work. */
  provider: ProviderKind | 'auto';
  runtimeMode?: RuntimeMode;
  model?: string;
  /** Extra instructions; the task title and description are always sent. */
  prompt?: string;
  baseRef?: string;
}

export interface OrchestratorInput {
  provider: ProviderKind;
  prompt: string;
  model?: string;
}

export type BoardEntryKind = 'created' | 'status' | 'note' | 'decision' | 'blocker' | 'handoff' | 'claim' | 'agent';

export interface BoardEntry {
  id: string;
  projectId: string;
  taskId?: string;
  actor: Actor;
  kind: BoardEntryKind;
  text: string;
  at: string;
}

export type ApprovalStatus = 'pending' | 'allowed' | 'denied' | 'expired';

/** An agent in supervised mode asking before it runs a tool. */
export interface Approval {
  id: string;
  threadId: string;
  projectId?: string;
  toolName: string;
  summary: string;
  /** The tool input as JSON, clipped. */
  input: string;
  status: ApprovalStatus;
  requestedAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export type NeedsYouKind = 'approval' | 'turn-failed' | 'task-blocked' | 'task-review' | 'merge-conflict' | 'check-failed';

export interface NeedsYouItem {
  kind: NeedsYouKind;
  title: string;
  detail: string;
  taskId?: string;
  threadId?: string;
  workUnitId?: string;
  approvalId?: string;
}

export interface ProjectWorkUnitSummary {
  workUnitId: string;
  task: string;
  branch: string;
  repositoryRoot: string;
  mergeReadiness: MergeReadinessStatus;
  changedFiles: number;
}

/** Everything mission control needs for one project. */
export interface ProjectOverview {
  project: Project;
  tasks: Task[];
  threads: Thread[];
  entries: BoardEntry[];
  approvals: Approval[];
  workUnits: ProjectWorkUnitSummary[];
  needsYou: NeedsYouItem[];
  counts: { runningAgents: number; openTasks: number; needsYou: number };
}

/** One row per project on the all-products dashboard. */
export interface ProjectSummary {
  project: Project;
  counts: ProjectOverview['counts'];
  topNeedsYou?: NeedsYouItem;
}

export type UserRole = 'owner' | 'member';

export interface User {
  id: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface Session {
  user: User;
  /** True when the request came from the host machine without a sign-in. */
  local: boolean;
}

/** Messages on the workspace event stream besides snapshots. */
export type BoardEvent = { type: 'board.changed'; seq: number; projectId: string } | { type: 'views.changed'; seq: number; viewId: string };


// ---------------------------------------------------------------------------
// The Lens (0.7.0): a review of one change that says what to read first, why
// each hunk exists, and where an agent may have gamed its own checks. Built
// deterministically from the diff, the agent transcripts the host recorded,
// and the board; it is evidence for a person, never a verdict on its own.
// ---------------------------------------------------------------------------

export type LensCategory = 'read-first' | 'source' | 'skippable';
export type LensSeverity = 'high' | 'medium' | 'info';

export type LensFlagCode =
  | 'test-assertion-removed'
  | 'test-expectation-changed'
  | 'test-skipped'
  | 'test-focused'
  | 'test-removed'
  | 'test-file-deleted'
  | 'check-bypassed'
  | 'test-mode-branch'
  | 'secret'
  | 'type-suppressed'
  | 'error-swallowed'
  | 'out-of-scope'
  | 'unexplained'
  | 'dependency-change'
  | 'debug-leftover'
  | 'todo-added'
  | 'policy';

export interface LensFlag {
  code: LensFlagCode;
  severity: LensSeverity;
  title: string;
  detail: string;
  /** Indexes into the hunk's lines that triggered the flag. */
  lines?: number[];
  /** For `policy` flags: the house rule that raised it. */
  policyId?: string;
}

export interface LensLine {
  kind: 'add' | 'del' | 'ctx';
  text: string;
  oldLine?: number;
  newLine?: number;
}

/** Why a hunk exists, traced to the agent action that wrote it. */
export interface Provenance {
  /** `agent`: an edit's text matches; `agent-touched`: an agent edited the file but not this text; `unexplained`: no recorded agent action covers it. */
  kind: 'agent' | 'agent-touched' | 'unexplained';
  threadId?: string;
  turnId?: string;
  agent?: string;
  provider?: ProviderKind;
  tool?: string;
  at?: string;
  /** What the agent was asked in that turn. */
  instruction?: string;
  /** What the agent said just before the edit. */
  rationale?: string;
  taskId?: string;
  taskTitle?: string;
  /** Share of the hunk's added lines found in the matched edit, 0–1. */
  confidence?: number;
}

export interface LensHunk {
  id: string;
  header: string;
  lines: LensLine[];
  added: number;
  removed: number;
  category: LensCategory;
  flags: LensFlag[];
  provenance?: Provenance;
  /** True when lines were cut to keep the payload bounded; the per-file diff has them all. */
  truncated?: boolean;
}

export interface LensFile {
  path: string;
  previousPath?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'binary';
  category: LensCategory;
  /** Why a file was judged skippable, e.g. "lockfile". */
  reason?: string;
  isTest: boolean;
  flags: LensFlag[];
  hunks: LensHunk[];
  added: number;
  removed: number;
}

export interface LensSummary {
  files: number;
  hunks: number;
  changedLines: number;
  readFirstLines: number;
  sourceLines: number;
  skippableLines: number;
  flags: Record<LensSeverity, number>;
  /** Changed lines by provenance; `unknown` when no agent transcript covers this worktree. */
  provenance: { traced: number; touched: number; unexplained: number; unknown: number };
  /** One plain sentence: what this change is and what to look at. */
  verdict: string;
}

export interface LensAgent {
  threadId: string;
  name: string;
  provider: ProviderKind;
  role: ThreadRole;
  taskTitle?: string;
}

export interface Lens {
  workUnitId: string;
  /** Which diff this lens judges: the whole change against base, or a replay range. */
  range: { from: string; to: string; label: string };
  fingerprint: string;
  summary: LensSummary;
  files: LensFile[];
  agents: LensAgent[];
}

/** A snapshot of a managed worktree after an agent turn, kept as a hidden Git ref. */
export interface Checkpoint {
  id: string;
  workUnitId: string;
  threadId?: string;
  turnId?: string;
  commit: string;
  at: string;
  label: string;
  agent?: string;
  provider?: ProviderKind;
  outcome?: TurnOutcome;
  /** Files changed since the previous checkpoint. */
  files: string[];
  additions: number;
  deletions: number;
}

export interface Timeline {
  workUnitId: string;
  base: { commit: string; label: string };
  checkpoints: Checkpoint[];
}

/** A review comment sent to the agent working in a worktree. */
export interface ReviewCommentInput {
  /** `rule: true` also learns the comment as a house rule for this path. */
  items: { path: string; line?: number; excerpt?: string; text: string; rule?: boolean }[];
  /** The thread to send to; defaults to the agent assigned to the worktree. */
  threadId?: string;
}

export interface ReviewCommentResult {
  threadId: string;
  delivered: 'sent' | 'queued';
}

// --- Living map -------------------------------------------------------------

export interface MapEntry {
  name: string;
  path: string;
  kind: 'dir' | 'file';
  /** Bytes at HEAD of the project repository; at least 1 so new files have area. */
  size: number;
  files: number;
}

export interface MapTree {
  repositoryRoot: string;
  dir: string;
  entries: MapEntry[];
}

export interface MapChange {
  repositoryRoot: string;
  path: string;
  workUnitId: string;
  branch: string;
  taskId?: string;
  taskTitle?: string;
  additions: number;
  deletions: number;
  status: ChangeFileStatus;
}

export interface MapClaim {
  repositoryRoot: string;
  glob: string;
  taskId: string;
  taskTitle: string;
  assigneeThreadId?: string;
}

export interface MapPresence {
  threadId: string;
  name: string;
  provider: ProviderKind;
  role: ThreadRole;
  repositoryRoot: string;
  path: string;
  at: string;
  running: boolean;
  workUnitId?: string;
}

export interface MapCollisionSide {
  /** Empty for a task that has not started yet. */
  workUnitId: string;
  taskId?: string;
  branch: string;
  taskTitle?: string;
  agent?: string;
}

/**
 * Two active branches that touch the same files. `conflict`: Git's merge-tree
 * says their committed work conflicts with each other today; `overlap`: both
 * change the same files (including uncommitted edits), which may conflict.
 */
export interface MapCollision {
  /** `predicted`: planned work whose claims overlap active or planned work, before anyone writes code. */
  kind: 'conflict' | 'overlap' | 'predicted';
  repositoryRoot: string;
  paths: string[];
  a: MapCollisionSide;
  b: MapCollisionSide;
}

export interface ProjectMap {
  projectId: string;
  repositories: { root: string; name: string }[];
  changes: MapChange[];
  claims: MapClaim[];
  presence: MapPresence[];
  collisions: MapCollision[];
  generatedAt: string;
}


// ---------------------------------------------------------------------------
// Governing intent (0.8.0). A person approves what must be true; agents build
// it, other agents and the host try to break it, and the system remembers the
// person's judgement so the next review costs less.
// ---------------------------------------------------------------------------

/** A command that proves part of a contract. Runs with `shell: false` in the worktree. */
export interface ContractCheck {
  name: string;
  program: string;
  args: string[];
  timeoutMs?: number;
}

export type ContractStatus = 'draft' | 'approved';

export interface TaskContract {
  /** What the change is for, in a sentence or two. */
  intent: string;
  /** What must never break. Proven by checks, or by an adversary failing to break it. */
  invariants: string[];
  /** Commands that must pass on the exact current diff. */
  checks: ContractCheck[];
  /** Path globs the change may touch. Empty means the task's claims. */
  blastRadius: string[];
  /** Optional command printing one output line per recorded input, run on base and on the change. */
  probe?: { program: string; args: string[] };
  status: ContractStatus;
  /** Hash of the approved clauses; an agent edit after approval cannot match it. */
  hash?: string;
  proposedBy: Actor;
  approvedBy?: string;
  approvedAt?: string;
}

export interface ContractInput {
  intent: string;
  invariants?: string[];
  /** Commands as single strings, e.g. "pnpm test -- csv". Parsed into argument vectors. */
  checks?: { name: string; command: string; timeoutMs?: number }[];
  blastRadius?: string[];
  probe?: string;
}

export type ClauseStatus = 'satisfied' | 'violated' | 'unproven';

export interface ContractClause {
  kind: 'blast-radius' | 'check' | 'invariant' | 'adversary' | 'mutation' | 'behaviour';
  label: string;
  status: ClauseStatus;
  detail: string;
}

export interface ContractVerdict {
  status: ClauseStatus | 'no-contract' | 'draft';
  clauses: ContractClause[];
  fingerprint: string;
  evaluatedAt: string;
}

export type FindingSeverity = 'high' | 'medium' | 'low';

export interface AdversaryFinding {
  id: string;
  roundId: string;
  workUnitId: string;
  severity: FindingSeverity;
  title: string;
  detail: string;
  /** How to reproduce: a test file, a command, or input. */
  reproduction?: string;
  /** True when the adversary demonstrated a real failure, not just a concern. */
  broke: boolean;
  /** The contract invariant this breaks, in the adversary's words, if any. */
  invariant?: string;
  status: 'open' | 'fixed' | 'dismissed';
  at: string;
}

export interface AdversaryRound {
  id: string;
  workUnitId: string;
  threadId: string;
  provider: ProviderKind;
  /** The provider that built the change, for the cross-provider claim. */
  builtBy?: ProviderKind;
  fingerprint: string;
  outcome: 'running' | 'resisted' | 'broken' | 'failed';
  findings: number;
  /** `auto`: started because the task moved to review; `manual`: a person or agent asked. */
  trigger?: 'auto' | 'manual';
  startedAt: string;
  finishedAt?: string;
}

export interface Mutant {
  id: string;
  path: string;
  line: number;
  original: string;
  mutated: string;
  operator: string;
  status: 'killed' | 'survived' | 'error';
}

export interface MutationReport {
  workUnitId: string;
  fingerprint: string;
  command: string;
  total: number;
  killed: number;
  mutants: Mutant[];
  durationMs: number;
  at: string;
  /** Set when mutation testing could not run, e.g. no check command. */
  skipped?: string;
}

export interface BehaviourSample {
  index: number;
  before: string;
  after: string;
}

export interface BehaviourReport {
  workUnitId: string;
  fingerprint: string;
  command: string;
  total: number;
  changed: number;
  samples: BehaviourSample[];
  at: string;
  error?: string;
}

export type ReversibilityLevel = 'reversible' | 'guarded' | 'irreversible';

export interface Reversibility {
  level: ReversibilityLevel;
  reasons: string[];
  /** Steps that undo this change once merged. */
  undo: string[];
}

export interface PolicyHit {
  policyId: string;
  text: string;
  path: string;
  line?: number;
}

/** Everything that says whether a change can be trusted without reading it. */
export interface Proof {
  workUnitId: string;
  taskId?: string;
  /** The contract's terms, as proposed or approved. */
  terms?: TaskContract;
  contract: ContractVerdict;
  rounds: AdversaryRound[];
  findings: AdversaryFinding[];
  mutation?: MutationReport;
  behaviour?: BehaviourReport;
  reversibility: Reversibility;
  policyHits: PolicyHit[];
}

export type PolicyKind = 'taste' | 'decision' | 'suppression';

/**
 * A house rule learned from a person's review. Taste and decisions are given to
 * every agent and, with a pattern, enforced by the Lens; suppressions silence a
 * flag the person judged acceptable in certain paths.
 */
export interface Policy {
  id: string;
  projectId?: string;
  kind: PolicyKind;
  text: string;
  /** Regular expression matched against added lines. */
  pattern?: string;
  /** Path globs the rule applies to; empty means everywhere. */
  paths: string[];
  /** For suppressions: the flag silenced. */
  flagCode?: LensFlagCode;
  source: 'comment' | 'dismissal' | 'manual';
  createdBy: string;
  createdAt: string;
  hits: number;
}

export interface PolicyInput {
  projectId?: string;
  kind: PolicyKind;
  text: string;
  pattern?: string;
  paths?: string[];
  flagCode?: LensFlagCode;
  source?: Policy['source'];
}

export type WorkArea = 'tests' | 'migration' | 'ui' | 'api' | 'infra' | 'docs' | 'core';

/** How a provider has performed in one kind of work, from recorded outcomes. */
export interface TrackRecord {
  provider: ProviderKind;
  area: WorkArea;
  turns: number;
  contractsSatisfied: number;
  contractsViolated: number;
  /** Turns whose change carried a high-severity integrity flag. */
  gamedChecks: number;
  /** Adversary rounds against this provider's work that broke it. */
  broken: number;
  resisted: number;
  /** Mean share of mutants killed, 0–1, when measured. */
  mutationKillRate?: number;
}

export type Disposition = 'needs-you' | 'audit' | 'cleared';

export interface QueueEntry {
  workUnitId: string;
  projectId?: string;
  projectName?: string;
  title: string;
  branch: string;
  disposition: Disposition;
  /** Why it landed here, most important first. Never a numeric score. */
  reasons: string[];
  reversibility: ReversibilityLevel;
}

export interface AttentionQueue {
  entries: QueueEntry[];
  /** How audits of cleared work have gone, and what that bounds. */
  audit: { sampled: number; clean: number; defects: number; rate: number; statement: string };
  generatedAt: string;
}

export interface Brief {
  since: string;
  generatedAt: string;
  turns: number;
  tasksReady: number;
  contractsAwaitingApproval: number;
  contractsViolated: number;
  adversaryBreaks: number;
  rulesLearned: number;
  needsYou: QueueEntry[];
  headline: string;
}


// ---------------------------------------------------------------------------
// Views (0.9.0): a GUI each person shapes by asking for it. A view is a
// declarative layout of widgets from a fixed, hand-built catalog, each bound to
// live data through filters. Views are data, never code: a composed view can
// only arrange what the catalog already renders.
// ---------------------------------------------------------------------------

export type WidgetType =
  | 'stats'
  | 'attention'
  | 'changes'
  | 'tasks'
  | 'agents'
  | 'activity'
  | 'map'
  | 'radar'
  | 'track-records'
  | 'house-rules'
  | 'orchestrator'
  | 'note';

export type StatMetric = 'needs-you' | 'cleared' | 'running-agents' | 'open-tasks' | 'adversary-breaks' | 'contracts-violated' | 'rules-learned' | 'turns';

export interface WidgetFilter {
  /** Limit to one project. */
  projectId?: string;
  dispositions?: Disposition[];
  statuses?: TaskStatus[];
  provider?: ProviderKind;
  /** Only changes or tasks with problems. */
  flaggedOnly?: boolean;
  metrics?: StatMetric[];
  limit?: number;
  /** Text for a note widget. */
  text?: string;
}

export interface Widget {
  id: string;
  type: WidgetType;
  title: string;
  /** Columns of a three-column grid. */
  span: 1 | 2 | 3;
  filter: WidgetFilter;
}

export interface ViewSpec {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  /** Shared views appear for everyone on the workspace; only the owner edits them. */
  shared: boolean;
  /** What the person asked for, kept so the view can be recomposed. */
  prompt?: string;
  widgets: Widget[];
  createdAt: string;
  updatedAt: string;
}

export interface ViewInput {
  name: string;
  widgets: Omit<Widget, 'id'>[] | Widget[];
  shared?: boolean;
  prompt?: string;
}

export interface ComposeInput {
  /** What the person wants to see, in their words. */
  prompt: string;
  /** Recompose an existing view instead of creating one. */
  viewId?: string;
  /** Ask an agent to refine the instant draft. */
  refineWith?: ProviderKind;
}

export interface ComposeResult {
  view: ViewSpec;
  /** How the request was understood, one line per widget. */
  understood: string[];
  /** Set when an agent is refining the draft; the view updates when it finishes. */
  threadId?: string;
}

/** The widget catalog: what each widget shows and which filters it honours. */
export interface WidgetCatalogEntry {
  type: WidgetType;
  title: string;
  description: string;
  filters: (keyof WidgetFilter)[];
  defaultSpan: 1 | 2 | 3;
}

/** How the workspace looks and where it opens, per person. Agents may change it on request. */
export interface Preferences {
  theme: 'light' | 'dark' | 'system';
  density: 'comfortable' | 'compact';
  accent: 'forest' | 'ocean' | 'plum' | 'amber' | 'graphite';
  /** Where the app opens: mission control, the review queue, or one of the person's views. */
  home: string;
}

/** A starting point for a view: a named layout for a way of working. */
export interface ViewTemplate {
  id: string;
  name: string;
  description: string;
  /** Who it is for, in a phrase. */
  forWhom: string;
  widgets: Omit<Widget, 'id'>[];
}

export interface ComposeEditResult extends ComposeResult {
  /** True when the request was understood as an edit of the current view rather than a new layout. */
  edited: boolean;
}

// ---------------------------------------------------------------------------
// Housekeeping (0.10.0): the host cleans up only what it owns — scratch
// checkouts, old checkpoint refs, and orphaned run files — never a registered
// worktree.

export interface HousekeepingAction {
  kind: 'scratch' | 'checkpoints' | 'run-file';
  /** What is (or was) removed, in words. */
  description: string;
  workUnitId?: string;
  path?: string;
  /** Checkpoints dropped, for kind `checkpoints`. */
  count?: number;
  bytes?: number;
}

export interface HousekeepingReport {
  at: string;
  /** True when this only lists what would be removed. */
  dryRun: boolean;
  actions: HousekeepingAction[];
  bytesFreed: number;
  /** Anything that could not be removed, and why. */
  errors: string[];
}

export interface HousekeepingStatus {
  last?: HousekeepingReport;
  /** What the next run would remove now. */
  pending: HousekeepingReport;
  policy: { scratchIdleDays: number; archivedRetentionDays: number; maxCheckpointsPerUnit: number; keepAdversaryCheckouts: number; intervalHours: number };
}

