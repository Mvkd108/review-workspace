import type { AgentCapabilities, NormalizedEvent } from '@review-workspace/conductor-schema';
import type { AgentAdapter, DeclaredCapabilities } from '@review-workspace/conductor-core';
import { CodexAppServerClient, CodexDisconnectError } from './app-server-client.js';
import { classifyError, malformedDiagnostic, redact, type CodexDiagnostic } from './diagnostics.js';
import { discovery } from './discovery.js';
import { classifyServerRequest, approvalResponse, userInputResponse, summarizeItem, turnErrorText, type ServerRequestClass } from './events.js';
import { resolveCodexExecutable } from './executable.js';
import type { AskForApproval } from './protocol/v2/AskForApproval.js';
import type { SandboxMode } from './protocol/v2/SandboxMode.js';
import type { ReasoningEffort } from './protocol/ReasoningEffort.js';
import type { ServiceTier } from './protocol/ServiceTier.js';
import type { ThreadItem } from './protocol/v2/ThreadItem.js';
import type { TurnStatus } from './protocol/v2/TurnStatus.js';

export interface CodexAdapterOptions {
  /** Registry agent id, e.g. `codex:gpt-5.4-mini`. */
  id: string;
  /** The exact provider model id to start every session with. */
  model: string;
  /** Reasoning effort passed to thread/start with the model. */
  reasoningEffort?: ReasoningEffort;
  /** Sandbox for created threads; defaults to read-only. */
  sandbox?: SandboxMode;
  /** Approval policy for created threads; defaults to `untrusted`. */
  approvalPolicy?: AskForApproval;
  serviceTier?: ServiceTier;
  provider?: string;
  codexExecutable?: string;
  /** `-c key=value` overrides passed to the app-server at launch. */
  configOverrides?: ReadonlyArray<{ key: string; value: string }>;
  requestTimeoutMs?: number;
  /** Turn deadline; a turn longer than this is interrupted as a timeout. 0 disables. */
  turnTimeoutMs?: number;
  onStderr?: (text: string) => void;
  spawn?: (command: string, args: readonly string[]) => ReturnType<typeof import('node:child_process').spawn>;
  /** A prebuilt client to share; the adapter will not own its lifecycle. */
  client?: CodexAppServerClient;
}

interface PendingServerRequest {
  id: number | string;
  method: string;
  params: unknown;
  kind: 'approval' | 'question';
  questionId: string;
  resolve: ((value: unknown) => void) | null;
}

interface ActiveTurn {
  threadId: string;
  turnId: string;
  queue: NormalizedEvent[];
  terminal: 'finished' | 'failed' | 'interrupted' | null;
  failedReason: string | null;
  pending: PendingServerRequest | null;
  agentMessageText: Map<string, string>;
  seen: Set<string>;
  signal: (() => void) | null;
  deadlineFired: boolean;
}

const CAPABILITIES: AgentCapabilities = {
  canCreateSession: true,
  canResumeSession: true,
  canForkSession: false,
  canStream: true,
  canCancel: true,
  handlesPermissions: true,
  runtime: 'cloud',
  auth: 'subscription',
  // The app-server thread is durable and inspectable, so a dispatch survives a
  // host restart, and permission/user-input requests become operator questions.
  restartSafe: true,
  operatorQuestions: true,
};

const now = (): string => new Date().toISOString();

function ev(kind: NormalizedEvent['kind'], text: string, salt: string): NormalizedEvent {
  return { id: `codex:${salt}`, runId: '', stepId: '', at: now(), kind, text };
}

/**
 * The official Codex app-server adapter. Spawns `codex app-server --listen
 * stdio://` and drives it over JSON-RPC: model discovery, exact model and
 * reasoning selection at thread creation, turn streaming, permission and
 * user-input requests routed through the operator, cancellation, and
 * post-restart inspection of the durable provider thread.
 */
export class CodexAdapter implements AgentAdapter {
  readonly id: string;
  readonly #options: {
    model: string;
    reasoningEffort?: ReasoningEffort;
    sandbox: SandboxMode;
    approvalPolicy: AskForApproval;
    serviceTier?: ServiceTier;
    provider: string;
    codexExecutable?: string;
    configOverrides: ReadonlyArray<{ key: string; value: string }>;
    requestTimeoutMs: number;
    turnTimeoutMs: number;
    onStderr?: (text: string) => void;
    spawn?: (command: string, args: readonly string[]) => ReturnType<typeof import('node:child_process').spawn>;
    client?: CodexAppServerClient;
  };
  #client: CodexAppServerClient | null;
  #ownsClient = false;
  readonly #active = new Map<string, ActiveTurn>();
  #resolvedModel: string | null = null;

  constructor(options: CodexAdapterOptions) {
    this.id = options.id;
    this.#options = {
      model: options.model,
      sandbox: options.sandbox ?? 'read-only',
      approvalPolicy: options.approvalPolicy ?? 'untrusted',
      provider: options.provider ?? 'openai',
      configOverrides: options.configOverrides ?? [],
      requestTimeoutMs: options.requestTimeoutMs ?? 60_000,
      turnTimeoutMs: options.turnTimeoutMs ?? 0,
      ...(options.reasoningEffort === undefined ? {} : { reasoningEffort: options.reasoningEffort }),
      ...(options.serviceTier === undefined ? {} : { serviceTier: options.serviceTier }),
      ...(options.codexExecutable === undefined ? {} : { codexExecutable: options.codexExecutable }),
      ...(options.onStderr === undefined ? {} : { onStderr: options.onStderr }),
      ...(options.spawn === undefined ? {} : { spawn: options.spawn }),
      ...(options.client === undefined ? {} : { client: options.client }),
    };
    this.#client = options.client ?? null;
    if (this.#client !== null) this.#wire(this.#client);
  }

  capabilities(): AgentCapabilities {
    return CAPABILITIES;
  }

  /** The full twelve-point contract checklist for the Codex app-server. */
  declaredCapabilities(): DeclaredCapabilities {
    return [
      { point: 'dynamic-model-discovery', supported: true, reason: 'model/list returns the provider catalogue.' },
      { point: 'exact-model-selection', supported: true, reason: 'thread/start pins the exact model id.' },
      { point: 'session-start', supported: true },
      { point: 'session-resume-inspection', supported: true, reason: 'thread/resume and thread/read.' },
      { point: 'prompt-dispatch', supported: true },
      { point: 'streaming-events', supported: true },
      { point: 'permission-input-requests', supported: true, reason: 'command/permissions/file approvals and requestUserInput become conductor events.' },
      { point: 'cancellation', supported: true, reason: 'turn/interrupt.' },
      { point: 'health-diagnostics', supported: true, reason: 'initialize and model/list classify disconnected, unauthenticated, and configuration states.' },
      { point: 'restart-reconciliation', supported: true, reason: 'inspectSession/hasDelivered/decideRestart against the durable thread.' },
      { point: 'stable-error-mapping', supported: true },
      { point: 'capability-reporting', supported: true },
    ];
  }

  async #ensureClient(): Promise<CodexAppServerClient> {
    if (this.#client !== null) return this.#client;
    const client = new CodexAppServerClient({
      codexExecutable: resolveCodexExecutable(this.#options.codexExecutable),
      configOverrides: this.#options.configOverrides,
      requestTimeoutMs: this.#options.requestTimeoutMs,
      onStderr: this.#options.onStderr ?? ((text) => process.stderr.write(text)),
      ...(this.#options.spawn === undefined ? {} : { spawn: this.#options.spawn }),
    });
    this.#client = client;
    this.#ownsClient = true;
    this.#wire(client);
    await client.start();
    return client;
  }

  #wire(client: CodexAppServerClient): void {
    client.setRequestHandler((request) => this.#handleServerRequest(request));
    for (const method of NOTIFICATION_METHODS) {
      client.onNotification(method, (params: unknown) => this.#routeNotification(method, params));
    }
    client.onDisconnect((reason) => this.#handleDisconnect(reason));
  }

  /** A lost connection must wake every in-flight turn as failed, never hang it. */
  #handleDisconnect(reason: string): void {
    for (const active of this.#active.values()) {
      if (active.terminal !== null) continue;
      active.terminal = 'failed';
      active.failedReason = `The Codex app-server connection was lost (${reason}). The provider thread still exists; inspect it before continuing.`;
      this.#wake(active);
    }
  }

  /** The exact model the provider resolved for the most recent session. */
  get resolvedModel(): string | null {
    return this.#resolvedModel;
  }

  /** Discovers provider models and turns them into registry entries. */
  async discover() {
    const client = await this.#ensureClient();
    return discovery(client, this.#options.provider);
  }

  async verifyModel(model: string): Promise<{ available: boolean; reason?: string }> {
    const client = await this.#ensureClient();
    const models = await client.request<{ data: Array<{ id: string }> }>('model/list', { includeHidden: true });
    const ids = new Set(models.data.map((entry) => entry.id));
    if (ids.has(model)) return { available: true };
    return {
      available: false,
      reason: `Model ${model} is not in the provider's model list (${[...ids].slice(0, 8).join(', ')}${ids.size > 8 ? ', …' : ''}).`,
    };
  }

  async createSession(options: { cwd: string }): Promise<{ sessionId: string }> {
    const client = await this.#ensureClient();
    const response = await client.request<{ model: string; thread: { id: string } }>('thread/start', {
      model: this.#options.model,
      cwd: options.cwd,
      approvalPolicy: this.#options.approvalPolicy,
      sandbox: this.#options.sandbox,
      ...(this.#options.serviceTier === undefined ? {} : { serviceTier: this.#options.serviceTier }),
      ephemeral: false,
      persistExtendedHistory: true,
      experimentalRawEvents: false,
    });
    this.#resolvedModel = response.model;
    return { sessionId: response.thread.id };
  }

  async resumeSession(sessionId: string): Promise<void> {
    const client = await this.#ensureClient();
    const response = await client.request<{ model: string }>('thread/resume', { threadId: sessionId, persistExtendedHistory: true });
    this.#resolvedModel = response.model;
  }

  /**
   * Streams one turn, or answers a permission/user-input request the previous
   * turn is waiting on. A blocked run calls this again with the operator's
   * answer; the adapter responds to the provider and the turn continues in the
   * same thread, so nothing is dispatched twice.
   */
  async *send(sessionId: string, message: string): AsyncGenerator<NormalizedEvent> {
    await this.#ensureClient();
    const existing = this.#active.get(sessionId);

    if (existing !== undefined && existing.pending !== null) {
      this.#answer(existing, message);
      yield* this.#drain(sessionId);
      return;
    }

    if (existing !== undefined && existing.terminal !== null) {
      this.#active.delete(sessionId);
    } else if (existing !== undefined) {
      throw new Error('A turn is already in progress for this session; start a follow-up after the current turn completes.');
    }

    const turn = await this.#startTurn(sessionId, message);
    this.#active.set(sessionId, turn);
    yield* this.#drain(sessionId);
  }

  async cancel(sessionId: string): Promise<void> {
    const active = this.#active.get(sessionId);
    if (active === undefined || active.terminal !== null) return;
    const client = await this.#ensureClient();
    try {
      await client.request('turn/interrupt', { threadId: sessionId, turnId: active.turnId });
    } catch (error) {
      // The turn may already have ended; cancellation must not throw out of here.
      const diagnostic = classifyError(error);
      process.stderr.write(`Codex cancel for ${sessionId}: ${diagnostic.message}\n`);
    }
  }

  /**
   * Reads the durable provider thread and reports what it can prove happened:
   * turn statuses and the exact user messages it contains. This is what a
   * restart uses to decide whether a dispatch actually landed.
   */
  async inspectSession(sessionId: string): Promise<SessionInspection> {
    const client = await this.#ensureClient();
    const response = await client.request<{
      thread: {
        id: string;
        modelProvider: string;
        status: { type: string };
        turns: Array<{
          id: string;
          status: TurnStatus;
          startedAt: number | null;
          completedAt: number | null;
          error: { message: string } | null;
          items: Array<ThreadItem>;
        }>;
      };
    }>('thread/read', { threadId: sessionId, includeTurns: true });
    const thread = response.thread;
    const turns = thread.turns.map((turn) => {
      const userMessages = turn.items
        .filter((item) => item.type === 'userMessage')
        .map((item) => (item as { content: Array<{ type: string; text: string }> }).content
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join('\n'))
        .filter((text) => text !== '');
      const agentMessages = turn.items
        .filter((item) => item.type === 'agentMessage')
        .map((item) => (item as { text: string }).text);
      return {
        id: turn.id,
        status: turn.status,
        startedAt: turn.startedAt,
        completedAt: turn.completedAt,
        error: turn.error?.message ?? null,
        userMessages,
        agentMessages,
      };
    });
    const lastAgentMessage = [...turns].reverse().find((turn) => turn.agentMessages.length > 0)?.agentMessages.at(-1) ?? null;
    return {
      threadId: thread.id,
      threadStatus: thread.status.type,
      modelProvider: thread.modelProvider,
      turns,
      lastAgentMessage,
    };
  }

  /** Whether the provider thread already contains the exact message as a user turn. */
  async hasDelivered(sessionId: string, message: string): Promise<boolean> {
    const inspection = await this.inspectSession(sessionId);
    return inspection.turns.some((turn) => turn.userMessages.includes(message));
  }

  async #startTurn(sessionId: string, message: string): Promise<ActiveTurn> {
    const client = await this.#ensureClient();
    const response = await client.request<{ turn: { id: string } }>('turn/start', {
      threadId: sessionId,
      input: [{ type: 'text', text: message, text_elements: [] }],
      ...(this.#options.reasoningEffort === undefined ? {} : { effort: this.#options.reasoningEffort }),
    });
    const turnId = response.turn.id;
    return {
      threadId: sessionId,
      turnId,
      queue: [],
      terminal: null,
      failedReason: null,
      pending: null,
      agentMessageText: new Map(),
      seen: new Set(),
      signal: null,
      deadlineFired: false,
    };
  }

  #answer(active: ActiveTurn, answerText: string): void {
    const pending = active.pending;
    active.pending = null;
    if (pending === null) return;
    const resolve = pending.resolve;
    if (resolve === null) return;
    if (pending.kind === 'question') {
      resolve(userInputResponse(pending.questionId, answerText));
      return;
    }
    const method = pending.method;
    const requested = method === 'item/permissions/requestApproval' ? (pending.params as { permissions: unknown }) : null;
    resolve(approvalResponse(method, { text: answerText, requested: requested as never }));
  }

  async *#drain(sessionId: string): AsyncGenerator<NormalizedEvent> {
    const active = this.#active.get(sessionId);
    if (active === undefined) return;
    let deadlineTimer: NodeJS.Timeout | null = null;
    const deadline = this.#options.turnTimeoutMs > 0 ? this.#options.turnTimeoutMs : null;
    if (deadline !== null) {
      deadlineTimer = setTimeout(() => {
        active.deadlineFired = true;
        this.#wake(active);
      }, deadline);
      deadlineTimer.unref();
    }
    try {
      while (true) {
        if (active.deadlineFired) {
          active.deadlineFired = false;
          await this.cancel(sessionId);
          active.terminal = 'failed';
          active.failedReason = `The turn exceeded the ${this.#options.turnTimeoutMs}ms timeout and was interrupted.`;
          continue;
        }
        if (active.queue.length > 0) {
          yield active.queue.shift() as NormalizedEvent;
          continue;
        }
        if (active.terminal !== null) {
          if (active.terminal === 'failed') {
            active.queue.push(ev('failed', redact(active.failedReason ?? 'The Codex turn failed.'), `failed:${active.turnId}`));
            yield active.queue.shift() as NormalizedEvent;
          }
          return;
        }
        await new Promise<void>((resolve) => { active.signal = resolve; });
        active.signal = null;
      }
    } finally {
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      if (active.terminal !== null && active.pending === null) this.#active.delete(sessionId);
    }
  }

  #wake(active: ActiveTurn): void {
    const signal = active.signal;
    active.signal = null;
    signal?.();
  }

  async #handleServerRequest(request: { id: number | string; method: string; params: unknown }): Promise<unknown> {
    const params = request.params as { threadId?: string; turnId?: string } | null;
    const threadId = params?.threadId;
    const active = threadId === undefined ? undefined : this.#active.get(threadId);
    const classified = classifyServerRequest(request, '', '') as ServerRequestClass;

    if (active === undefined || active.terminal !== null) {
      // No live turn here: refuse, so a stray request can never grant anything.
      throw new Error(`declined by adapter: ${request.method} with no active turn`);
    }

    if (classified.kind === 'unsupported') {
      active.queue.push(classified.event);
      this.#wake(active);
      throw new Error(`declined by adapter: unsupported operation ${request.method}`);
    }

    active.queue.push(classified.event);
    active.pending = {
      id: request.id,
      method: request.method,
      params: request.params,
      kind: classified.kind,
      questionId: classified.kind === 'question' ? classified.questionId : '',
      resolve: null,
    };
    this.#wake(active);
    return new Promise<unknown>((resolve) => {
      if (active.pending !== null) active.pending.resolve = resolve;
    });
  }

  #routeNotification(method: string, params: unknown): void {
    const record = params as Record<string, unknown>;
    const threadId = typeof record.threadId === 'string'
      ? record.threadId
      : (record.thread as { id?: string } | undefined)?.id;
    if (threadId === undefined) return;
    const active = this.#active.get(threadId);
    if (active === undefined) return;

    switch (method) {
      case 'turn/completed': {
        // The adapter may already have decided a terminal state (a timeout it
        // enforced, a disconnect). A later provider notification must not
        // downgrade that decision.
        if (active.terminal !== null) return;
        const turn = record.turn as { id: string; status: TurnStatus; error?: { message: string; additionalDetails?: string | null; codexErrorInfo?: unknown } | null };
        if (turn.id !== active.turnId) return;
        const key = `turn/completed:${turn.id}`;
        if (active.seen.has(key)) return;
        active.seen.add(key);
        if (turn.status === 'failed') {
          active.terminal = 'failed';
          active.failedReason = turn.error === undefined || turn.error === null ? 'The turn failed.' : turnErrorText(turn.error);
        } else if (turn.status === 'interrupted') {
          active.terminal = 'interrupted';
        } else {
          active.terminal = 'finished';
          active.queue.push(ev('finished', 'The Codex turn completed.', `finished:${turn.id}`));
        }
        this.#wake(active);
        return;
      }
      case 'error': {
        if (active.terminal !== null) return;
        const error = record.error as { message: string; additionalDetails?: string | null };
        if (record.turnId !== active.turnId) return;
        active.terminal = 'failed';
        active.failedReason = error === undefined ? 'The Codex turn errored.' : turnErrorText(error);
        this.#wake(active);
        return;
      }
      case 'item/completed': {
        const item = record.item as ThreadItem;
        if (record.turnId !== active.turnId) return;
        const key = `item/completed:${item.id}`;
        if (active.seen.has(key)) return;
        active.seen.add(key);
        const text = summarizeItem(item, active.agentMessageText.get(item.id) ?? '');
        if (text !== '') {
          active.queue.push(ev('output', text, `item:${item.id}`));
          this.#wake(active);
        }
        return;
      }
      case 'item/agentMessage/delta': {
        const itemId = String(record.itemId);
        const delta = String(record.delta ?? '');
        if (record.turnId !== active.turnId) return;
        const existing = active.agentMessageText.get(itemId) ?? '';
        if (existing.endsWith(delta) || existing === '') {
          if (existing === '') active.agentMessageText.set(itemId, delta);
          return;
        }
        active.agentMessageText.set(itemId, existing + delta);
        return;
      }
      case 'model/rerouted': {
        const reroute = record as { turnId: string; fromModel: string; toModel: string; reason: string };
        if (reroute.turnId !== active.turnId) return;
        active.queue.push(ev('output', `Codex rerouted the model from ${reroute.fromModel} to ${reroute.toModel} (${reroute.reason}); the plan's model is no longer exact.`, `reroute:${reroute.turnId}`));
        this.#wake(active);
        return;
      }
      case 'warning':
      case 'guardianWarning':
      case 'deprecationNotice': {
        const message = String(record.message ?? '');
        if (message === '') return;
        active.queue.push(ev('output', `Codex warning: ${redact(message)}`, `warning:${method}`));
        this.#wake(active);
        return;
      }
      default:
        return;
    }
  }

  /** A concise health probe for the command center's diagnostics panel. */
  async diagnostics(): Promise<{ ok: boolean; reason?: string; malformedEvents: number }> {
    try {
      const client = await this.#ensureClient();
      const verified = await this.verifyModel(this.#options.model);
      if (!verified.available) return { ok: false, reason: verified.reason ?? 'Model unavailable.', malformedEvents: client.malformedEvents };
      return { ok: true, malformedEvents: client.malformedEvents };
    } catch (error) {
      const diagnostic: CodexDiagnostic = classifyError(error);
      return { ok: false, reason: diagnostic.message, malformedEvents: this.#client?.malformedEvents ?? 0 };
    }
  }

  /** The malformed-event count since the client started, as a diagnostic. */
  malformedEventDiagnostic(): CodexDiagnostic | null {
    const count = this.#client?.malformedEvents ?? 0;
    return count > 0 ? malformedDiagnostic(count) : null;
  }

  async close(): Promise<void> {
    const client = this.#client;
    if (client === null) return;
    if (this.#ownsClient) client.close();
    this.#client = null;
    this.#active.clear();
  }
}

const NOTIFICATION_METHODS = [
  'turn/completed',
  'error',
  'item/completed',
  'item/agentMessage/delta',
  'model/rerouted',
  'warning',
  'guardianWarning',
  'deprecationNotice',
] as const;

export interface SessionTurn {
  id: string;
  status: TurnStatus;
  startedAt: number | null;
  completedAt: number | null;
  error: string | null;
  userMessages: string[];
  agentMessages: string[];
}

export interface SessionInspection {
  threadId: string;
  threadStatus: string;
  modelProvider: string;
  turns: SessionTurn[];
  lastAgentMessage: string | null;
}
