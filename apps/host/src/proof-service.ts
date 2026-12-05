import { randomUUID } from 'node:crypto';
import type {
  Actor,
  AdversaryFinding,
  AdversaryRound,
  AttentionQueue,
  BehaviourReport,
  Brief,
  ContractInput,
  FindingSeverity,
  Lens,
  MutationReport,
  Proof,
  ProviderKind,
  QueueEntry,
  Task,
  Thread,
  ThreadDetail,
  TrackRecord,
  TurnOutcome,
  WorkUnit,
  WorkUnitView,
} from '@review-workspace/schema';
import { HOST_ACTOR, claimsOverlap, type BoardService } from './board.js';
import type { CheckpointService } from './checkpoints.js';
import { approveContract, contractHash, judgeContract, normalizeContract, type CheckResult } from './contracts.js';
import type { PolicyService } from './policy.js';
import { assessReversibility } from './reversibility.js';
import type { WorkspaceStore } from './store.js';
import { ThreadConflictError, ThreadNotFoundError, actorForThread, type ThreadService } from './thread-service.js';
import { auditStatement, buildQueue, chooseProvider, classifyArea, disposition, trackRecords, type Outcome } from './trust.js';
import { runBehaviour, runCheck, runMutation, type ScratchSpace } from './verification.js';

const AUDIT_RATE = Number(process.env.REVIEW_WORKSPACE_AUDIT_RATE) || 0.2;
const SEVERITIES: readonly FindingSeverity[] = ['high', 'medium', 'low'];
export const DEFAULT_MAX_AUTO_ROUNDS = 3;

/** Why an automatic attack did or did not start; said on the board and returned for tests. */
export type AutoAttackResult = 'started' | 'off' | 'no-worktree' | 'running' | 'limit' | 'already-attacked' | 'queued' | 'no-change' | 'failed';

export interface ProofDependencies {
  store: WorkspaceStore;
  threads: ThreadService;
  board: BoardService;
  checkpoints: CheckpointService;
  policies: PolicyService;
  scratch: ScratchSpace;
  providers: () => ProviderKind[];
  views: () => WorkUnitView[];
  /** The whole-change lens for a unit, with house rules applied. */
  lens: (workUnitId: string) => Promise<Lens>;
  /** Re-inspect a worktree so evidence reflects its latest state. */
  refresh: (unit: WorkUnit) => Promise<void>;
  onChanged: (projectId?: string) => void;
}

/**
 * Proof: whether a change can be trusted without a person reading it. A
 * contract the person approved, judged clause by clause on the exact diff;
 * adversaries from another provider trying to break it; deliberate bugs the
 * tests must notice; recorded behaviour compared before and after; and how
 * hard the change is to take back. Its outcomes feed each provider's track
 * record, which routes future work, and the attention queue, which decides
 * what a person looks at next.
 */
export class ProofService {
  /** Tasks waiting for an automatic attack: their builder is mid-turn, or the agent limit is reached. */
  private readonly pendingAttacks = new Set<string>();
  /** Changes whose auto-attack limit was already announced, so the board says it once. */
  private readonly limitAnnounced = new Set<string>();

  constructor(private readonly deps: ProofDependencies) {}

  private get store() { return this.deps.store; }

  private unit(workUnitId: string): WorkUnit {
    const unit = this.store.getWorkUnit(workUnitId);
    if (!unit) throw new ThreadNotFoundError('Work unit not found.');
    return unit;
  }

  taskForUnit(workUnitId: string): Task | undefined {
    return this.store.listTasks().find((task) => task.workUnitId === workUnitId);
  }

  private builder(workUnitId: string): Thread | undefined {
    const task = this.taskForUnit(workUnitId);
    const assignee = task?.assigneeThreadId ? this.store.getThread(task.assigneeThreadId) : undefined;
    return assignee ?? this.store.listThreads(workUnitId).find((thread) => thread.role === 'worker');
  }

  private fingerprint(workUnitId: string): string {
    return this.deps.views().find((view) => view.workUnit.id === workUnitId)?.change?.fingerprint ?? '';
  }

  // --- contracts ----------------------------------------------------------

  /**
   * Propose or edit a task's contract. Any edit returns it to draft: an agent
   * may propose, but only a person's approval pins it, and an agent may not
   * touch an approved contract at all.
   */
  setContract(taskId: string, input: ContractInput, actor: Actor): Task {
    const task = this.store.getTask(taskId);
    if (!task) throw new ThreadNotFoundError('Task not found.');
    if (actor.kind === 'agent' && task.contract?.status === 'approved') {
      throw new ThreadConflictError('This contract was approved by a person. Agents cannot change it; post a handoff explaining what should change.');
    }
    const contract = normalizeContract(input, actor);
    const next = { ...task, contract, updatedAt: new Date().toISOString() };
    this.store.saveTask(next);
    this.deps.board.post(task.projectId, { kind: 'decision', taskId, text: `${task.contract ? 'Revised' : 'Proposed'} the contract for “${task.title}”: ${contract.intent}${actor.kind === 'agent' ? ' (awaiting approval)' : ''}` }, actor);
    return next;
  }

  approveContract(taskId: string, actor: Actor): Task {
    if (actor.kind !== 'human') throw new ThreadConflictError('Only a person can approve a contract.');
    const task = this.store.getTask(taskId);
    if (!task?.contract) throw new ThreadNotFoundError('That task has no contract to approve.');
    const next = { ...task, contract: approveContract(task.contract, actor.name), updatedAt: new Date().toISOString() };
    this.store.saveTask(next);
    this.deps.board.post(task.projectId, { kind: 'decision', taskId, text: `Approved the contract for “${task.title}”.` }, actor);
    return next;
  }

  // --- evidence -----------------------------------------------------------

  async proof(workUnitId: string, lensOverride?: Lens): Promise<Proof> {
    const unit = this.unit(workUnitId);
    const lens = lensOverride ?? await this.deps.lens(unit.id);
    const fingerprint = this.fingerprint(unit.id) || lens.fingerprint;
    const task = this.taskForUnit(unit.id);
    const rounds = this.store.listRounds(unit.id);
    const findings = this.store.listFindings(unit.id);
    const openBreaks = findings.filter((finding) => finding.status === 'open' && finding.broke).map((finding) => ({ title: finding.title, ...(finding.invariant ? { invariant: finding.invariant } : {}) }));
    const resistedHere = rounds.filter((round) => round.fingerprint === fingerprint && round.outcome === 'resisted');
    const checks = this.store.getReport<{ contractHash: string; results: CheckResult[] }>(unit.id, 'checks');
    const mutation = this.store.getReport<MutationReport>(unit.id, 'mutation')?.value;
    const behaviour = this.store.getReport<BehaviourReport>(unit.id, 'behaviour')?.value;
    const contract = judgeContract(task?.contract, {
      fingerprint,
      lens,
      claims: task?.claims ?? unit.scope.allowedGlobs,
      ...(checks ? { checks: { fingerprint: checks.fingerprint, contractHash: checks.value.contractHash, results: checks.value.results } } : {}),
      adversary: { resisted: resistedHere.length > 0, openBreaks, roundsOnThisDiff: rounds.filter((round) => round.fingerprint === fingerprint).length, crossProvider: rounds.some((round) => round.fingerprint === fingerprint && round.outcome !== 'running' && round.builtBy !== undefined && round.builtBy !== round.provider) },
      ...(mutation ? { mutation: { fingerprint: mutation.fingerprint, total: mutation.total, killed: mutation.killed, ...(mutation.skipped ? { skipped: mutation.skipped } : {}), survivors: mutation.mutants.filter((mutant) => mutant.status === 'survived').map((mutant) => `${mutant.path}:${mutant.line} ${mutant.operator}`) } } : {}),
      ...(behaviour ? { behaviour: { fingerprint: behaviour.fingerprint, total: behaviour.total, changed: behaviour.changed, ...(behaviour.error ? { error: behaviour.error } : {}) } } : {}),
    });
    const policyHits = lens.files.flatMap((file) => file.hunks.flatMap((hunk) => hunk.flags.filter((flag) => flag.code === 'policy').map((flag) => ({ policyId: flag.policyId ?? '', text: flag.title.replace(/^House rule: /, ''), path: file.path, ...(flag.lines?.[0] !== undefined && hunk.lines[flag.lines[0]]?.newLine ? { line: hunk.lines[flag.lines[0]]!.newLine! } : {}) }))));
    return {
      workUnitId: unit.id,
      ...(task ? { taskId: task.id } : {}),
      ...(task?.contract ? { terms: task.contract } : {}),
      contract,
      rounds,
      findings,
      ...(mutation?.fingerprint === fingerprint ? { mutation } : {}),
      ...(behaviour?.fingerprint === fingerprint ? { behaviour } : {}),
      reversibility: assessReversibility(lens),
      policyHits,
    };
  }

  private approvedContract(workUnitId: string) {
    const task = this.taskForUnit(workUnitId);
    if (!task?.contract) throw new Error('This change has no contract. Add one to its task first.');
    if (task.contract.status !== 'approved') throw new Error('Approve the contract before its commands run; agent-proposed commands never run unapproved.');
    return { task, contract: task.contract };
  }

  /** Run the approved contract's checks in the worktree, bound to its current fingerprint. */
  async runChecks(workUnitId: string): Promise<Proof> {
    const unit = this.unit(workUnitId);
    const { task, contract } = this.approvedContract(unit.id);
    await this.deps.refresh(unit);
    const fingerprint = this.fingerprint(unit.id);
    const results: CheckResult[] = [];
    for (const check of contract.checks) results.push(await runCheck(unit.worktreePath, check));
    this.store.saveReport(unit.id, 'checks', fingerprint, { contractHash: contractHash(contract), results });
    this.deps.onChanged(task.projectId);
    return this.proof(unit.id);
  }

  async runMutation(workUnitId: string): Promise<Proof> {
    const unit = this.unit(workUnitId);
    const { task, contract } = this.approvedContract(unit.id);
    const check = contract.checks[0];
    if (!check) throw new Error('Mutation testing needs a check command in the contract.');
    await this.deps.refresh(unit);
    const fingerprint = this.fingerprint(unit.id);
    const lens = await this.deps.lens(unit.id);
    const commit = await this.deps.checkpoints.snapshot(unit.worktreePath, 'Review Workspace mutation snapshot');
    const dir = await this.deps.scratch.checkout(unit, 'mutation', commit);
    const report = await runMutation(dir, unit.id, fingerprint, lens, check);
    this.store.saveReport(unit.id, 'mutation', fingerprint, report);
    const builder = this.builder(unit.id);
    if (builder && report.total) this.recordOutcome(builder.provider, lens, unit.id, { kind: 'mutation', rate: report.killed / report.total });
    this.deps.onChanged(task.projectId);
    return this.proof(unit.id);
  }

  async runBehaviour(workUnitId: string): Promise<Proof> {
    const unit = this.unit(workUnitId);
    const { task, contract } = this.approvedContract(unit.id);
    if (!contract.probe) throw new Error('The contract has no probe command.');
    await this.deps.refresh(unit);
    const fingerprint = this.fingerprint(unit.id);
    const [base, commit] = await Promise.all([this.deps.checkpoints.baseCommit(unit), this.deps.checkpoints.snapshot(unit.worktreePath, 'Review Workspace probe snapshot')]);
    const [baseDir, changeDir] = await Promise.all([this.deps.scratch.checkout(unit, 'probe-base', base), this.deps.scratch.checkout(unit, 'probe-change', commit)]);
    const report = await runBehaviour(baseDir, changeDir, unit.id, fingerprint, contract.probe);
    this.store.saveReport(unit.id, 'behaviour', fingerprint, report);
    this.deps.onChanged(task.projectId);
    return this.proof(unit.id);
  }

  // --- adversaries --------------------------------------------------------

  /** Start an adversary — by default from a different provider than the builder — on a scratch copy of the exact change. */
  async attack(workUnitId: string, requested: ProviderKind | undefined, actor: Actor, instructions?: string, trigger: 'auto' | 'manual' = 'manual'): Promise<{ round: AdversaryRound; thread: ThreadDetail }> {
    const unit = this.unit(workUnitId);
    if (this.store.listRounds(unit.id).some((round) => round.outcome === 'running')) throw new ThreadConflictError('An adversary is already attacking this change.');
    await this.deps.refresh(unit);
    const fingerprint = this.fingerprint(unit.id);
    const builder = this.builder(unit.id);
    const available = this.deps.providers();
    const provider = requested ?? available.find((kind) => kind !== builder?.provider) ?? available[0];
    if (!provider) throw new Error('No provider is available to attack this change.');
    const task = this.taskForUnit(unit.id);
    const commit = await this.deps.checkpoints.snapshot(unit.worktreePath, 'Review Workspace adversary snapshot');
    const base = await this.deps.checkpoints.baseCommit(unit);
    const n = this.store.listRounds(unit.id).length + 1;
    const dir = await this.deps.scratch.checkout(unit, `adversary-${n}`, commit);
    const lens = await this.deps.lens(unit.id);
    const detail = await this.deps.threads.startThread({
      provider,
      prompt: instructions?.trim() || 'Break this change. Report every problem with report_finding, then give your verdict.',
      runtimeMode: 'auto-accept-edits',
      role: 'adversary',
      title: `Adversary — ${task?.title ?? unit.task}`,
      cwd: dir,
      ...(task ? { projectId: task.projectId, taskId: task.id } : {}),
      createdBy: actor,
      preamble: this.adversaryPreamble(unit, task, lens, base),
    });
    const round: AdversaryRound = {
      id: randomUUID(), workUnitId: unit.id, threadId: detail.thread.id, provider,
      ...(builder ? { builtBy: builder.provider } : {}),
      fingerprint, outcome: 'running', findings: 0, trigger, startedAt: new Date().toISOString(),
    };
    this.store.saveRound(round);
    if (task) this.deps.board.post(task.projectId, { kind: 'agent', taskId: task.id, text: `${trigger === 'auto' ? 'The task moved to review, so I s' : 'S'}tarted a ${provider} adversary against ${builder ? `${builder.provider}’s` : 'this'} change${builder && builder.provider === provider ? ' (same provider: no other was available)' : ''}.` }, actor);
    return { round, thread: detail };
  }

  // --- auto-attack ----------------------------------------------------------

  /** A task changed status: moving to review starts (or queues) an adversary. */
  onTaskStatus(task: Task, previous: Task['status']): void {
    if (task.status !== 'review' || previous === 'review') return;
    void this.autoAttack(task.id).catch(() => { /* reported on the board */ });
  }

  /**
   * Attack a task's change automatically, once per diff, within the project's
   * limit of automatic rounds. Waits while the builder is still mid-turn (its
   * work is not finished) or while the agent limit is reached.
   */
  async autoAttack(taskId: string): Promise<AutoAttackResult> {
    const task = this.store.getTask(taskId);
    if (!task?.workUnitId || task.status !== 'review') return 'no-worktree';
    const settings = this.store.getProject(task.projectId)?.settings;
    if (settings?.autoAttack === false) return 'off';
    const unit = this.store.getWorkUnit(task.workUnitId);
    if (!unit) return 'no-worktree';
    const rounds = this.store.listRounds(unit.id);
    if (rounds.some((round) => round.outcome === 'running')) return 'running';
    if (task.assigneeThreadId && this.deps.threads.isRunning(task.assigneeThreadId)) {
      this.pendingAttacks.add(task.id);
      return 'queued';
    }
    const limit = settings?.maxAutoRounds ?? DEFAULT_MAX_AUTO_ROUNDS;
    if (rounds.filter((round) => round.trigger === 'auto').length >= limit) {
      if (!this.limitAnnounced.has(unit.id)) {
        this.limitAnnounced.add(unit.id);
        this.deps.board.post(task.projectId, { kind: 'blocker', taskId: task.id, text: `“${task.title}” has had ${limit} automatic adversary round${limit === 1 ? '' : 's'}. Review it, or start another attack yourself.` }, HOST_ACTOR);
      }
      return 'limit';
    }
    await this.deps.refresh(unit);
    const fingerprint = this.fingerprint(unit.id);
    if (!fingerprint) return 'no-change';
    if (rounds.some((round) => round.fingerprint === fingerprint && round.outcome !== 'failed')) return 'already-attacked';
    if (this.deps.threads.runningCount() >= this.deps.threads.maxRunning) {
      if (!this.pendingAttacks.has(task.id)) this.deps.board.post(task.projectId, { kind: 'note', taskId: task.id, text: `An adversary will attack “${task.title}” when an agent slot frees up (${this.deps.threads.maxRunning} are running).` }, HOST_ACTOR);
      this.pendingAttacks.add(task.id);
      return 'queued';
    }
    try {
      await this.attack(unit.id, undefined, HOST_ACTOR, undefined, 'auto');
      this.pendingAttacks.delete(task.id);
      return 'started';
    } catch (error) {
      this.pendingAttacks.delete(task.id);
      this.deps.board.post(task.projectId, { kind: 'blocker', taskId: task.id, text: `Could not start an automatic adversary for “${task.title}”: ${error instanceof Error ? error.message : String(error)}` }, HOST_ACTOR);
      return 'failed';
    }
  }

  /** Retry queued automatic attacks; called when a turn ends and on the host's tick. */
  async drainAttacks(): Promise<void> {
    for (const taskId of [...this.pendingAttacks]) {
      this.pendingAttacks.delete(taskId);
      await this.autoAttack(taskId).catch(() => undefined);
    }
  }

  get queuedAttacks(): readonly string[] {
    return [...this.pendingAttacks];
  }

  private adversaryPreamble(unit: WorkUnit, task: Task | undefined, lens: Lens, base: string): string {
    const files = lens.files.filter((file) => !file.reason).map((file) => `- ${file.path} (+${file.added} −${file.removed})`).join('\n');
    const contract = task?.contract;
    return `You are an adversary. Another agent made a change; your only job is to break it.
${task ? `Task: ${task.title}\n` : `Change: ${unit.task}\n`}${contract ? `It claims: ${contract.intent}\n${contract.invariants.length ? `It must never break (name the one you break in report_finding's invariant field):\n${contract.invariants.map((item) => `- ${item}`).join('\n')}\n` : ''}` : ''}Changed files:
${files || '- (none)'}
This directory is a private scratch copy of the exact change; edit freely, nothing here is kept. See the change with: git diff ${base}
Try edge cases, invalid and hostile input, concurrency, error paths, and every stated invariant. Prefer proof: write a test or a command that fails, run it, and include it.
For each problem call the workspace tool report_finding with severity (high, medium, low), title, detail, reproduction, and broke=true only when you demonstrated a real failure.
Do not fix the code. Finish with a one-paragraph verdict.${this.deps.policies.preamble(task?.projectId)}`;
  }

  reportFinding(thread: Thread, input: { severity?: string; title?: string; detail?: string; reproduction?: string; broke?: boolean; invariant?: string }): AdversaryFinding {
    if (thread.role !== 'adversary') throw new Error('Only adversaries report findings.');
    const round = this.store.listRounds().find((item) => item.threadId === thread.id && item.outcome === 'running');
    if (!round) throw new Error('This adversary round has ended.');
    const title = input.title?.trim();
    if (!title) throw new Error('A finding needs a title.');
    const finding: AdversaryFinding = {
      id: randomUUID(), roundId: round.id, workUnitId: round.workUnitId,
      severity: SEVERITIES.includes(input.severity as FindingSeverity) ? input.severity as FindingSeverity : 'medium',
      title: title.slice(0, 200), detail: (input.detail ?? '').trim().slice(0, 4_000),
      ...(input.reproduction?.trim() ? { reproduction: input.reproduction.trim().slice(0, 4_000) } : {}),
      broke: input.broke === true, status: 'open', at: new Date().toISOString(),
      ...(input.invariant?.trim() ? { invariant: input.invariant.trim().slice(0, 500) } : {}),
    };
    this.store.saveFinding(finding);
    this.store.saveRound({ ...round, findings: round.findings + 1 });
    this.deps.onChanged(thread.projectId);
    return finding;
  }

  /** Close a round when its adversary's turn ends, tell the builder what broke, and record the result. */
  onAdversaryFinished(thread: Thread, outcome: TurnOutcome): void {
    const round = this.store.listRounds().find((item) => item.threadId === thread.id && item.outcome === 'running');
    if (!round) return;
    const findings = this.store.listFindings(round.workUnitId).filter((finding) => finding.roundId === round.id);
    const breaks = findings.filter((finding) => finding.broke);
    const result: AdversaryRound['outcome'] = breaks.length ? 'broken' : outcome === 'completed' ? 'resisted' : 'failed';
    this.store.saveRound({ ...round, outcome: result, finishedAt: new Date().toISOString() });
    if (result === 'resisted') {
      // Surviving a fresh attack on a newer diff retires older breaks.
      for (const finding of this.store.listFindings(round.workUnitId)) {
        const from = this.store.listRounds(round.workUnitId).find((item) => item.id === finding.roundId);
        if (finding.status === 'open' && from && from.fingerprint !== round.fingerprint) this.store.saveFinding({ ...finding, status: 'fixed' });
      }
    }
    const builder = this.builder(round.workUnitId);
    if (round.builtBy && (result === 'broken' || result === 'resisted')) {
      const area = classifyArea(this.deps.views().find((view) => view.workUnit.id === round.workUnitId)?.change?.files.map((file) => file.path) ?? []);
      this.store.saveOutcome(randomUUID(), round.builtBy, area, round.workUnitId, { kind: 'adversary', roundId: round.id, result } satisfies Outcome);
    }
    if (builder && breaks.length) {
      this.deps.board.deliverMessage(builder.id, `[adversary ${actorForThread(thread).name}] broke your change:\n${breaks.map((finding) => `- ${finding.title}: ${finding.detail}${finding.reproduction ? `\n  Reproduce: ${finding.reproduction}` : ''}`).join('\n')}\nFix the code (not the test), then reply with what you changed.`);
    }
    if (thread.projectId) this.deps.board.post(thread.projectId, { kind: result === 'broken' ? 'blocker' : 'agent', ...(thread.taskId ? { taskId: thread.taskId } : {}), text: result === 'broken' ? `Adversary broke the change: ${breaks.map((finding) => finding.title).join('; ')}` : result === 'resisted' ? `The change resisted a ${round.provider} adversary${round.builtBy && round.builtBy !== round.provider ? ' from another provider' : ''}.` : 'The adversary round ended without a result.' }, actorForThread(thread));
    this.deps.onChanged(thread.projectId);
  }

  dismissFinding(workUnitId: string, findingId: string): AdversaryFinding {
    const finding = this.store.listFindings(workUnitId).find((item) => item.id === findingId);
    if (!finding) throw new ThreadNotFoundError('Finding not found.');
    const next = { ...finding, status: 'dismissed' as const };
    this.store.saveFinding(next);
    return next;
  }

  // --- memory -------------------------------------------------------------

  private recordOutcome(provider: ProviderKind, lens: Lens, workUnitId: string, outcome: Outcome): void {
    const area = classifyArea(lens.files.length ? lens.files.map((file) => file.path) : this.deps.views().find((view) => view.workUnit.id === workUnitId)?.change?.files.map((file) => file.path) ?? []);
    this.store.saveOutcome(randomUUID(), provider, area, workUnitId, outcome);
  }

  /** After a worker's turn: what its change looked like, for its provider's track record. */
  async recordTurn(thread: Thread, outcome: TurnOutcome): Promise<void> {
    if (thread.role !== 'worker' || !thread.workUnitId || outcome !== 'completed') return;
    const unit = this.store.getWorkUnit(thread.workUnitId);
    if (!unit) return;
    await this.deps.refresh(unit);
    const lens = await this.deps.lens(unit.id);
    if (lens.files.length === 0) return;
    const proof = await this.proof(unit.id, lens);
    const highFlags = lens.files.reduce((sum, file) => sum + file.flags.filter((flag) => flag.severity === 'high').length + file.hunks.reduce((inner, hunk) => inner + hunk.flags.filter((flag) => flag.severity === 'high').length, 0), 0);
    this.recordOutcome(thread.provider, lens, unit.id, { kind: 'turn', threadId: thread.id, highFlags, contract: proof.contract.status });
  }

  trackRecords(): TrackRecord[] {
    return trackRecords(this.store.listOutcomes<Outcome>());
  }

  /** `auto` resolves to the provider whose record in the task's area earns the most trust. */
  resolveProvider(requested: unknown, task: Task): { provider: ProviderKind; reason?: string } {
    if (requested !== 'auto' && requested !== undefined) return { provider: requested as ProviderKind };
    const paths = [...(task.contract?.blastRadius ?? []), ...task.claims];
    const area = classifyArea(paths.length ? paths.map((glob) => glob.replace(/\*+/g, 'x')) : [task.title]);
    return chooseProvider(this.trackRecords(), area, this.deps.providers());
  }

  // --- attention ----------------------------------------------------------

  async queue(): Promise<AttentionQueue> {
    const audits = this.store.listAudits();
    const audited = new Set(audits.map((audit) => `${audit.workUnitId}:${audit.fingerprint}`));
    const projects = new Map(this.store.listProjects().map((project) => [project.id, project]));
    const entries: QueueEntry[] = [];
    for (const view of this.deps.views()) {
      if (!view.change || view.change.files.length === 0) continue;
      const lens = await this.deps.lens(view.workUnit.id);
      const proof = await this.proof(view.workUnit.id, lens);
      const task = this.taskForUnit(view.workUnit.id);
      const project = task ? projects.get(task.projectId) : await this.deps.board.projectForUnit(view.workUnit);
      const flags = lens.files.flatMap((file) => [...file.flags, ...file.hunks.flatMap((hunk) => hunk.flags)]);
      entries.push(disposition({
        workUnitId: view.workUnit.id,
        fingerprint: view.change.fingerprint,
        ...(project ? { projectId: project.id, projectName: project.name } : {}),
        title: task?.title ?? view.workUnit.task,
        branch: view.workUnit.branch,
        reversibility: proof.reversibility.level,
        highFlags: flags.filter((flag) => flag.severity === 'high').map((flag) => flag.title),
        mediumFlags: flags.filter((flag) => flag.severity === 'medium' && flag.code !== 'unexplained' && flag.code !== 'policy').map((flag) => flag.title),
        unexplainedLines: lens.summary.provenance.unexplained,
        contract: proof.contract.status,
        contractViolations: proof.contract.clauses.filter((clause) => clause.status === 'violated').map((clause) => clause.label),
        openBreaks: proof.findings.filter((finding) => finding.status === 'open' && finding.broke).map((finding) => finding.title),
        survivors: proof.mutation ? proof.mutation.total - proof.mutation.killed : 0,
        policyHits: proof.policyHits.length,
        gitAttention: view.attention.filter((item) => item.kind === 'merge-conflict' || item.kind === 'gate-failed' || item.kind === 'unavailable').map((item) => item.title),
        audited: audited.has(`${view.workUnit.id}:${view.change.fingerprint}`),
      }, AUDIT_RATE));
    }
    return buildQueue(entries, audits, AUDIT_RATE);
  }

  audit(workUnitId: string, result: unknown, by: string): AttentionQueue['audit'] {
    if (result !== 'clean' && result !== 'defect') throw new Error('An audit result is clean or defect.');
    const fingerprint = this.fingerprint(workUnitId);
    if (!fingerprint) throw new ThreadNotFoundError('Work unit not found or not inspected yet.');
    this.store.saveAudit(workUnitId, fingerprint, result, by);
    const audits = this.store.listAudits();
    const defects = audits.filter((audit) => audit.result === 'defect').length;
    return { sampled: audits.length, clean: audits.length - defects, defects, rate: AUDIT_RATE, statement: auditStatement(audits.length, defects) };
  }

  async brief(userId: string): Promise<Brief> {
    const since = this.store.lastSeen(userId) ?? new Date(Date.now() - 24 * 3_600_000).toISOString();
    const queue = await this.queue();
    const needsYou = queue.entries.filter((entry) => entry.disposition === 'needs-you');
    const tasks = this.store.listTasks();
    const turns = this.store.countTurnsSince(since);
    const tasksReady = tasks.filter((task) => task.status === 'review' && task.updatedAt > since).length;
    const contractsAwaitingApproval = tasks.filter((task) => task.contract?.status === 'draft').length;
    const contractsViolated = needsYou.filter((entry) => entry.reasons.some((reason) => reason.startsWith('Contract violated'))).length;
    const adversaryBreaks = this.store.listRounds().filter((round) => round.outcome === 'broken' && (round.finishedAt ?? '') > since).length;
    const rulesLearned = this.store.listPolicies().filter((policy) => policy.createdAt > since).length;
    const cleared = queue.entries.filter((entry) => entry.disposition === 'cleared').length;
    const headline = `While you were away: ${turns} agent turn${turns === 1 ? '' : 's'}, ${cleared} change${cleared === 1 ? '' : 's'} cleared, ${needsYou.length} need${needsYou.length === 1 ? 's' : ''} you${contractsAwaitingApproval ? `, ${contractsAwaitingApproval} contract${contractsAwaitingApproval === 1 ? '' : 's'} to approve` : ''}.`;
    return { since, generatedAt: new Date().toISOString(), turns, tasksReady, contractsAwaitingApproval, contractsViolated, adversaryBreaks, rulesLearned, needsYou, headline };
  }

  markSeen(userId: string): void {
    this.store.markSeen(userId);
  }

  // --- planning -----------------------------------------------------------

  /** Order a project's open tasks into waves whose claimed ground does not overlap, so parallel agents never collide. */
  planOrder(projectId: string): { waves: { tasks: { id: string; title: string; claims: string[] }[] }[]; notes: string[] } {
    const open = this.store.listTasks(projectId).filter((task) => ['todo', 'in-progress', 'blocked', 'review'].includes(task.status));
    const ground = (task: Task) => (task.contract?.blastRadius.length ? task.contract.blastRadius : task.claims);
    const overlaps = (a: Task, b: Task) => {
      const left = ground(a);
      const right = ground(b);
      if (left.length === 0 || right.length === 0) return true;
      return left.some((x) => right.some((y) => claimsOverlap(x, y)));
    };
    const waves: Task[][] = [];
    // Work already under way anchors the first wave.
    for (const task of [...open].sort((a, b) => Number(b.status !== 'todo') - Number(a.status !== 'todo') || a.createdAt.localeCompare(b.createdAt))) {
      const wave = waves.find((members) => members.every((member) => !overlaps(member, task)));
      if (wave) wave.push(task);
      else waves.push([task]);
    }
    const notes = open.filter((task) => ground(task).length === 0).map((task) => `“${task.title}” claims no paths, so it runs alone; add claims to let it run in parallel.`);
    return { waves: waves.map((members) => ({ tasks: members.map((task) => ({ id: task.id, title: task.title, claims: ground(task) })) })), notes };
  }
}
