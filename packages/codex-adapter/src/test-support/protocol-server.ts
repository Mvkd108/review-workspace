import { readFileSync, writeFileSync } from 'node:fs';

/**
 * A scripted stand-in for `codex app-server` speaking the same newline-delimited
 * JSON-RPC protocol over stdio. It is the deterministic half of the protocol
 * tests: model discovery, exact model selection, thread/turn lifecycle,
 * permission and user-input server requests, reroutes, warnings, malformed
 * lines, disconnects, and durable thread state for restart tests.
 *
 * It is intentionally self-contained (Node built-ins only) so Node can run the
 * launcher directly with type stripping.
 */

export interface ScenarioModel {
  id: string;
  model?: string;
  displayName?: string;
  isDefault?: boolean;
  hidden?: boolean;
  supportedReasoningEfforts?: string[];
  defaultReasoningEffort?: string;
}

export type TurnStep =
  | { op: 'delta'; itemId: string; text: string }
  | { op: 'item'; itemId: string; type: string; text?: string; command?: string; exitCode?: number | null }
  | { op: 'permission'; method?: string; params: Record<string, unknown>; expectedDecision?: string }
  | { op: 'userInput'; question: { id: string; header?: string; question: string; isOther?: boolean; isSecret?: boolean }; expectedAnswer?: string }
  | { op: 'reroute'; from: string; to: string; reason: string }
  | { op: 'warning'; message: string }
  | { op: 'error'; message: string; additionalDetails?: string }
  | { op: 'malformed'; line: string }
  | { op: 'delay'; ms: number }
  | { op: 'complete'; status: 'completed' | 'failed' }
  | { op: 'exit' };

export interface RequestBehavior {
  method: string;
  respond: 'error' | 'ok' | 'delay-forever';
  error?: { code: number; message: string };
  ok?: unknown;
}

export interface ProtocolScenario {
  models: ScenarioModel[];
  onRequest?: RequestBehavior[];
  turn?: TurnStep[];
  /** Message-specific turn scripts, matched by substring; `turn` is the fallback. */
  turnScripts?: Array<{ matches: string; steps: TurnStep[] }>;
  /** Create the turn immediately but delay the turn/start response, for dispatch-window tests. */
  delayTurnStartResponseMs?: number;
  /** Raw non-JSON lines written right after initialize, to exercise tolerance. */
  malformedLines?: string[];
}

interface StoredTurn {
  id: string;
  status: string;
  startedAt: number | null;
  completedAt: number | null;
  error: { message: string; additionalDetails?: string | null } | null;
  items: unknown[];
  userMessages: string[];
}

interface StoredThread {
  id: string;
  cwd: string;
  model: string;
  turns: StoredTurn[];
}

interface DurableState {
  threads: Record<string, StoredThread>;
}

interface ServerRequest {
  id: number | string;
  method: string;
  params: unknown;
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}

interface TurnRun {
  threadId: string;
  turnId: string;
  steps: TurnStep[];
  index: number;
  paused: boolean;
  terminalEmitted: boolean;
}

/**
 * The protocol server logic over an injectable duplex. Wired to
 * `process.stdin`/`process.stdout` by the launcher, or to an in-process pair
 * by unit tests.
 */
export class CodexProtocolServer {
  readonly #scenario: ProtocolScenario;
  readonly #statePath: string | null;
  #state: DurableState;
  #threadCounter = 0;
  #turnCounter = 0;
  readonly #outstanding = new Map<string, ServerRequest>();
  #runningTurns = new Map<string, TurnRun>();
  #buffer = '';
  #requestsSeen = 0;
  onWrite: ((line: string | null) => void) | null = null;

  constructor(scenario: ProtocolScenario, statePath: string | null = null) {
    this.#scenario = scenario;
    this.#statePath = statePath;
    this.#state = this.#load(statePath);
  }

  /** Replays the persisted thread store (used to answer a fresh client). */
  #load(statePath: string | null): DurableState {
    if (statePath === null) return { threads: {} };
    try {
      const raw = readFileSync(statePath, 'utf8');
      return JSON.parse(raw) as DurableState;
    } catch {
      return { threads: {} };
    }
  }

  #save(): void {
    if (this.#statePath === null) return;
    writeFileSync(this.#statePath, JSON.stringify(this.#state, null, 2));
  }

  get requestsSeen(): number {
    return this.#requestsSeen;
  }

  write(line: unknown): void {
    this.onWrite?.(`${JSON.stringify(line)}\n`);
  }

  /** Feeds one chunk from the client. */
  consume(chunk: string): void {
    this.#buffer += chunk;
    let index: number;
    while ((index = this.#buffer.indexOf('\n')) >= 0) {
      const line = this.#buffer.slice(0, index).trim();
      this.#buffer = this.#buffer.slice(index + 1);
      if (line === '') continue;
      this.#handleLine(line);
    }
  }

  #handleLine(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return; // tolerate garbage on the client side of the wire
    }
    if (typeof message !== 'object' || message === null) return;
    const record = message as Record<string, unknown>;

    // A response to a server-initiated request.
    if (record.id !== undefined && record.method === undefined) {
      const pending = this.#outstanding.get(String(record.id));
      if (pending !== undefined) {
        this.#outstanding.delete(String(record.id));
        if (record.error !== undefined) pending.reject(record.error);
        else pending.resolve(record.result);
      }
      return;
    }

    if (typeof record.method !== 'string') return;
    const method = record.method;
    const params = record.params as Record<string, unknown> | undefined;
    const id = record.id;
    this.#requestsSeen += 1;

    const behavior = this.#scenario.onRequest?.find((entry) => entry.method === method);
    if (behavior !== undefined) {
      if (behavior.respond === 'error') {
        this.write({ id, error: behavior.error ?? { code: -32000, message: 'simulated failure' } });
        return;
      }
      if (behavior.respond === 'delay-forever') return;
      this.write({ id, result: behavior.ok });
      return;
    }

    switch (method) {
      case 'initialize':
        this.write({
          id,
          result: {
            userAgent: 'protocol-test-server/0.1.0',
            codexHome: 'C:\\protocol\\test',
            platformFamily: 'windows',
            platformOs: 'windows',
          },
        });
        // Malformed traffic arrives after initialize, mirroring the real server.
        for (const malformed of this.#scenario.malformedLines ?? []) {
          this.onWrite?.(`${malformed}\n`);
        }
        return;
      case 'initialized':
        return;
      case 'model/list': {
        const data = (this.#scenario.models ?? []).map((model) => ({
          id: model.id,
          model: model.model ?? model.id,
          upgrade: null,
          upgradeInfo: null,
          availabilityNux: null,
          displayName: model.displayName ?? model.id,
          description: '',
          hidden: model.hidden ?? false,
          supportedReasoningEfforts: (model.supportedReasoningEfforts ?? ['low', 'medium', 'high']).map((effort) => ({ reasoningEffort: effort, description: effort })),
          defaultReasoningEffort: model.defaultReasoningEffort ?? 'medium',
          inputModalities: [],
          supportsPersonality: false,
          additionalSpeedTiers: [],
          isDefault: model.isDefault ?? false,
        }));
        this.write({ id, result: { data, nextCursor: null } });
        return;
      }
      case 'thread/start': {
        this.#threadCounter += 1;
        const threadId = params?.model === undefined
          ? `thread-${this.#threadCounter}`
          : `thread-${this.#threadCounter}`;
        const model = String(params?.model ?? '');
        this.#state.threads[threadId] = {
          id: threadId,
          cwd: String(params?.cwd ?? ''),
          model,
          turns: [],
        };
        this.#save();
        this.write({
          id,
          result: {
            thread: this.#threadRecord(threadId),
            model,
            modelProvider: 'openai',
            serviceTier: null,
            cwd: String(params?.cwd ?? ''),
            instructionSources: [],
            approvalPolicy: 'untrusted',
            approvalsReviewer: 'user',
            sandbox: { mode: 'workspace-write', additionalPermissions: null, fullAccess: false },
            permissionProfile: null,
            reasoningEffort: null,
          },
        });
        return;
      }
      case 'thread/resume': {
        const threadId = String(params?.threadId ?? '');
        const thread = this.#state.threads[threadId];
        if (thread === undefined) {
          this.write({ id, error: { code: -32602, message: `no thread ${threadId}` } });
          return;
        }
        this.write({
          id,
          result: {
            thread: this.#threadRecord(threadId),
            model: thread.model,
            modelProvider: 'openai',
            serviceTier: null,
            cwd: thread.cwd,
            instructionSources: [],
            approvalPolicy: 'untrusted',
            approvalsReviewer: 'user',
            sandbox: { mode: 'workspace-write', additionalPermissions: null, fullAccess: false },
            permissionProfile: null,
            reasoningEffort: null,
          },
        });
        return;
      }
      case 'thread/read': {
        const threadId = String(params?.threadId ?? '');
        const thread = this.#state.threads[threadId];
        if (thread === undefined) {
          this.write({ id, error: { code: -32602, message: `no thread ${threadId}` } });
          return;
        }
        this.write({ id, result: { thread: this.#threadRecord(threadId) } });
        return;
      }
      case 'turn/start': {
        const threadId = String(params?.threadId ?? '');
        const thread = this.#state.threads[threadId];
        if (thread === undefined) {
          this.write({ id, error: { code: -32602, message: `no thread ${threadId}` } });
          return;
        }
        const input = params?.input as Array<{ type: string; text?: string }> | undefined;
        const message = input?.find((part) => part.type === 'text')?.text ?? '';
        this.#turnCounter += 1;
        const turnId = `turn-${this.#turnCounter}`;
        const userItem = { type: 'userMessage', id: `user-${this.#turnCounter}`, content: [{ type: 'text', text: message, text_elements: [] }] };
        thread.turns.push({
          id: turnId,
          status: 'inProgress',
          startedAt: Math.floor(Date.now() / 1000),
          completedAt: null,
          error: null,
          items: [userItem],
          userMessages: message === '' ? [] : [message],
        });
        this.#save();
        const steps = this.#scenario.turnScripts?.find((entry) => message.includes(entry.matches))?.steps ?? this.#scenario.turn ?? [];
        const respond = () => {
          this.write({
            id,
            result: {
              turn: {
                id: turnId,
                items: [],
                status: 'inProgress',
                error: null,
                startedAt: Math.floor(Date.now() / 1000),
                completedAt: null,
                durationMs: null,
              },
            },
          });
        };
        const delay = this.#scenario.delayTurnStartResponseMs ?? 0;
        if (delay > 0) setTimeout(() => { respond(); this.#runTurn(threadId, turnId, steps); }, delay);
        else { respond(); this.#runTurn(threadId, turnId, steps); }
        return;
      }
      case 'turn/interrupt': {
        const threadId = String(params?.threadId ?? '');
        const turnId = String(params?.turnId ?? '');
        const run = this.#runningTurns.get(turnId);
        if (run !== undefined) run.paused = true;
        this.#markTurn(threadId, turnId, 'interrupted');
        this.write({ id, result: {} });
        return;
      }
      default:
        this.write({ id, error: { code: -32601, message: `method not found: ${method}` } });
        return;
    }
  }

  #threadRecord(threadId: string): unknown {
    const thread = this.#state.threads[threadId];
    if (thread === undefined) return null;
    return {
      id: thread.id,
      forkedFromId: null,
      preview: thread.turns[0]?.userMessages[0] ?? '',
      ephemeral: false,
      modelProvider: 'openai',
      createdAt: Math.floor(Date.now() / 1000),
      updatedAt: Math.floor(Date.now() / 1000),
      status: { type: 'idle' },
      path: null,
      cwd: thread.cwd,
      cliVersion: '0.125.0',
      source: 'app-server',
      agentNickname: null,
      agentRole: null,
      gitInfo: null,
      name: null,
      turns: thread.turns.map((turn) => ({
        id: turn.id,
        items: turn.items,
        status: turn.status,
        error: turn.error,
        startedAt: turn.startedAt,
        completedAt: turn.completedAt,
        durationMs: turn.completedAt === null ? null : (turn.completedAt - (turn.startedAt ?? turn.completedAt)) * 1000,
      })),
    };
  }

  #markTurn(threadId: string, turnId: string, status: string, error: { message: string; additionalDetails?: string | null } | null = null): void {
    const thread = this.#state.threads[threadId];
    const turn = thread?.turns.find((candidate) => candidate.id === turnId);
    if (turn === undefined) return;
    const run = this.#runningTurns.get(turnId);
    if (run !== undefined) run.terminalEmitted = true;
    turn.status = status;
    turn.completedAt = Math.floor(Date.now() / 1000);
    turn.error = error;
    this.#save();
    this.write({
      method: 'turn/completed',
      params: {
        threadId,
        turn: {
          id: turnId,
          items: [],
          status,
          error,
          startedAt: turn.startedAt,
          completedAt: turn.completedAt,
          durationMs: null,
        },
      },
    });
    this.#runningTurns.delete(turnId);
  }

  async #runTurn(threadId: string, turnId: string, steps: TurnStep[]): Promise<void> {
    const run: TurnRun = { threadId, turnId, steps, index: 0, paused: false, terminalEmitted: false };
    this.#runningTurns.set(turnId, run);
    const thread = this.#state.threads[threadId];
    try {
      for (let index = 0; index < steps.length; index += 1) {
        run.index = index;
        const step = steps[index]!;
        if (run.paused) {
          // Wait for an interrupt-triggered completion.
          return;
        }
        switch (step.op) {
          case 'delay':
            await new Promise((resolve) => setTimeout(resolve, step.ms));
            break;
          case 'delta': {
            const item = thread?.turns.find((candidate) => candidate.id === turnId)?.items
              .find((candidate) => (candidate as { id: string }).id === step.itemId && (candidate as { type: string }).type === 'agentMessage');
            if (item === undefined) {
              thread?.turns.find((candidate) => candidate.id === turnId)?.items.push({
                type: 'agentMessage', id: step.itemId, text: '', phase: null, memoryCitation: null,
              });
            }
            this.write({
              method: 'item/agentMessage/delta',
              params: { threadId, turnId, itemId: step.itemId, delta: step.text },
            });
            break;
          }
          case 'item': {
            const items = thread?.turns.find((candidate) => candidate.id === turnId)?.items;
            const item = items?.find((candidate) => (candidate as { id: string }).id === step.itemId && (candidate as { type: string }).type === step.type);
            if (item === undefined) {
              items?.push({
                id: step.itemId,
                type: step.type,
                ...(step.type === 'agentMessage' ? { text: step.text ?? '', phase: null, memoryCitation: null } : {}),
                ...(step.type === 'commandExecution' ? { command: step.command ?? '', cwd: 'C:\\work', processId: null, source: 'turn', status: step.exitCode === null ? 'completed' : step.exitCode === 0 ? 'completed' : 'failed', commandActions: [], aggregatedOutput: null, exitCode: step.exitCode ?? 0, durationMs: null } : {}),
              });
            } else {
              const asMessage = item as { text?: string };
              if (step.type === 'agentMessage' && asMessage.text !== undefined) asMessage.text = step.text ?? asMessage.text;
            }
            this.write({ method: 'item/completed', params: { threadId, turnId, item: item ?? { id: step.itemId, type: step.type } } });
            break;
          }
          case 'permission': {
            const requestId = `req-${turnId}-${index}`;
            const params = {
              threadId,
              turnId,
              itemId: `item-${index}`,
              ...step.params,
            };
            this.write({ method: step.method ?? 'item/commandExecution/requestApproval', id: requestId, params });
            // A declined or errored response (e.g. an unsupported tool call)
            // resolves or rejects, and the turn continues either way.
            const response = await this.#awaitResponse(requestId).catch((error) => error);
            if (step.expectedDecision !== undefined && step.expectedDecision !== '') {
              const decision = (response as { decision?: string }).decision;
              if (decision !== undefined && decision !== step.expectedDecision) {
                throw new Error(`expected decision ${step.expectedDecision}, got ${String(decision)}`);
              }
            }
            break;
          }
          case 'userInput': {
            const requestId = `req-${turnId}-${index}`;
            this.write({
              method: 'item/tool/requestUserInput',
              id: requestId,
              params: {
                threadId,
                turnId,
                itemId: `item-${index}`,
                questions: [{ id: step.question.id, header: step.question.header ?? '', question: step.question.question, isOther: step.question.isOther ?? false, isSecret: step.question.isSecret ?? false, options: null }],
              },
            });
            const response = await this.#awaitResponse(requestId);
            if (step.expectedAnswer !== undefined && step.expectedAnswer !== '') {
              const answers = (response as { answers?: Record<string, { answers: string[] }> }).answers;
              const got = answers?.[step.question.id]?.answers?.[0] ?? '';
              if (got !== step.expectedAnswer) {
                throw new Error(`expected answer ${step.expectedAnswer}, got ${got}`);
              }
            }
            break;
          }
          case 'reroute':
            this.write({
              method: 'model/rerouted',
              params: { threadId, turnId, fromModel: step.from, toModel: step.to, reason: step.reason },
            });
            break;
          case 'warning':
            this.write({ method: 'warning', params: { threadId, message: step.message } });
            break;
          case 'error':
            this.write({
              method: 'error',
              params: { threadId, turnId, error: { message: step.message, additionalDetails: step.additionalDetails ?? null, codexErrorInfo: null }, willRetry: false },
            });
            this.#markTurn(threadId, turnId, 'failed', { message: step.message, additionalDetails: step.additionalDetails ?? null });
            return;
          case 'malformed':
            this.onWrite?.(`${step.line}\n`);
            break;
          case 'complete':
            this.#markTurn(threadId, turnId, step.status === 'completed' ? 'completed' : 'failed', step.status === 'failed' ? { message: 'simulated turn failure' } : null);
            break;
          case 'exit':
            this.onWrite?.(null);
            return;
        }
      }
      if (!run.terminalEmitted) this.#markTurn(threadId, turnId, 'completed');
    } catch (error) {
      if (!run.terminalEmitted) this.#markTurn(threadId, turnId, 'failed', { message: error instanceof Error ? error.message : String(error) });
    }
  }

  #awaitResponse(requestId: string): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      this.#outstanding.set(requestId, { id: requestId, method: '', params: null, resolve, reject });
    });
  }
}

/** Wires the server to this process's stdio (used by the launcher). */
export function serveMain(scenarioPath: string, statePath: string | null): void {
  const raw = readFileSync(scenarioPath, 'utf8');
  const scenario = JSON.parse(raw) as ProtocolScenario;
  const server = new CodexProtocolServer(scenario, statePath);
  server.onWrite = (line) => {
    if (line === null) {
      if (!process.stdout.destroyed) process.stdout.end();
      setTimeout(() => process.exit(0), 20);
      return;
    }
    if (process.stdout.destroyed) return;
    process.stdout.write(line);
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => server.consume(chunk));
}
