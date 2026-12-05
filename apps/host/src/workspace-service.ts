import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type {
  AgentActivity,
  AgentSession,
  AttentionItem,
  GateDefinition,
  GateDefinitionInput,
  GateProposal,
  GateRun,
  MergeReadiness,
  ReviewedFilesInput,
  WorkUnit,
  WorkUnitRegistration,
  WorkUnitView,
  WorkspaceEvent,
  WorkspaceSnapshot,
  WorkspaceSnapshotStatus,
} from '@review-workspace/schema';
import { WORKSPACE_SCHEMA_VERSION } from '@review-workspace/schema';
import type { RepositoryInspection } from '@review-workspace/adapter-api';
import { AgentActivityObserver, summarize } from './agent-activity.js';
import { sha256, stableJson } from './hash.js';
import { GitCliRepositoryAdapter } from './git-adapter.js';
import { LocalProcessGateProvider } from './gate-provider.js';
import { assessRisk } from './risk.js';
import { WorkspaceStore, isWithinPath } from './store.js';
import { inferPathTokens } from './task-scope.js';
import { defaultProviders, type ProviderRegistry } from './providers/index.js';
import { ThreadService } from './thread-service.js';
import { BoardService, LOCAL_OWNER } from './board.js';
import { McpServer } from './mcp.js';
import type { Actor, BoardEvent, Thread, TurnOutcome, Lens, ReviewCommentInput, ReviewCommentResult, Task, ThreadCreateInput, ThreadDetail, Timeline } from '@review-workspace/schema';
import { CheckpointService } from './checkpoints.js';
import { MapService } from './map.js';
import { PolicyService } from './policy.js';
import { ProofService } from './proof-service.js';
import { ScratchSpace } from './verification.js';
import { HousekeepingService } from './housekeeping.js';
import { ViewService } from './views.js';
import { buildLens, type LensThread } from './lens.js';
import { ThreadConflictError } from './thread-service.js';

type Subscriber = (event: WorkspaceEvent | BoardEvent) => void;

/** Bounded parallel map so a large workspace never spawns unbounded Git processes. */
const INSPECTION_CONCURRENCY = 4;

async function mapBounded<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

function latestRunsByGate(runs: readonly GateRun[]): Map<string, GateRun> {
  const latest = new Map<string, GateRun>();
  for (const run of runs) if (!latest.has(run.gateId)) latest.set(run.gateId, run);
  return latest;
}

function mergeReadiness(
  change: NonNullable<WorkUnitView['change']>,
  mergeConflict: boolean | null,
  gates: readonly GateDefinition[],
  latestRuns: ReadonlyMap<string, GateRun>,
): MergeReadiness {
  if (!change.baseCommit) return { status: 'unknown', reasons: ['The configured base reference does not resolve.'] };
  const reasons: string[] = [];
  if (change.dirty) reasons.push('The worktree contains uncommitted changes.');
  if (mergeConflict === true) reasons.push('The branch conflicts with the configured base reference.');
  if (mergeConflict === null && !change.dirty && change.ahead > 0) reasons.push('Git could not determine conflict status.');

  const required = gates.filter((gate) => gate.required);
  for (const gate of required) {
    const run = latestRuns.get(gate.id);
    if (!run || run.definitionHash !== gate.definitionHash || run.worktreeFingerprint !== change.fingerprint) {
      reasons.push(`${gate.name} has no current result for this diff.`);
    } else if (run.status !== 'passed') {
      reasons.push(`${gate.name} did not pass.`);
    }
  }

  if (reasons.length > 0) return { status: 'blocked', reasons };
  if (change.ahead === 0) return { status: 'unknown', reasons: ['The branch has no commits ahead of the base reference.'] };
  if (required.length === 0) return { status: 'unknown', reasons: ['No required trusted gates are configured.'] };
  return { status: 'ready', reasons: ['The branch is clean, conflict-free, ahead of base, and all required trusted gates passed.'] };
}

/** Task worktrees live beside the data directory, never inside a repository the user works in. */
export function defaultWorktreesDirectory(dataDirectory: string): string {
  return path.join(path.dirname(dataDirectory), `${path.basename(dataDirectory)}-worktrees`);
}

function describeAgents(sessions: readonly AgentSession[]): string {
  const labels = [...new Set(sessions.map((session) => session.agentLabel))];
  return labels.length > 0 ? labels.join(' and ') : 'An agent';
}

function attentionFor(view: Omit<WorkUnitView, 'attention' | 'queueTier'>, mergeConflict: boolean | null): AttentionItem[] {
  const items: AttentionItem[] = [];
  const add = (kind: AttentionItem['kind'], severity: AttentionItem['severity'], title: string, detail: string) => {
    items.push({ id: `${view.workUnit.id}:${kind}:${items.length}`, workUnitId: view.workUnit.id, kind, severity, title, detail });
  };
  if (!view.change) add('unavailable', 'high', 'Worktree unavailable', 'Git inspection failed for this registered path.');
  const activity = view.agentActivity;
  if (activity.state === 'working') {
    const open = activity.sessions.filter((session) => !session.lastTurnComplete);
    add('agent-working', 'low', 'Agent still working', `${describeAgents(open)} has an open turn here. Review may be premature.`);
  } else if (activity.state === 'stalled') {
    const open = activity.sessions.filter((session) => !session.lastTurnComplete);
    add('agent-stalled', 'medium', 'Agent stopped mid-turn', `${describeAgents(open)} started a turn and stopped writing. It may have been interrupted, or be inside a long tool call.`);
  }
  if (mergeConflict === true) add('merge-conflict', 'high', 'Resolve merge conflict', 'The clean branch does not merge into the configured base ref.');
  for (const reason of view.risk.reasons) {
    if (reason.code.startsWith('gate.failed')) add('gate-failed', 'high', reason.label, reason.detail);
    else if (reason.code.startsWith('gate.stale')) add('gate-stale', 'medium', reason.label, reason.detail);
    else if (reason.code.startsWith('scope.')) add('scope', 'medium', reason.label, reason.detail);
  }
  if (view.change && view.change.files.length > 0) add('ready-for-review', view.risk.level, 'Changes ready for review', `${view.change.files.length} changed file${view.change.files.length === 1 ? '' : 's'}.`);
  return items;
}

/** Normalize a client-supplied file path for the per-file diff endpoint, or null when unsafe. */
function normalizeReviewPath(filePath: string): string | null {
  if (path.isAbsolute(filePath)) return null;
  const normalized = filePath.replaceAll('\\', '/').replace(/^\.\//, '');
  if (!normalized || normalized === '.' || normalized.split('/').includes('..')) return null;
  return normalized;
}

function queueTier(view: Omit<WorkUnitView, 'attention' | 'queueTier'>, mergeConflict: boolean | null): number {
  if (!view.change || mergeConflict === true || view.risk.reasons.some((item) => item.code.startsWith('gate.failed'))) return 0;
  // An agent that stopped mid-turn needs a look; one still writing does not yet.
  if (view.agentActivity.state === 'stalled') return 1;
  if (view.agentActivity.state === 'working') return 4;
  if (view.risk.level === 'high') return 1;
  if (view.change.files.length > 0) return 2;
  return 3;
}

export class WorkspaceService {
  private readonly git: GitCliRepositoryAdapter;
  private readonly gates = new LocalProcessGateProvider();
  private readonly agents = new AgentActivityObserver();
  private readonly subscribers = new Set<Subscriber>();
  /** Last published view per active work unit, so partial snapshots keep prior evidence. */
  private readonly views = new Map<string, WorkUnitView>();
  /** Cached Git inspection per work unit, reused by cheap agent-only refreshes. */
  private readonly inspections = new Map<string, RepositoryInspection>();
  private snapshot: WorkspaceSnapshot = {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    seq: 0,
    generatedAt: new Date().toISOString(),
    workUnits: [],
    status: 'stale',
    inspectedAt: new Date().toISOString(),
    staleReason: 'Waiting for the first reconciliation.',
  };
  private watcher: FSWatcher | undefined;
  private interval: NodeJS.Timeout | undefined;
  private refreshDebounce: NodeJS.Timeout | undefined;
  private refreshing: Promise<void> | undefined;
  /** Worktree paths with known changes not yet reinspected (coalesced watcher input). */
  private readonly pendingPaths = new Set<string>();
  private fullRefreshRequested = false;
  private agentOnlyRequested = false;
  /** Paths the watcher refused; the periodic tick covers them by Git polling. */
  private readonly watchFailures = new Set<string>();
  /** Watcher errors that could not be mapped to a registered path, reported once. */
  private readonly degradedUnknownMessages = new Set<string>();
  private degradedUnknown = false;
  /** Paths whose last Git inspection failed. */
  private readonly inspectionFailures = new Set<string>();

  /** Managed agent threads on registered worktrees. */
  readonly threads: ThreadService;
  /** Projects, tasks, and the shared board. */
  readonly board: BoardService;
  /** The MCP server agents use to reach the board. */
  readonly mcp: McpServer;
  /** Replay snapshots after each managed turn. */
  readonly checkpoints: CheckpointService;
  /** The living map and collision radar. */
  readonly map: MapService;
  /** House rules learned from review. */
  readonly policies: PolicyService;
  /** Contracts, adversaries, mutation, behaviour, track records, and attention. */
  readonly proof: ProofService;
  /** Views (layouts) people compose by asking, and their preferences. */
  readonly layouts: ViewService;
  readonly housekeeping: HousekeepingService;
  private stopping = false;
  private boardSeq = 0;
  private readonly boardTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    readonly store: WorkspaceStore,
    deps: { git?: GitCliRepositoryAdapter; providers?: ProviderRegistry; worktreesDirectory?: string; maxRunning?: number } = {},
  ) {
    this.git = deps.git ?? new GitCliRepositoryAdapter();
    this.threads = new ThreadService(store, deps.providers ?? defaultProviders(), {
      resolveUnit: (id) => this.store.getWorkUnit(id),
      onActivityChange: () => {
        if (!this.stopping) void this.refresh({ agentOnly: true });
      },
      onThreadChanged: (thread) => {
        if (thread.projectId) this.emitBoard(thread.projectId);
      },
      onTurnFinished: (thread, outcome, summary, detail) => {
        if (this.stopping) return;
        // Checkpoint first, so the snapshot holds this turn's work before a woken parent starts the next.
        void this.checkpointTurn(thread, outcome).finally(() => {
          if (this.stopping) return;
          if (thread.role === 'adversary') this.proof.onAdversaryFinished(thread, outcome);
          else void this.proof.recordTurn(thread, outcome).catch(() => { /* track records are best effort */ });
          this.board.onTurnFinished(thread, outcome, summary, detail);
          this.board.flushAll();
          void this.proof.drainAttacks();
        });
      },
    }, { runDirectory: path.join(store.dataDirectory, 'run'), ...(deps.maxRunning ? { maxRunning: deps.maxRunning } : {}) });
    const worktreesDirectory = deps.worktreesDirectory ?? defaultWorktreesDirectory(store.dataDirectory);
    this.policies = new PolicyService(store);
    this.board = new BoardService({
      store,
      threads: this.threads,
      git: this.git,
      worktreesDirectory,
      views: () => this.snapshot.workUnits,
      register: (input) => this.register(input as WorkUnitRegistration),
      resolveUnit: (id) => this.store.getWorkUnit(id),
      onChanged: (projectId) => this.emitBoard(projectId),
      contextFor: (task) => {
        const contract = task.contract;
        const contractText = contract ? `\nContract${contract.status === 'approved' ? ' (approved by a person; you cannot change it)' : ' (draft, awaiting approval)'}:\n- Intent: ${contract.intent}\n${contract.invariants.map((item) => `- Must never break: ${item}`).join('\n')}${contract.checks.length ? `\n- Must pass: ${contract.checks.map((check) => [check.program, ...check.args].join(' ')).join('; ')}` : ''}${contract.blastRadius.length ? `\n- Touch only: ${contract.blastRadius.join(', ')}` : ''}\nAn adversary from another provider will try to break your change.` : '';
        return `${contractText}${this.policies.preamble(task.projectId)}`;
      },
      resolveProvider: (requested, task) => this.proof.resolveProvider(requested, task),
      onTaskStatus: (task, previous) => { if (!this.stopping) this.proof.onTaskStatus(task, previous); },
    });
    this.checkpoints = new CheckpointService(store, path.join(store.dataDirectory, 'run'));
    this.map = new MapService(store, this.board, () => this.snapshot.workUnits);
    this.proof = new ProofService({
      store,
      threads: this.threads,
      board: this.board,
      checkpoints: this.checkpoints,
      policies: this.policies,
      scratch: new ScratchSpace(path.join(worktreesDirectory, '.scratch')),
      providers: () => [...(deps.providers ?? defaultProviders()).keys()],
      views: () => this.snapshot.workUnits,
      lens: (workUnitId) => this.lens(workUnitId),
      refresh: (unit) => this.refresh({ worktreePaths: [unit.worktreePath] }),
      onChanged: (projectId) => { if (projectId) this.emitBoard(projectId); },
    });
    this.layouts = new ViewService({
      store,
      threads: this.threads,
      scratchDirectory: path.join(store.dataDirectory, 'run'),
      onChanged: (viewId) => {
        if (this.stopping) return;
        const event: BoardEvent = { type: 'views.changed', seq: ++this.boardSeq, viewId };
        for (const subscriber of this.subscribers) subscriber(event);
      },
    });
    this.mcp = new McpServer(this.board, this.threads, this.proof, this.policies, this.layouts);
    this.housekeeping = new HousekeepingService({
      store,
      scratchRoot: path.join(worktreesDirectory, '.scratch'),
      runDirectory: path.join(store.dataDirectory, 'run'),
      anyRunning: () => this.threads.runningCount() > 0,
    });
  }

  private async checkpointTurn(thread: Thread, outcome: TurnOutcome): Promise<void> {
    const unit = thread.workUnitId ? this.store.getWorkUnit(thread.workUnitId) : undefined;
    if (!unit) return;
    const events = this.store.listThreadEvents(thread.id);
    const finished = [...events].reverse().find((event) => event.item.kind === 'turn-finished');
    if (!finished) return;
    const prompt = events.find((event) => event.turnId === finished.turnId && event.item.kind === 'user-message');
    const instruction = prompt?.item.kind === 'user-message' ? prompt.item.text : thread.title;
    try {
      await this.checkpoints.capture(unit, thread, finished.turnId, outcome, instruction);
      if (thread.projectId) this.emitBoard(thread.projectId);
    } catch (error) {
      process.stderr.write(`Checkpoint skipped for ${unit.worktreePath}: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  }

  private lensThreads(workUnitId: string): LensThread[] {
    return this.store.listThreads(workUnitId)
      .slice()
      .reverse()
      .map((thread) => ({ thread, events: this.store.listThreadEvents(thread.id) }));
  }

  private unitTasks(workUnitId: string): { tasks: Map<string, Task>; claims: string[] } {
    const tasks = new Map(this.store.listTasks().map((task) => [task.id, task]));
    const own = [...tasks.values()].filter((task) => task.workUnitId === workUnitId);
    const unit = this.store.getWorkUnit(workUnitId, { includeArchived: true });
    const claims = own.length ? [...new Set(own.flatMap((task) => task.claims))] : unit?.scope.allowedGlobs ?? [];
    return { tasks, claims };
  }

  /**
   * The Lens for a work unit: the whole change against base, or a replay slice
   * between two checkpoints (`base`, `current`, or checkpoint ids).
   */
  async lens(workUnitId: string, from?: string, to?: string): Promise<Lens> {
    const unit = this.requireUnit(workUnitId);
    const threads = this.lensThreads(unit.id);
    const { tasks, claims } = this.unitTasks(unit.id);
    const whole = (!from || from === 'base') && (!to || to === 'current');
    if (whole) {
      let diff = this.git.getCachedDiff(unit.id);
      if (diff === undefined) {
        await this.refresh({ worktreePaths: [unit.worktreePath] });
        diff = this.git.getCachedDiff(unit.id) ?? '';
      }
      const fingerprint = this.views.get(unit.id)?.change?.fingerprint ?? '';
      const lens = buildLens({ workUnitId: unit.id, worktreePath: unit.worktreePath, fingerprint, diff, threads, tasks, claims });
      this.policies.apply(lens, await this.projectIdFor(unit.id));
      return lens;
    }
    const start = await this.checkpoints.resolve(unit, from ?? 'base');
    const end = await this.checkpoints.resolve(unit, to ?? 'current');
    const diff = await this.checkpoints.diff(unit, start.commit, end.commit);
    // Only turns inside the slice may explain it.
    const checkpoints = this.store.listCheckpoints(unit.id);
    const seqOf = (checkpoint?: { id: string }) => (checkpoint ? Number(checkpoint.id.split(':').at(-1)) : undefined);
    const fromSeq = seqOf(start.checkpoint) ?? 0;
    const toSeq = seqOf(end.checkpoint) ?? Number.POSITIVE_INFINITY;
    const checkpointed = new Map(checkpoints.flatMap((checkpoint) => checkpoint.turnId ? [[checkpoint.turnId, seqOf(checkpoint)!] as const] : []));
    const turnFilter = new Set<string>();
    for (const { events } of threads) {
      for (const event of events) {
        const seq = checkpointed.get(event.turnId) ?? Number.POSITIVE_INFINITY;
        if (seq > fromSeq && seq <= toSeq) turnFilter.add(event.turnId);
      }
    }
    const lens = buildLens({
      workUnitId: unit.id, worktreePath: unit.worktreePath, fingerprint: `${start.commit}..${end.commit}`, diff, threads, tasks, claims, turnFilter,
      range: { from: from ?? 'base', to: to ?? 'current', label: `From ${start.label} to ${end.label}` },
    });
    this.policies.apply(lens, await this.projectIdFor(unit.id));
    return lens;
  }

  private async projectIdFor(workUnitId: string): Promise<string | undefined> {
    const task = this.store.listTasks().find((item) => item.workUnitId === workUnitId);
    if (task) return task.projectId;
    const unit = this.store.getWorkUnit(workUnitId);
    return unit ? (await this.board.projectForUnit(unit))?.id : undefined;
  }

  async timeline(workUnitId: string): Promise<Timeline> {
    return this.checkpoints.timeline(this.requireUnit(workUnitId));
  }

  /**
   * Send review comments to the agent working in a worktree. They arrive as
   * the agent's next instruction (queued while it is busy) and are posted to
   * the project board, so review closes the loop instead of ending in a note.
   */
  async comment(workUnitId: string, input: ReviewCommentInput, actor: Actor = LOCAL_OWNER): Promise<ReviewCommentResult> {
    const unit = this.requireUnit(workUnitId);
    const items = Array.isArray(input?.items) ? input.items.filter((item) => typeof item?.text === 'string' && item.text.trim() && typeof item.path === 'string') : [];
    if (items.length === 0) throw new Error('A comment needs text and a file.');
    if (items.length > 50) throw new Error('Send at most 50 comments at once.');
    const threads = this.store.listThreads(unit.id);
    const assignee = this.store.listTasks().find((task) => task.workUnitId === unit.id && task.assigneeThreadId)?.assigneeThreadId;
    const target = input.threadId ? threads.find((thread) => thread.id === input.threadId) : threads.find((thread) => thread.id === assignee) ?? threads[0];
    if (!target) throw new ThreadConflictError('No agent has worked in this worktree yet. Start one from the Thread tab.');
    const body = items.map((item) => {
      const where = `${item.path}${item.line ? `:${item.line}` : ''}`;
      const excerpt = item.excerpt?.trim() ? `\n  > ${item.excerpt.trim().slice(0, 400).split('\n').join('\n  > ')}` : '';
      return `- ${where}${excerpt}\n  ${item.text.trim().slice(0, 4_000)}`;
    }).join('\n');
    const message = `Review from ${actor.name} on your change in ${unit.branch}. Address each point, then reply with what you changed or why you disagree:\n${body}`;
    const projectId = await this.projectIdFor(unit.id);
    for (const item of items.filter((entry) => entry.rule)) {
      const dir = item.path.includes('/') ? `${item.path.slice(0, item.path.lastIndexOf('/'))}/**` : item.path;
      this.policies.create({ ...(projectId ? { projectId } : {}), kind: 'taste', text: item.text.trim(), paths: [dir], source: 'comment' }, actor.name);
    }
    const queued = this.threads.isRunning(target.id);
    this.board.noteHumanTurn(target.id);
    this.board.deliverMessage(target.id, message);
    if (target.projectId) {
      this.board.post(target.projectId, { kind: 'note', ...(target.taskId ? { taskId: target.taskId } : {}), text: `Review: ${items.length} comment${items.length === 1 ? '' : 's'} sent to ${target.title} (${items.map((item) => item.path).slice(0, 3).join(', ')}${items.length > 3 ? ', …' : ''}).` }, actor);
    }
    return { threadId: target.id, delivered: queued ? 'queued' : 'sent' };
  }

  /** Coalesce board changes per project so a burst of agent writes is one refresh for the UI. */
  private emitBoard(projectId: string): void {
    if (this.stopping || this.boardTimers.has(projectId)) return;
    const timer = setTimeout(() => {
      this.boardTimers.delete(projectId);
      const event: BoardEvent = { type: 'board.changed', seq: ++this.boardSeq, projectId };
      for (const subscriber of this.subscribers) subscriber(event);
    }, 100);
    timer.unref();
    this.boardTimers.set(projectId, timer);
  }

  /**
   * Start a thread from the Thread tab. A work unit whose repository belongs to
   * a project joins that project's board, so the agent sees and is seen by the
   * rest of the team.
   */
  async createThread(workUnitId: string, input: ThreadCreateInput, actor: Actor = LOCAL_OWNER): Promise<ThreadDetail> {
    const unit = this.store.getWorkUnit(workUnitId);
    const project = unit ? await this.board.projectForUnit(unit) : undefined;
    const task = input?.taskId ? this.board.requireTask(input.taskId) : undefined;
    if (task && project && task.projectId !== project.id) throw new Error('That task belongs to a different project.');
    const extras = project ? {
      projectId: project.id,
      ...(task ? { taskId: task.id } : {}),
      preamble: task && unit
        ? this.board.workerPreamble(project, task, unit)
        : `You are working in ${unit?.worktreePath} for project “${project.name}”, alongside other agents. The \`workspace\` MCP tools (board_overview, claim_paths, post_update, create_task) are your shared context with them and with the people on the project.`,
    } : {};
    const detail = await this.threads.create(workUnitId, input, actor, extras);
    if (task) this.store.saveTask({ ...this.board.requireTask(task.id), status: 'in-progress', assigneeThreadId: detail.thread.id, workUnitId, updatedAt: new Date().toISOString() });
    return detail;
  }

  /** A person sent a follow-up; it resets the thread's auto-turn budget. */
  async sendTurn(threadId: string, input: Parameters<ThreadService['sendTurn']>[1]) {
    const thread = this.threads.get(threadId);
    const cwd = thread && !thread.workUnitId && thread.projectId ? this.store.getProject(thread.projectId)?.repositories[0] : undefined;
    this.board.noteHumanTurn(threadId);
    return this.threads.sendTurn(threadId, input, cwd ? { cwd } : {});
  }

  current(): WorkspaceSnapshot {
    return this.snapshot;
  }

  /**
   * Archived work units, as lightweight views. They are no longer observed, so
   * no Git inspection runs here; the rows carry only registration identity and
   * the stored gate state. This is a read surface, never a deletion path.
   */
  async archived(): Promise<WorkspaceSnapshot> {
    const units = this.store.listWorkUnits({ includeArchived: true }).filter((unit) => unit.visibility === 'archived');
    const workUnits: WorkUnitView[] = units.map((unit) => ({
      workUnit: unit,
      change: null,
      agentActivity: { state: 'unknown', sessions: [] },
      risk: { level: 'low', sortScore: 0, reasons: [] },
      mergeReadiness: { status: 'unknown', reasons: ['Archived work unit.'] },
      gateDefinitions: this.store.listGateDefinitions(unit.repositoryId),
      gateProposals: [],
      gateRuns: this.store.listGateRuns(unit.id),
      attention: [],
      queueTier: 3,
    }));
    return { schemaVersion: WORKSPACE_SCHEMA_VERSION, seq: this.snapshot.seq, generatedAt: new Date().toISOString(), workUnits };
  }

  subscribe(subscriber: Subscriber): () => void {
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  }

  async start(): Promise<void> {
    const paths = this.store.listWorkUnits().map((unit) => unit.worktreePath);
    this.watcher = chokidar.watch(paths, {
      ignoreInitial: true,
      ignored: [/(^|[\\/])\.git([\\/]|$)/, /(^|[\\/])node_modules([\\/]|$)/, /(^|[\\/])dist([\\/]|$)/],
      awaitWriteFinish: { stabilityThreshold: 350, pollInterval: 100 },
    });
    this.watcher.on('all', (_event, changedPath) => {
      if (typeof changedPath === 'string') this.handleWorktreeChange(changedPath);
    });
    // One unreadable path must not take the host down with it. Windows raises EPERM
    // on realpath for locked directories, and chokidar surfaces that as an error
    // event that would otherwise go unhandled and kill the process. The periodic
    // tick re-inspects the affected path directly, so it degrades to polling
    // rather than losing the work unit.
    this.watcher.on('error', (error) => {
      const message = error instanceof Error ? error.message : String(error);
      const affectedPath = this.matchWatchPath(message);
      if (affectedPath) {
        if (this.watchFailures.has(affectedPath)) return;
        this.watchFailures.add(affectedPath);
      } else {
        if (this.degradedUnknownMessages.has(message)) return;
        this.degradedUnknownMessages.add(message);
        this.degradedUnknown = true;
      }
      process.stderr.write(`Watch degraded to polling for one path: ${message}\n`);
      this.publishSnapshot('stale');
    });
    this.interval = setInterval(() => void this.tick(), 15_000);
    this.interval.unref();
    if (process.env.REVIEW_WORKSPACE_HOUSEKEEPING !== 'off') this.housekeeping.start();
    // First reconciliation runs in the background and publishes partial
    // snapshots as each work unit completes; the shell was already available.
    void this.refresh();
  }

  private async tick(): Promise<void> {
    await this.drainRefresh();
    if (this.watchFailures.size > 0) await this.refresh({ worktreePaths: [...this.watchFailures] });
    if (this.degradedUnknown) {
      this.degradedUnknown = false;
      await this.refresh();
    }
    await this.refresh({ agentOnly: true });
    await this.proof.drainAttacks();
  }

  /** Recover the degraded worktree path from a watcher error message, if any. */
  private matchWatchPath(message: string): string | undefined {
    for (const unit of this.store.listWorkUnits()) {
      if (message.includes(unit.worktreePath) || message.includes(unit.worktreePath.replaceAll('\\', '/'))) return unit.worktreePath;
    }
    return undefined;
  }

  async stop(): Promise<void> {
    // Running agent turns are interrupted, never orphaned; their threads record it.
    this.stopping = true;
    this.housekeeping.stop();
    await this.threads.stopAll();
    for (const timer of this.boardTimers.values()) clearTimeout(timer);
    if (this.interval) clearInterval(this.interval);
    if (this.refreshDebounce) clearTimeout(this.refreshDebounce);
    // A reconciliation may be in flight (start kicks one off immediately). Close
    // the store only after it settles, or publishSnapshot would touch a closed
    // database and take the daemon down during shutdown.
    while (this.refreshing) await this.refreshing;
    await this.watcher?.close();
    // A watcher event may have scheduled a refresh while agents were stopping.
    if (this.refreshDebounce) clearTimeout(this.refreshDebounce);
    this.store.close();
  }

  /** Public for tests and watcher wiring: a file changed and must be reinspected. */
  handleWorktreeChange(changedPath: string): void {
    if (!changedPath || this.stopping) return;
    const worktreePath = this.matchWorktreePath(changedPath);
    if (!worktreePath) return;
    this.pendingPaths.add(worktreePath);
    if (this.refreshDebounce) return;
    this.refreshDebounce = setTimeout(() => {
      this.refreshDebounce = undefined;
      if (this.stopping) return;
      this.publishSnapshot('stale');
      // Drain the coalesced pending paths; do not escalate to a full refresh.
      void this.drainRefresh();
    }, 300);
    this.refreshDebounce.unref();
  }

  /** Map a changed file path back to the registered worktree that contains it. */
  private matchWorktreePath(changedPath: string): string | undefined {
    const normalized = path.resolve(changedPath);
    for (const unit of this.store.listWorkUnits()) {
      if (isWithinPath(normalized, unit.worktreePath)) return unit.worktreePath;
    }
    return undefined;
  }

  async register(input: WorkUnitRegistration): Promise<WorkUnit> {
    if (!input.task?.trim()) throw new Error('Task is required.');
    if (!input.worktreePath?.trim()) throw new Error('Worktree path is required.');
    const identity = await this.git.resolveIdentity(input.worktreePath, input.baseRef);
    const now = new Date().toISOString();
    const workUnit: WorkUnit = {
      id: randomUUID(),
      kind: 'unmanaged',
      task: input.task.trim(),
      ...(input.agentLabel ? { agentLabel: input.agentLabel } : {}),
      ...(input.agentDisplayName?.trim() ? { agentDisplayName: input.agentDisplayName.trim() } : {}),
      repositoryId: identity.repositoryId,
      repositoryRoot: identity.repositoryRoot,
      worktreePath: identity.worktreePath,
      branch: identity.branch,
      baseRef: identity.baseRef,
      lifecycle: 'observing',
      visibility: 'active',
      scope: {
        allowedGlobs: (input.allowedGlobs ?? []).filter(Boolean),
        inferredPathTokens: inferPathTokens(input.task),
        confirmed: Boolean(input.allowedGlobs?.length),
      },
      createdAt: now,
      updatedAt: now,
    };
    this.store.saveWorkUnit(workUnit);
    this.watcher?.add(workUnit.worktreePath);
    await this.refresh({ worktreePaths: [workUnit.worktreePath] });
    return workUnit;
  }

  async unregister(id: string): Promise<boolean> {
    await this.threads.stopForUnit(id);
    const unit = this.store.getWorkUnit(id);
    if (unit) await this.checkpoints.forget(unit);
    const removed = this.store.unregisterWorkUnit(id);
    if (removed && unit) {
      await this.watcher?.unwatch(unit.worktreePath);
      this.views.delete(id);
      this.inspections.delete(id);
      this.watchFailures.delete(unit.worktreePath);
      this.git.forgetCachedDiff(id);
      this.publishSnapshot(this.currentStaleness());
    }
    return removed;
  }

  async archive(id: string): Promise<WorkUnit | undefined> {
    const unit = this.store.getWorkUnit(id);
    if (!unit) return undefined;
    // An archived unit is no longer observed, so an agent must not keep writing in it.
    await this.threads.stopForUnit(id);
    this.store.setVisibility(id, 'archived');
    await this.watcher?.unwatch(unit.worktreePath);
    this.views.delete(id);
    this.inspections.delete(id);
    this.publishSnapshot(this.currentStaleness());
    return this.store.getWorkUnit(id, { includeArchived: true });
  }

  async unarchive(id: string): Promise<WorkUnit | undefined> {
    const unit = this.store.getWorkUnit(id, { includeArchived: true });
    if (!unit) return undefined;
    this.store.setVisibility(id, 'active');
    this.watcher?.add(unit.worktreePath);
    await this.refresh({ worktreePaths: [unit.worktreePath] });
    return this.store.getWorkUnit(id);
  }

  async archiveMany(ids: readonly string[]): Promise<string[]> {
    for (const id of ids) await this.threads.stopForUnit(id);
    const affected = this.store.setVisibilityMany(ids, 'archived');
    for (const id of affected) {
      const unit = this.store.getWorkUnit(id, { includeArchived: true });
      if (unit) await this.watcher?.unwatch(unit.worktreePath);
      this.views.delete(id);
      this.inspections.delete(id);
    }
    this.publishSnapshot(this.currentStaleness());
    return affected;
  }

  async addGate(workUnitId: string, input: GateDefinitionInput): Promise<GateDefinition> {
    const unit = this.requireUnit(workUnitId);
    if (!input.name?.trim() || !input.program?.trim()) throw new Error('Gate name and executable are required.');
    const normalized = {
      name: input.name.trim(),
      program: input.program.trim(),
      args: input.args ?? [],
      ...(input.cwd?.trim() ? { cwd: input.cwd.trim() } : {}),
      envAllowlist: input.envAllowlist ?? [],
      timeoutMs: Math.min(Math.max(input.timeoutMs ?? 600_000, 1_000), 3_600_000),
      required: input.required ?? true,
    };
    const gate: GateDefinition = {
      id: randomUUID(),
      repositoryId: unit.repositoryId,
      ...normalized,
      definitionHash: sha256(stableJson(normalized)),
      approvedAt: new Date().toISOString(),
    };
    this.store.saveGateDefinition(gate);
    await this.refresh({ worktreePaths: [unit.worktreePath] });
    return gate;
  }

  async runGate(workUnitId: string, gateId: string, force = true): Promise<GateRun> {
    const unit = this.requireUnit(workUnitId);
    const gate = this.store.getGateDefinition(gateId);
    if (!gate || gate.repositoryId !== unit.repositoryId) throw new Error('Trusted gate not found for this repository.');
    const inspected = await this.git.inspect(unit, this.store.reviewedFiles(unit.id));
    const existing = latestRunsByGate(this.store.listGateRuns(unit.id)).get(gate.id);
    if (!force && existing && existing.definitionHash === gate.definitionHash && existing.worktreeFingerprint === inspected.change.fingerprint) return existing;
    const run = await this.gates.run(unit, gate, inspected.change.fingerprint);
    this.store.saveGateRun(run);
    await this.refresh({ worktreePaths: [unit.worktreePath] });
    return run;
  }

  async removeGate(workUnitId: string, gateId: string): Promise<boolean> {
    const unit = this.requireUnit(workUnitId);
    const gate = this.store.getGateDefinition(gateId);
    if (!gate || gate.repositoryId !== unit.repositoryId) return false;
    const removed = this.store.removeGateDefinition(gateId);
    if (removed) await this.refresh({ worktreePaths: [unit.worktreePath] });
    return removed;
  }

  async setReviewed(workUnitId: string, input: ReviewedFilesInput): Promise<void> {
    const unit = this.requireUnit(workUnitId);
    const hashes = this.inspections.get(unit.id)?.fileHashes;
    const files = input.files.map((filePath) => ({ path: filePath, contentHash: hashes?.get(filePath) ?? '' }));
    this.store.setFilesReviewed(workUnitId, files, input.reviewed);
    await this.refresh({ worktreePaths: [unit.worktreePath] });
  }

  async diff(workUnitId: string): Promise<string> {
    const unit = this.requireUnit(workUnitId);
    if (!this.views.has(unit.id)) await this.git.inspect(unit, this.store.reviewedFiles(unit.id));
    return this.git.getCachedDiff(workUnitId) ?? '';
  }

  /**
   * Per-file diff for a single changed file. The requested path must be a
   * member of the work unit's change set; it is never used to touch the
   * filesystem, so traversal is impossible even for malformed input.
   */
  async fileDiff(workUnitId: string, filePath: string): Promise<string | null> {
    const unit = this.requireUnit(workUnitId);
    const normalized = normalizeReviewPath(filePath);
    if (normalized === null) return null;
    const files = this.views.get(unit.id)?.change?.files;
    if (files) {
      if (!files.some((file) => file.path === normalized)) return null;
    } else {
      const inspected = await this.git.inspect(unit, this.store.reviewedFiles(unit.id));
      if (!inspected.change.files.some((file) => file.path === normalized)) return null;
    }
    return this.git.diffForFile(workUnitId, normalized) ?? null;
  }

  /**
   * Reconcile the workspace. With `worktreePaths` only those worktrees are
   * reinspected; without them every active work unit is inspected. `agentOnly`
   * re-derives agent activity from cached Git evidence without running Git.
   * No-op reconciliations never advance the snapshot sequence.
   */
  async refresh(options?: { worktreePaths?: readonly string[]; agentOnly?: boolean }): Promise<void> {
    if (options?.worktreePaths?.length) {
      for (const changedPath of options.worktreePaths) this.pendingPaths.add(changedPath);
    } else if (options?.agentOnly) {
      this.agentOnlyRequested = true;
    } else {
      this.fullRefreshRequested = true;
    }
    return this.drainRefresh();
  }

  /** Agent observation is advisory; a failure here must not break the repo channel. */
  private async collectAgentSessions(): Promise<AgentSession[]> {
    // A running managed turn is known directly, without reading its transcript,
    // and replaces any transcript-derived record of the same provider session.
    const managed = this.threads.runningSessions();
    const managedIds = new Set(managed.map((session) => session.sessionId));
    let observed: AgentSession[] = [];
    try {
      observed = await this.agents.collect();
    } catch {
      observed = [];
    }
    return [...managed, ...observed.filter((session) => !managedIds.has(session.sessionId))];
  }

  private async drainRefresh(): Promise<void> {
    // Wait for any in-flight loop rather than dropping the request; the loop
    // re-checks the queues each iteration, so work enqueued while it runs is
    // still picked up.
    while (this.refreshing) await this.refreshing;
    if (this.pendingPaths.size === 0 && !this.fullRefreshRequested && !this.agentOnlyRequested) return;
    this.refreshing = (async () => {
      while (this.pendingPaths.size > 0 || this.fullRefreshRequested || this.agentOnlyRequested) {
        if (this.fullRefreshRequested) {
          this.fullRefreshRequested = false;
          await this.performRefresh();
        } else if (this.agentOnlyRequested) {
          this.agentOnlyRequested = false;
          await this.refreshAgentActivity();
        } else {
          const changedPaths = [...this.pendingPaths];
          this.pendingPaths.clear();
          await this.performRefresh(changedPaths);
        }
      }
    })().finally(() => {
      this.refreshing = undefined;
    });
    await this.refreshing;
  }

  private currentStaleness(): WorkspaceSnapshotStatus {
    return this.pendingPaths.size > 0 || this.watchFailures.size > 0 || this.degradedUnknown || this.inspectionFailures.size > 0 ? 'stale' : 'fresh';
  }

  private staleReasonText(): string {
    if (this.pendingPaths.size > 0) return 'Changes are awaiting reinspection.';
    if (this.watchFailures.size > 0) return `Watch degraded for ${this.watchFailures.size} path${this.watchFailures.size === 1 ? '' : 's'}; Git polling covers them.`;
    if (this.inspectionFailures.size > 0) return `Inspection failed for ${this.inspectionFailures.size} path${this.inspectionFailures.size === 1 ? '' : 's'}.`;
    if (this.degradedUnknown) return 'Watch degraded for an unidentified path; Git polling covers it.';
    return 'Evidence currency cannot be confirmed.';
  }

  /**
   * Build and publish a full snapshot from the cached views. Unchanged evidence
   * with an unchanged status does not advance the sequence. Views for units that
   * are no longer active are pruned so the map cannot grow without bound.
   */
  private publishSnapshot(status: WorkspaceSnapshotStatus, staleReason?: string): void {
    const activeUnits = this.store.listWorkUnits();
    const activeIds = new Set(activeUnits.map((unit) => unit.id));
    for (const id of [...this.views.keys()]) if (!activeIds.has(id)) this.views.delete(id);
    const workUnits = activeUnits
      .map((unit) => this.views.get(unit.id))
      .filter((view): view is WorkUnitView => Boolean(view))
      .sort((a, b) => a.queueTier - b.queueTier || b.risk.sortScore - a.risk.sortScore || Date.parse(a.workUnit.createdAt) - Date.parse(b.workUnit.createdAt));
    const reason = status === 'stale' ? (staleReason ?? this.staleReasonText()) : undefined;
    if (stableJson(workUnits) === stableJson(this.snapshot.workUnits) && this.snapshot.status === status && this.snapshot.staleReason === reason) return;
    const inspectedAt = new Date().toISOString();
    this.snapshot = {
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      seq: this.snapshot.seq + 1,
      generatedAt: inspectedAt,
      workUnits,
      status,
      inspectedAt,
      ...(reason ? { staleReason: reason } : {}),
    };
    const event: WorkspaceEvent = { type: 'workspace.snapshot', seq: this.snapshot.seq, snapshot: this.snapshot };
    for (const subscriber of this.subscribers) subscriber(event);
  }

  private async performRefresh(changedPaths?: readonly string[]): Promise<void> {
    const units = this.store.listWorkUnits();
    const targets = changedPaths === undefined ? units : units.filter((unit) => changedPaths.includes(unit.worktreePath));
    const sessions = await this.collectAgentSessions();
    const byWorktree = this.agents.index(sessions, units.map((unit) => unit.worktreePath));
    const multiUnit = targets.length > 1;
    await mapBounded(targets, INSPECTION_CONCURRENCY, async (unit) => {
      const activity = summarize(byWorktree.get(unit.worktreePath) ?? []);
      try {
        const inspection = await this.git.inspect(unit, this.store.reviewedFiles(unit.id));
        // A reviewed marker is only valid while the patch it reviewed is unchanged.
        this.store.reconcileReviewedHashes(unit.id, inspection.fileHashes ?? new Map(), inspection.change.files.map((file) => file.path));
        this.inspections.set(unit.id, inspection);
        this.inspectionFailures.delete(unit.worktreePath);
        this.watchFailures.delete(unit.worktreePath);
        this.views.set(unit.id, await this.buildView(unit, inspection, activity));
      } catch (error) {
        this.inspections.delete(unit.id);
        this.inspectionFailures.add(unit.worktreePath);
        this.views.set(unit.id, await this.buildUnavailableView(unit, activity, error));
      }
      if (multiUnit) await this.publishSnapshot('inspecting');
    });
    await this.publishSnapshot(this.currentStaleness());
  }

  /** Cheap pass: re-derive agent activity from cached Git evidence. */
  private async refreshAgentActivity(): Promise<void> {
    const units = this.store.listWorkUnits();
    if (units.length === 0) return;
    const sessions = await this.collectAgentSessions();
    const byWorktree = this.agents.index(sessions, units.map((unit) => unit.worktreePath));
    for (const unit of units) {
      const inspection = this.inspections.get(unit.id);
      const existing = this.views.get(unit.id);
      if (!inspection || !existing) continue;
      const activity = summarize(byWorktree.get(unit.worktreePath) ?? []);
      if (stableJson(activity) === stableJson(existing.agentActivity)) continue;
      this.views.set(unit.id, await this.buildView(unit, inspection, activity));
    }
    await this.publishSnapshot(this.currentStaleness());
  }

  private async buildView(unit: WorkUnit, inspected: RepositoryInspection, agentActivity: AgentActivity): Promise<WorkUnitView> {
    // The store is the source of truth for reviewed markers; inspection flags
    // may predate a reconcile that reset a changed patch's review.
    const reviewed = this.store.reviewedFiles(unit.id);
    const change = { ...inspected.change, files: inspected.change.files.map((file) => ({ ...file, reviewed: reviewed.has(file.path) })) };
    const gateDefinitions = this.store.listGateDefinitions(unit.repositoryId);
    const gateProposals = await this.readGateProposals(unit);
    const latestRuns = latestRunsByGate(this.store.listGateRuns(unit.id));
    const visibleRuns = gateDefinitions.flatMap((gate) => {
      const run = latestRuns.get(gate.id);
      if (!run) return [];
      if (run.definitionHash !== gate.definitionHash || run.worktreeFingerprint !== change.fingerprint) return [{ ...run, status: 'stale' as const }];
      return [run];
    });
    const risk = assessRisk({
      change,
      scope: unit.scope,
      baseMissing: !change.baseCommit,
      mergeConflict: inspected.mergeConflict,
      gates: gateDefinitions,
      latestRuns,
    });
    const readiness = mergeReadiness(change, inspected.mergeConflict, gateDefinitions, latestRuns);
    const nextUnit: WorkUnit = {
      ...unit,
      repositoryId: inspected.repositoryId,
      repositoryRoot: inspected.repositoryRoot,
      branch: inspected.branch,
      lifecycle: 'observing',
      updatedAt: change.lastChangedAt,
    };
    this.store.saveWorkUnit(nextUnit);
    const partial = { workUnit: nextUnit, change, agentActivity, risk, mergeReadiness: readiness, gateDefinitions, gateProposals, gateRuns: visibleRuns };
    return { ...partial, attention: attentionFor(partial, inspected.mergeConflict), queueTier: queueTier(partial, inspected.mergeConflict) };
  }

  private async buildUnavailableView(unit: WorkUnit, agentActivity: AgentActivity, error: unknown): Promise<WorkUnitView> {
    const detail = error instanceof Error ? error.message : String(error);
    const unavailable: WorkUnit = { ...unit, lifecycle: 'unavailable' };
    const partial = {
      workUnit: unavailable,
      change: null,
      agentActivity,
      risk: { level: 'high' as const, sortScore: 100, reasons: [{ code: 'worktree.unavailable', label: 'Worktree unavailable', detail, weight: 100 }] },
      mergeReadiness: { status: 'unknown' as const, reasons: [detail] },
      gateDefinitions: this.store.listGateDefinitions(unit.repositoryId),
      gateProposals: [],
      gateRuns: this.store.listGateRuns(unit.id),
    };
    return { ...partial, attention: attentionFor(partial, null), queueTier: 0 };
  }

  private requireUnit(id: string): WorkUnit {
    const unit = this.store.getWorkUnit(id);
    if (!unit) throw new Error('Work unit not found.');
    return unit;
  }

  private async readGateProposals(unit: WorkUnit): Promise<GateProposal[]> {
    const sourcePath = '.review-workspace-gates.json';
    try {
      const parsed = JSON.parse(await readFile(path.join(unit.worktreePath, sourcePath), 'utf8')) as unknown;
      const candidates = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { gates?: unknown }).gates)
          ? (parsed as { gates: unknown[] }).gates
          : [];
      return candidates.flatMap((candidate): GateProposal[] => {
        if (!candidate || typeof candidate !== 'object') return [];
        const value = candidate as Record<string, unknown>;
        if (typeof value.name !== 'string' || typeof value.program !== 'string') return [];
        const normalized: GateDefinitionInput = {
          name: value.name.trim(),
          program: value.program.trim(),
          args: Array.isArray(value.args) ? value.args.filter((item): item is string => typeof item === 'string') : [],
          ...(typeof value.cwd === 'string' && value.cwd.trim() ? { cwd: value.cwd.trim() } : {}),
          envAllowlist: Array.isArray(value.envAllowlist) ? value.envAllowlist.filter((item): item is string => typeof item === 'string') : [],
          timeoutMs: typeof value.timeoutMs === 'number' ? value.timeoutMs : 600_000,
          required: typeof value.required === 'boolean' ? value.required : true,
        };
        if (!normalized.name || !normalized.program) return [];
        return [{ ...normalized, sourcePath, proposalHash: sha256(stableJson(normalized)) }];
      });
    } catch {
      return [];
    }
  }
}
