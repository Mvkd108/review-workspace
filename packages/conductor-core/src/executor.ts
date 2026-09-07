import { randomUUID } from 'node:crypto';
import type { AgentEntry, ApprovalKind, NormalizedEvent, PlanStep } from '@review-workspace/conductor-schema';
import type { AgentAdapter } from './adapter.js';
import type { WorktreeLeases } from './leases.js';
import type { RunStore } from './run-store.js';
import { authorise, type StandingPolicy } from './policy.js';
import { blocksRun, routeQuestion, type AgentQuestion, type QuestionRoute } from './questions.js';
import type { StageRole } from './compiler.js';
import {
  isRunComplete, markDispatched, markFailed, markFinished, markSkipped, readySteps,
  recordEvent, transition, unreachableSteps, type RunProgress,
} from './pipeline.js';

/**
 * Drives an approved plan through the state machine.
 *
 * The executor holds no policy of its own. It asks the policy engine whether it
 * may run at all, takes a lease before touching a worktree, records a dispatch
 * before sending, and routes questions through the question policy. Everything
 * it decides is delegated to a module that can be tested without it.
 */

export interface ExecutorOptions {
  adapters: ReadonlyMap<string, AgentAdapter>;
  agents: readonly AgentEntry[];
  leases: WorktreeLeases;
  store: RunStore;
  policy?: StandingPolicy;
  now?: () => string;
}

export type ExecutionOutcome =
  | { outcome: 'complete'; progress: RunProgress }
  | { outcome: 'blocked'; progress: RunProgress; question: AgentQuestion; route: QuestionRoute }
  | { outcome: 'failed'; progress: RunProgress; reason: string }
  | { outcome: 'cancelled'; progress: RunProgress }
  | { outcome: 'unauthorised'; progress: RunProgress; missing: ApprovalKind[]; reason: string };

function roleOf(step: PlanStep): StageRole {
  if (step.id.includes('-executor')) return 'executor';
  if (step.id.includes('-reviewer')) return 'reviewer';
  return 'prompter';
}

export class Executor {
  readonly #options: ExecutorOptions;
  #cancelled = false;

  constructor(options: ExecutorOptions) {
    this.#options = options;
  }

  /** Requests cancellation; the run stops at its next step boundary. */
  cancel(): void {
    this.#cancelled = true;
  }

  #now(): string {
    return (this.#options.now ?? (() => new Date().toISOString()))();
  }

  #event(runId: string, stepId: string, kind: NormalizedEvent['kind'], text?: string): NormalizedEvent {
    return { id: randomUUID(), runId, stepId, at: this.#now(), kind, ...(text === undefined ? {} : { text }) };
  }

  /**
   * Answers the question a run blocked on, and carries the run forward.
   *
   * The answer goes into the same vendor session the step already holds, which
   * is what makes this a continuation rather than a second attempt: the agent
   * keeps its context, and nothing is dispatched twice.
   *
   * A blocked step is not ambiguous. Its outcome is known — it asked something —
   * so unlike restart recovery this path resumes without asking the operator
   * whether the original message landed.
   */
  async answer(
    initial: RunProgress,
    stepId: string,
    answerText: string,
    granted: readonly ApprovalKind[],
  ): Promise<ExecutionOutcome> {
    const { store } = this.#options;
    let progress = initial;

    if (progress.run.state !== 'blocked') {
      return { outcome: 'failed', progress, reason: `Run ${progress.run.id} is ${progress.run.state}, not blocked, so there is no question to answer.` };
    }

    const step = progress.run.plan.steps.find((candidate) => candidate.id === stepId);
    const recorded = progress.steps.find((candidate) => candidate.stepId === stepId);
    if (step === undefined || recorded?.sessionId === undefined) {
      return { outcome: 'failed', progress, reason: `Step ${stepId} has no open session to answer into.` };
    }

    const adapter = this.#options.adapters.get(step.targetAgentId);
    if (adapter === undefined) {
      return { outcome: 'failed', progress, reason: `No adapter for ${step.targetAgentId}.` };
    }

    progress = transition(progress, 'running', this.#now());
    progress = recordEvent(progress, this.#event(progress.run.id, stepId, 'output', 'Operator answered.'));
    store.save(progress);

    try {
      for await (const event of adapter.send(recorded.sessionId, answerText)) {
        progress = recordEvent(progress, { ...event, runId: progress.run.id, stepId });
        if (event.kind === 'failed') {
          progress = markFailed(progress, stepId, this.#now());
          store.save(progress);
          return { outcome: 'failed', progress, reason: event.text ?? 'The step failed after the answer.' };
        }
        // A second question re-blocks rather than looping: the operator answers
        // again, and each answer is a separate decision on the record.
        if (event.kind === 'question' || event.kind === 'permission-request') {
          const question: AgentQuestion = { runId: progress.run.id, stepId, askedByRole: roleOf(step), text: event.text ?? '' };
          const route = routeQuestion(question, progress.run.plan);
          if (blocksRun(route)) {
            progress = transition(progress, 'blocked', this.#now());
            store.save(progress);
            return { outcome: 'blocked', progress, question, route };
          }
        }
      }
      progress = markFinished(progress, stepId, this.#now());
      store.save(progress);
    } catch (error) {
      progress = markFailed(progress, stepId, this.#now());
      store.save(progress);
      return { outcome: 'failed', progress, reason: error instanceof Error ? error.message : String(error) };
    }

    // The answered step is done; the rest of the plan runs as it would have.
    return this.run(progress, granted);
  }

  /**
   * Runs an approved plan to a stopping point.
   *
   * Authorisation is re-checked here rather than trusted from whoever called,
   * so a caller that skipped the approval gate cannot execute through this path.
   */
  async run(initial: RunProgress, granted: readonly ApprovalKind[]): Promise<ExecutionOutcome> {
    let progress = initial;
    const { store, agents, leases, adapters } = this.#options;

    const authorisation = authorise(progress.run.plan, agents, granted, this.#options.policy);
    if (!authorisation.authorised) {
      return { outcome: 'unauthorised', progress, missing: authorisation.missing, reason: authorisation.reason };
    }

    if (progress.run.state === 'awaiting-approval' || progress.run.state === 'blocked') {
      progress = transition(progress, 'running', this.#now());
      store.save(progress);
    }

    while (true) {
      if (this.#cancelled) {
        progress = transition(progress, 'cancelled', this.#now());
        store.save(progress);
        return { outcome: 'cancelled', progress };
      }

      const ready = readySteps(progress);
      if (ready.length === 0) {
        // Steps left pending behind a failure can never run; mark them so the
        // record says why the run stopped rather than leaving them dangling.
        for (const step of unreachableSteps(progress)) progress = markSkipped(progress, step.id);
        store.save(progress);

        if (isRunComplete(progress)) {
          progress = transition(progress, 'complete', this.#now());
          store.save(progress);
          return { outcome: 'complete', progress };
        }
        progress = transition(progress, 'failed', this.#now());
        store.save(progress);
        return { outcome: 'failed', progress, reason: 'No step can run and the plan is unfinished.' };
      }

      for (const step of ready) {
        const result = await this.#runStep(progress, step);
        progress = result.progress;
        if (result.stop !== undefined) return result.stop;
      }
    }
  }

  async #runStep(input: RunProgress, step: PlanStep): Promise<{ progress: RunProgress; stop?: ExecutionOutcome }> {
    let progress = input;
    const { store, adapters, leases } = this.#options;
    const runId = progress.run.id;

    const adapter = adapters.get(step.targetAgentId);
    if (adapter === undefined) {
      progress = recordEvent(markFailed(progress, step.id, this.#now()), this.#event(runId, step.id, 'failed', `No adapter for ${step.targetAgentId}.`));
      store.save(progress);
      return { progress };
    }

    // A worktree is taken before anything is sent, so a refused lease costs
    // nothing. Releasing in `finally` keeps a thrown adapter from stranding it.
    let holdsLease = false;
    if (step.worktreePath !== undefined) {
      const acquired = leases.acquire(step.worktreePath, runId, step.id);
      if (!acquired.acquired) {
        progress = recordEvent(markFailed(progress, step.id, this.#now()), this.#event(runId, step.id, 'failed', acquired.reason));
        store.save(progress);
        return { progress };
      }
      holdsLease = true;
    }

    try {
      const session = await adapter.createSession({ cwd: step.worktreePath ?? process.cwd() });

      // Durable before the send. A crash after this leaves an ambiguous step
      // that recovery surfaces rather than silently resending.
      store.recordDispatch(runId, step.id, this.#now(), session.sessionId);
      progress = markDispatched(progress, step.id, session.sessionId, this.#now());
      progress = recordEvent(progress, this.#event(runId, step.id, 'started'));

      for await (const event of adapter.send(session.sessionId, step.message)) {
        progress = recordEvent(progress, { ...event, runId, stepId: step.id });

        if (event.kind === 'question' || event.kind === 'permission-request') {
          const question: AgentQuestion = {
            runId, stepId: step.id, askedByRole: roleOf(step), text: event.text ?? '',
          };
          const route = routeQuestion(question, progress.run.plan);
          if (blocksRun(route)) {
            progress = transition(progress, 'blocked', this.#now());
            store.save(progress);
            return { progress, stop: { outcome: 'blocked', progress, question, route } };
          }
          // Routed inside the pipeline; the step keeps going.
          continue;
        }

        if (event.kind === 'failed') {
          progress = markFailed(progress, step.id, this.#now());
          store.save(progress);
          return { progress };
        }
      }

      progress = markFinished(progress, step.id, this.#now());
      store.save(progress);
      return { progress };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      progress = recordEvent(markFailed(progress, step.id, this.#now()), this.#event(runId, step.id, 'failed', reason));
      store.save(progress);
      return { progress };
    } finally {
      if (holdsLease && step.worktreePath !== undefined) leases.release(step.worktreePath, runId, step.id);
    }
  }
}
