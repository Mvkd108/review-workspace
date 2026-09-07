import { randomUUID } from 'node:crypto';
import type { AgentEntry, ApprovalKind, NormalizedEvent, RunRecord, TypedActionPlan } from '@review-workspace/conductor-schema';
import {
  ConductorStore, Executor, MemoryLeaseStore, WorktreeLeases, compileFramework, evaluatePlan,
  interpretRequest, markAccepted, planRecovery, beginRun, transition,
  type AgentAdapter, type ControllerResult, type ExecutionOutcome, type FrameworkBody, type Lease,
  type PlanDecision, type RunProgress, type StandingPolicy,
} from '@review-workspace/conductor-core';

/**
 * The conductor, composed beside `WorkspaceService` rather than inside it.
 *
 * The two halves share a data directory and nothing else. Review keeps working
 * when the conductor is absent, disabled, or broken, which matters because
 * review is what decides whether the conductor's output is safe to accept — a
 * verifier that failed along with the thing it verifies would be no verifier.
 */

export interface ConductorSubscriber {
  (event: ConductorEvent): void;
}

export type ConductorEventPayload =
  | { type: 'conductor.run'; run: RunRecord }
  | { type: 'conductor.event'; runId: string; event: NormalizedEvent };

/** Sequenced so a reconnecting client can tell whether it missed anything. */
export type ConductorEvent = ConductorEventPayload & { seq: number };

export interface StartRunResult {
  accepted: boolean;
  runId?: string;
  /** Present when the policy engine refused; the operator sees exactly what is missing. */
  decision?: PlanDecision;
  reason?: string;
}

/** How a worktree a run assigns gets registered with the Verify half. */
export interface WorktreeRegistration {
  (input: { worktreePath: string; task: string; baseRef: string }): Promise<{ workUnitId: string }>;
}

export interface WorktreeLinkage {
  runId: string;
  worktreePath: string;
  workUnitId: string | null;
  sessionId: string | null;
}

export interface ProviderView {
  provider: string;
  healthy: boolean;
  auth: string;
  runtime: string;
  modelCount: number;
  models: Array<{ id: string; displayName: string; isDefault: boolean; hidden: boolean; drivable: boolean; reason?: string }>;
  defaults: { planner: string; implementer: string; reviewer: string };
}

export interface CorrectionInput {
  parentRunId: string;
  worktreePath: string;
  summary: string;
  targetAgentId?: string;
  approvals?: readonly ApprovalKind[];
}

export interface AcceptanceResult {
  accepted: boolean;
  reason?: string;
}

export class ConductorService {
  readonly store: ConductorStore;
  readonly leases: WorktreeLeases;
  readonly #adapters = new Map<string, AgentAdapter>();
  readonly #subscribers = new Set<ConductorSubscriber>();
  readonly #running = new Map<string, Executor>();
  #policy: StandingPolicy = { preApproved: [], denied: [] };
  #seq = 0;
  #registerWorktree: WorktreeRegistration | null = null;
  #catalogCache: { agents: AgentEntry[]; models: Map<string, Array<{ id: string; displayName: string; isDefault: boolean; hidden: boolean }>> } | null = null;

  constructor(dataDirectory: string) {
    this.store = new ConductorStore(dataDirectory);
    // Leases are process-local: a lease is only meaningful while the process
    // holding it is alive, and a restart reaps what its predecessor left.
    this.leases = new WorktreeLeases(new MemoryLeaseStore());
  }

  setPolicy(policy: StandingPolicy): void {
    this.#policy = policy;
  }

  registerAdapter(agentId: string, adapter: AgentAdapter): void {
    this.#adapters.set(agentId, adapter);
    this.#catalogCache = null;
  }

  /** The host supplies how a run's assigned worktree becomes a Verify work unit. */
  setWorktreeRegistrar(registrar: WorktreeRegistration): void {
    this.#registerWorktree = registrar;
  }

  /** Controller defaults derived from the registered catalogue's roles. */
  defaultPolicies(): { planner: string; implementer: string; reviewer: string } {
    const agents = this.agents();
    const first = (role: 'controller' | 'prompter' | 'executor' | 'reviewer', fallback: string): string =>
      agents.find((agent) => agent.roles.includes(role))?.id ?? fallback;
    return {
      planner: first('controller', first('prompter', agents[0]?.id ?? '')),
      implementer: first('executor', agents[0]?.id ?? ''),
      reviewer: first('reviewer', agents[0]?.id ?? ''),
    };
  }

  subscribe(subscriber: ConductorSubscriber): () => void {
    this.#subscribers.add(subscriber);
    return () => this.#subscribers.delete(subscriber);
  }

  #publish(event: ConductorEventPayload): void {
    this.#seq += 1;
    const published: ConductorEvent = { ...event, seq: this.#seq };
    for (const subscriber of this.#subscribers) subscriber(published);
  }

  agents(): AgentEntry[] {
    return this.store.listAgents();
  }

  /**
   * Which registered agents can actually be driven right now.
   *
   * The contract asks for this before a run is approved, so an unsupported
   * operation is explained rather than discovered mid-run.
   */
  diagnostics(): { agentId: string; registered: true; drivable: boolean; reason?: string }[] {
    return this.agents().map((agent) => {
      const adapter = this.#adapters.get(agent.id);
      if (adapter === undefined) {
        return { agentId: agent.id, registered: true as const, drivable: false, reason: 'No adapter is installed for this agent, so it cannot be driven. It can still be observed through the review half.' };
      }
      const capabilities = adapter.capabilities();
      if (!capabilities.canCreateSession) {
        return { agentId: agent.id, registered: true as const, drivable: false, reason: 'This adapter cannot create a session.' };
      }
      return { agentId: agent.id, registered: true as const, drivable: true };
    });
  }

  /**
   * Compiles a plan and renders what it would require, without running it.
   *
   * Deliberately free of vendor calls, so a preview is immediate and an operator
   * can read what a command would do before anything reaches an agent.
   */
  preview(frameworkId: string, command: string, version?: number): { plan: TypedActionPlan; decision: PlanDecision } {
    const framework = version === undefined
      ? this.store.listFrameworks().find((entry) => entry.id === frameworkId)
      : this.store.getFramework(frameworkId, version);
    if (framework === undefined) throw new Error(`No framework ${frameworkId}${version === undefined ? '' : `@${version}`}.`);

    const plan = compileFramework(framework, this.agents(), { planId: randomUUID(), command });
    return { plan, decision: evaluatePlan(plan, this.agents(), this.#policy) };
  }

  /**
   * Starts a run. The policy engine decides; this only reports the decision.
   *
   * The executor re-checks authorisation itself, so this is a courtesy that
   * gives the operator a readable refusal rather than the only thing standing
   * between a plan and its side effects.
   */
  async start(plan: TypedActionPlan, granted: readonly ApprovalKind[]): Promise<StartRunResult> {
    const decision = evaluatePlan(plan, this.agents(), this.#policy);
    if (!decision.admissible) {
      return { accepted: false, decision, reason: 'The plan cannot run as written.' };
    }

    let progress = transition(beginRun(plan), 'awaiting-approval');
    this.store.runs.save(progress);

    // Assigned worktrees become Verify work units before anything dispatches,
    // so Drive and Verify describe the same work from the start.
    await this.#registerRunWorktrees(plan);

    const executor = new Executor({
      adapters: this.#adapters,
      agents: this.agents(),
      leases: this.leases,
      store: this.store.runs,
      policy: this.#policy,
    });
    this.#running.set(plan.id, executor);

    // Runs in the background: the caller gets a run id immediately and follows
    // progress on the event stream, so a long run never holds a request open.
    void executor
      .run(progress, granted)
      .then((outcome) => this.#finish(plan.id, outcome))
      .catch((error: unknown) => {
        // A throw here would otherwise be an unhandled rejection, which ends the
        // process under Node's default policy and would take review down too.
        process.stderr.write(`Conductor run ${plan.id} failed outside the executor: ${error instanceof Error ? error.message : String(error)}\n`);
        this.#running.delete(plan.id);
      });

    return { accepted: true, runId: plan.id, decision };
  }

  async #registerRunWorktrees(plan: TypedActionPlan): Promise<void> {
    if (this.#registerWorktree === null) return;
    const already = new Set(
      this.store.runs.listRunWorktreeLinks().filter((link) => link.workUnitId !== null).map((link) => link.worktreePath),
    );
    const worktrees = [...new Set(plan.steps.map((step) => step.worktreePath).filter((path): path is string => path !== undefined))];
    for (const worktree of worktrees) {
      if (already.has(worktree)) continue;
      try {
        const { workUnitId } = await this.#registerWorktree({
          worktreePath: worktree,
          task: plan.command,
          baseRef: 'main',
        });
        this.store.runs.linkWorktree(plan.id, worktree, workUnitId);
      } catch (error) {
        process.stderr.write(`Could not register worktree ${worktree} with Verify: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
  }

  /**
   * The controller interprets an operator request into a validated typed plan.
   * Nothing executes here; the operator sees the plan, its approvals, and any
   * question or rejection before deciding.
   */
  planFromRequest(request: string, worktrees: readonly string[]): ControllerResult {
    const defaults = this.defaultPolicies();
    return interpretRequest(request, this.agents(), { planId: randomUUID(), request, worktrees, defaults });
  }

  /**
   * Interprets and starts a run from an operator request. The controller's plan
   * is validated identically to any other plan; a question or rejection stops
   * here, and the executor re-checks the approvals before any dispatch.
   */
  async startFromRequest(request: string, worktrees: readonly string[], granted: readonly ApprovalKind[]): Promise<StartRunResult & { controller?: ControllerResult }> {
    const controller = this.planFromRequest(request, worktrees);
    if (controller.outcome !== 'plan') return { accepted: false, controller, reason: 'The controller needs a decision before this can run.' };
    if (!controller.decision.admissible) return { accepted: false, controller, reason: 'The plan cannot run as written.' };
    const started = await this.start(controller.plan, granted);
    return { ...started, controller };
  }

  /**
   * The operator's explicit final acceptance. `complete` describes the
   * pipeline; this records the one thing no policy may pre-approve.
   */
  accept(runId: string): AcceptanceResult {
    const progress = this.store.runs.load(runId);
    if (progress === undefined) return { accepted: false, reason: `No run ${runId}.` };
    if (progress.run.state !== 'complete') return { accepted: false, reason: `Run ${runId} is ${progress.run.state}; only a technically complete run can be accepted.` };
    if (progress.run.acceptedAt !== undefined) return { accepted: false, reason: `Run ${runId} was already accepted.` };
    const accepted = markAccepted(progress);
    this.store.runs.save(accepted);
    this.#publish({ type: 'conductor.run', run: accepted.run });
    return { accepted: true };
  }

  /**
   * Creates a correction run from a failed review finding. It is a new run
   * linked to the original through `parentRunId`, dispatched to the same
   * worktree the finding names, so Verify stays the authority on the change.
   */
  async createCorrection(input: CorrectionInput): Promise<StartRunResult> {
    const parent = this.store.runs.load(input.parentRunId);
    if (parent === undefined) return { accepted: false, reason: `No run ${input.parentRunId}.` };
    const agents = this.agents();
    const targetAgentId = input.targetAgentId ?? parent.run.plan.steps.find((step) => step.worktreePath === input.worktreePath)?.targetAgentId
      ?? agents.find((agent) => agent.roles.includes('executor'))?.id;
    if (targetAgentId === undefined || !agents.some((agent) => agent.id === targetAgentId)) {
      return { accepted: false, reason: `No registered agent can take the correction step.` };
    }
    const plan: TypedActionPlan = {
      id: randomUUID(),
      command: `Correction: ${input.summary}`,
      parentRunId: input.parentRunId,
      createdAt: new Date().toISOString(),
      steps: [{
        id: 's1-correction-1',
        targetAgentId,
        message: `Correct the review finding: ${input.summary}`,
        dependsOn: [],
        requiredApprovals: ['write', 'command'],
        worktreePath: input.worktreePath,
      }],
    };
    await this.#registerRunWorktrees(plan);
    const started = await this.start(plan, input.approvals ?? ['write', 'command']);
    return started;
  }

  /** The Drive-to-Verify linkage: which run and session produced each work unit. */
  linkages(): WorktreeLinkage[] {
    return this.store.runs.listRunWorktreeLinks().map((link) => {
      const progress = this.store.runs.load(link.runId);
      const sessionId = progress?.steps.find((step) =>
        progress.run.plan.steps.some((planStep) => planStep.id === step.stepId && planStep.worktreePath === link.worktreePath),
      )?.sessionId ?? null;
      return { runId: link.runId, worktreePath: link.worktreePath, workUnitId: link.workUnitId, sessionId };
    });
  }

  /**
   * Connected providers and their dynamically discovered models, for the
   * providers panel. A provider whose discovery or adapter check fails is
   * reported as unhealthy rather than omitted.
   */
  async providers(): Promise<ProviderView[]> {
    const agents = this.agents();
    const providers = [...new Set(agents.map((agent) => agent.provider))];
    const views: ProviderView[] = [];
    for (const provider of providers) {
      const entries = agents.filter((agent) => agent.provider === provider);
      const drivable = await Promise.all(entries.map(async (agent) => {
        const adapter = this.#adapters.get(agent.id);
        if (adapter === undefined) return { agent, drivable: false, reason: 'No adapter is installed for this agent.' };
        return { agent, drivable: true };
      }));
      const healthy = drivable.some((entry) => entry.drivable);
      views.push({
        provider,
        healthy,
        auth: entries[0]?.capabilities.auth ?? 'none',
        runtime: entries[0]?.capabilities.runtime ?? 'local',
        modelCount: entries.length,
        models: drivable.map(({ agent, drivable: can, reason }) => ({
          id: agent.model,
          displayName: agent.displayName,
          isDefault: agent.id === this.defaultPolicies().implementer,
          hidden: false,
          drivable: can,
          ...(reason === undefined ? {} : { reason }),
        })),
        defaults: this.defaultPolicies(),
      });
    }
    return views;
  }

  #finish(runId: string, outcome: ExecutionOutcome): void {
    this.#running.delete(runId);
    this.#publish({ type: 'conductor.run', run: outcome.progress.run });
  }

  /**
   * Answers the question a run blocked on and lets it continue.
   *
   * A blocked run has no executor in flight, so this builds a fresh one over the
   * persisted progress. The vendor session is carried on the step record, which
   * is what makes the answer a continuation rather than a new attempt.
   */
  async answer(runId: string, stepId: string, text: string, granted: readonly ApprovalKind[] = []): Promise<StartRunResult> {
    const progress = this.store.runs.load(runId);
    if (progress === undefined) return { accepted: false, reason: `No run ${runId}.` };
    if (progress.run.state !== 'blocked') {
      return { accepted: false, reason: `Run ${runId} is ${progress.run.state}, not blocked.` };
    }

    const executor = new Executor({
      adapters: this.#adapters,
      agents: this.agents(),
      leases: this.leases,
      store: this.store.runs,
      policy: this.#policy,
    });
    this.#running.set(runId, executor);

    void executor
      .answer(progress, stepId, text, granted)
      .then((outcome) => this.#finish(runId, outcome))
      .catch((error: unknown) => {
        process.stderr.write(`Conductor answer for ${runId} failed outside the executor: ${error instanceof Error ? error.message : String(error)}
`);
        this.#running.delete(runId);
      });

    return { accepted: true, runId };
  }

  cancel(runId: string): boolean {
    const executor = this.#running.get(runId);
    if (executor === undefined) return false;
    executor.cancel();
    return true;
  }

  run(runId: string): RunProgress | undefined {
    return this.store.runs.load(runId);
  }

  runs(limit?: number): RunRecord[] {
    return this.store.runs.listRuns(limit);
  }

  frameworks() {
    return this.store.listFrameworks();
  }

  createFramework(id: string, body: FrameworkBody, name?: string) {
    return this.store.createFrameworkVersion({
      id, body: JSON.stringify(body), ...(name === undefined ? {} : { name }),
    });
  }

  /**
   * What a restart found, decided per run rather than in bulk.
   *
   * A run whose steps all still pending resumes; one holding a dispatched step
   * with no outcome is reported for a decision, because nothing on disk says
   * whether that message arrived.
   */
  recover(): { resumable: RunRecord[]; needsDecision: { run: RunRecord; ambiguousStepIds: string[] }[]; reapedLeases: Lease[] } {
    const reapedLeases = this.leases.reapStale();
    const resumable: RunRecord[] = [];
    const needsDecision: { run: RunRecord; ambiguousStepIds: string[] }[] = [];

    for (const progress of this.store.runs.listUnfinished()) {
      const recovery = planRecovery(progress);
      if (recovery.ambiguous.length > 0) {
        needsDecision.push({ run: progress.run, ambiguousStepIds: recovery.ambiguous.map((step) => step.stepId) });
      } else {
        resumable.push(progress.run);
      }
    }
    return { resumable, needsDecision, reapedLeases };
  }

  close(): void {
    for (const executor of this.#running.values()) executor.cancel();
    this.#running.clear();
    this.store.close();
  }
}
