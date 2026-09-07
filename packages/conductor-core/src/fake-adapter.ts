import type { AgentCapabilities, NormalizedEvent } from '@review-workspace/conductor-schema';
import type { AgentAdapter } from './adapter.js';
import type { DeclaredCapabilities } from './provider-contract.js';

/**
 * How a scripted send ends. The terminal event is synthesized rather than
 * scripted because it is the adapter's own statement about completion, and a
 * test should not have to fabricate one to assert it.
 */
export type FakeAdapterEnding = 'question' | 'failed' | 'never-finishes';

export interface FakeReply {
  /** Exact events a send of this message yields before its terminal event. */
  events: NormalizedEvent[];
  /** Delay in milliseconds applied before each yielded event. */
  delayMs?: number;
  /** Replaces the normal `finished` terminal event with this behavior. */
  ending?: FakeAdapterEnding;
}

export interface FakeAdapterScript {
  replies: Record<string, FakeReply>;
}

export type FakeAdapterMethod = 'capabilities' | 'createSession' | 'resumeSession' | 'send' | 'cancel';

export interface FakeAdapterCall {
  method: FakeAdapterMethod;
  args: unknown[];
}

export interface FakeAdapterOptions {
  id: string;
  script: FakeAdapterScript;
  capabilities?: AgentCapabilities;
}

const DEFAULT_CAPABILITIES: AgentCapabilities = {
  canCreateSession: true,
  canResumeSession: true,
  canForkSession: true,
  canStream: true,
  canCancel: true,
  handlesPermissions: false,
  runtime: 'local',
  auth: 'none',
  // The fake can emit and continue scripted questions, but it keeps no durable
  // provider state, so it cannot reconcile a dispatch after a process restart.
  restartSafe: false,
  operatorQuestions: true,
};

/**
 * A fully scripted stand-in for a vendor agent runtime. Every event a session
 * emits is decided by the construction-time script, so a test can name exactly
 * what each send will produce and assert on it deterministically.
 */
export class FakeAdapter implements AgentAdapter {
  readonly id: string;
  readonly script: FakeAdapterScript;
  readonly #capabilities: AgentCapabilities;
  readonly #calls: FakeAdapterCall[] = [];
  readonly #aborts = new Map<string, AbortController>();
  #sessionCounter = 0;

  constructor(options: FakeAdapterOptions) {
    this.id = options.id;
    this.script = options.script;
    this.#capabilities = options.capabilities ?? DEFAULT_CAPABILITIES;
  }

  get calls(): readonly FakeAdapterCall[] {
    return this.#calls;
  }

  capabilities(): AgentCapabilities {
    this.#log('capabilities', []);
    return this.#capabilities;
  }

  /** The fake declares every contract point so the same suite judges it. */
  declaredCapabilities(): DeclaredCapabilities {
    return [
      { point: 'dynamic-model-discovery', supported: false, reason: 'The fake has no provider catalogue; tests script its models.' },
      { point: 'exact-model-selection', supported: true },
      { point: 'session-start', supported: true },
      { point: 'session-resume-inspection', supported: true },
      { point: 'prompt-dispatch', supported: true },
      { point: 'streaming-events', supported: true },
      { point: 'permission-input-requests', supported: true },
      { point: 'cancellation', supported: true },
      { point: 'health-diagnostics', supported: false, reason: 'The fake is always healthy; there is no real transport to probe.' },
      { point: 'restart-reconciliation', supported: false, reason: 'The fake keeps no durable provider state; reconciliation is tested at the conductor level.' },
      { point: 'stable-error-mapping', supported: true },
      { point: 'capability-reporting', supported: true },
    ];
  }

  async createSession(options: { cwd: string }): Promise<{ sessionId: string }> {
    this.#log('createSession', [options]);
    this.#sessionCounter += 1;
    return { sessionId: `session-${this.#sessionCounter}` };
  }

  async resumeSession(sessionId: string): Promise<void> {
    this.#log('resumeSession', [sessionId]);
  }

  async *send(sessionId: string, message: string): AsyncGenerator<NormalizedEvent> {
    this.#log('send', [sessionId, message]);
    const reply = this.script.replies[message];
    if (reply === undefined) {
      // An unscripted message is a test bug, so it fails loudly rather than
      // silently emitting nothing.
      throw new Error(`No scripted reply for message: ${message}`);
    }
    for (const event of reply.events) {
      if (this.#aborted(sessionId)) return;
      await this.#sleep(sessionId, reply.delayMs ?? 0);
      if (this.#aborted(sessionId)) return;
      yield event;
    }
    if (reply.ending === 'never-finishes') {
      // The stream stays open until cancel() aborts the session, which is the
      // only way to exercise cancellation while a send is in flight.
      while (!this.#aborted(sessionId)) {
        await this.#sleep(sessionId, 10);
      }
      return;
    }
    if (this.#aborted(sessionId)) return;
    await this.#sleep(sessionId, reply.delayMs ?? 0);
    if (this.#aborted(sessionId)) return;
    const kind: NormalizedEvent['kind'] =
      reply.ending === 'question' ? 'question' : reply.ending === 'failed' ? 'failed' : 'finished';
    yield this.#terminalEvent(message, kind, reply.events);
  }

  async cancel(sessionId: string): Promise<void> {
    this.#log('cancel', [sessionId]);
    this.#abortController(sessionId).abort();
  }

  #log(method: FakeAdapterMethod, args: unknown[]): void {
    this.#calls.push({ method, args });
  }

  #abortController(sessionId: string): AbortController {
    let controller = this.#aborts.get(sessionId);
    if (controller === undefined) {
      controller = new AbortController();
      this.#aborts.set(sessionId, controller);
    }
    return controller;
  }

  #aborted(sessionId: string): boolean {
    return this.#abortController(sessionId).signal.aborted;
  }

  /**
   * Waits that are interrupted by cancel() rather than run to full length, so
   * an in-flight send stops as soon as the session is cancelled.
   */
  #sleep(sessionId: string, ms: number): Promise<void> {
    const signal = this.#abortController(sessionId).signal;
    return new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onAbort = () => {
        if (timer !== undefined) clearTimeout(timer);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
    });
  }

  #terminalEvent(message: string, kind: NormalizedEvent['kind'], events: NormalizedEvent[]): NormalizedEvent {
    const last = events[events.length - 1];
    return {
      id: `${message}:${kind}`,
      runId: last?.runId ?? '',
      stepId: last?.stepId ?? '',
      // A reply always scripts at least one event in the terminal modes, so
      // the fallback clock is only reachable through an empty script.
      at: last?.at ?? new Date().toISOString(),
      kind,
    };
  }
}
