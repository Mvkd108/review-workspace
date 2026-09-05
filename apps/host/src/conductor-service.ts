import { randomUUID } from 'node:crypto';
import type { AgentEntry, ApprovalKind, NormalizedEvent, RunRecord, TypedActionPlan } from '@review-workspace/conductor-schema';
import {
  ConductorStore, Executor, MemoryLeaseStore, WorktreeLeases, compileFramework, evaluatePlan,
  planRecovery, beginRun, transition,
  type AgentAdapter, type ExecutionOutcome, type FrameworkBody, type Lease,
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

export class ConductorService {
  readonly store: ConductorStore;
  readonly leases: WorktreeLeases;
  readonly #adapters = new Map<string, AgentAdapter>();
  readonly #subscribers = new Set<ConductorSubscriber>();
  readonly #running = new Map<string, Executor>();
  #policy: StandingPolicy = { preApproved: [], denied: [] };
  #seq = 0;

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
