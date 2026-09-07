import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import type { AgentCapabilities, NormalizedEvent } from '@review-workspace/conductor-schema';
import type { AgentAdapter, DeclaredCapabilities } from '@review-workspace/conductor-core';
import {
  createSessionIdentity, decideRestartFromIdentity, FileSessionStore, InMemorySessionStore,
  parseSessionIdentity, serializeSessionIdentity, type SessionIdentity, type SessionRestartDecision,
  type SessionStore,
} from '@review-workspace/conductor-core';

/**
 * Claude Code adapter, driving the documented headless surface
 * `claude -p --output-format stream-json [--resume <id>] [--model <name>] --cwd <dir>`.
 * No chat UI is automated.
 *
 * Session identity is durable, not in-memory. `createSession` returns a
 * serialized `SessionIdentity` whose `opId` is the durable handle the conductor
 * run store persists and whose `vendorSessionId` is resolved from the first
 * `system/init` event and persisted to a `SessionStore`. A fresh adapter
 * instance over the same store resumes the same provider session with
 * `--resume <vendorSessionId>` and the exact persisted worktree and model —
 * never `process.cwd()` and never a new session for an unknown handle.
 *
 * The CLI is not installed on this machine, so this adapter is proven by
 * protocol simulation against the documented NDJSON event format; session
 * resume and restart reconciliation are therefore declared unsupported and
 * never advertised as proven.
 */

export interface ClaudeAdapterOptions {
  id: string;
  model?: string;
  /** `claude` executable; defaults to PATH resolution. */
  claudeExecutable?: string;
  /** Permission mode for headless runs; `acceptEdits` is the safe default. */
  permissionMode?: 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions';
  spawn?: (command: string, args: readonly string[]) => ChildProcess;
  onStderr?: (text: string) => void;
  /** Directory for the durable session store; required for restart durability. */
  sessionStoreDir?: string;
  /** Injectable store; defaults to a file store on `sessionStoreDir`, else in-memory (simulation only). */
  sessionStore?: SessionStore;
  /** Provider capability/version snapshot recorded on each identity. */
  capabilityVersion?: string;
}

const CAPABILITIES: AgentCapabilities = {
  canCreateSession: true,
  canResumeSession: true,
  canForkSession: false,
  canStream: true,
  canCancel: true,
  handlesPermissions: false,
  runtime: 'cloud',
  auth: 'subscription',
  // The claude CLI is not installed here, so no dispatch has been proven to
  // survive a host restart, and headless -p mode applies configured permission
  // rules instead of asking the operator.
  restartSafe: false,
  operatorQuestions: false,
};

const now = (): string => new Date().toISOString();

function ev(kind: NormalizedEvent['kind'], text: string, salt: string): NormalizedEvent {
  return { id: `claude:${salt}`, runId: '', stepId: '', at: now(), kind, text };
}

interface ActiveRun {
  identity: SessionIdentity;
  queue: NormalizedEvent[];
  terminal: 'finished' | 'failed' | 'interrupted' | null;
  failedReason: string | null;
  signal: (() => void) | null;
}

export class ClaudeAdapter implements AgentAdapter {
  readonly id: string;
  readonly #options: ClaudeAdapterOptions;
  readonly #store: SessionStore;
  /** opId -> in-flight child, so cancellation targets the original session. */
  readonly #running = new Map<string, ChildProcess>();
  /** opId -> active in-process run state. */
  readonly #sessions = new Map<string, ActiveRun>();

  constructor(options: ClaudeAdapterOptions) {
    this.id = options.id;
    this.#options = {
      permissionMode: 'acceptEdits',
      ...options,
    };
    this.#store = options.sessionStore
      ?? (options.sessionStoreDir === undefined ? new InMemorySessionStore() : new FileSessionStore(options.sessionStoreDir));
  }

  capabilities(): AgentCapabilities {
    return CAPABILITIES;
  }

  /** The full twelve-point checklist with absences declared, never hidden. */
  declaredCapabilities(): DeclaredCapabilities {
    return [
      { point: 'dynamic-model-discovery', supported: false, reason: 'The claude CLI has no documented model-list command; model ids are documented per provider.' },
      { point: 'exact-model-selection', supported: true, reason: '--model pins the exact model id.' },
      { point: 'session-start', supported: true, reason: 'claude -p creates a session; the identity is persisted to the session store.' },
      { point: 'session-resume-inspection', supported: false, reason: 'The claude CLI is not installed on this machine, so --resume has no executable path that has been proven. The durable identity + --resume path is implemented and protocol-simulated only.' },
      { point: 'prompt-dispatch', supported: true },
      { point: 'streaming-events', supported: true, reason: '--output-format stream-json emits events as they stream.' },
      { point: 'permission-input-requests', supported: false, reason: 'Headless -p mode handles permissions via --permission-mode; interactive prompts are not emitted, so operator-question continuation is unavailable.' },
      { point: 'cancellation', supported: true, reason: 'Terminating the run process interrupts the turn; the child is tracked by the durable operation id.' },
      { point: 'health-diagnostics', supported: true, reason: 'claude --version presence and exit codes.' },
      { point: 'restart-reconciliation', supported: false, reason: 'No real restart has been verified and the CLI is not installed. The durable identity path is protocol-simulated only, never advertised as proven.' },
      { point: 'stable-error-mapping', supported: true },
      { point: 'capability-reporting', supported: true },
    ];
  }

  async createSession(options: { cwd: string }): Promise<{ sessionId: string }> {
    if (typeof options.cwd !== 'string' || options.cwd === '') {
      // The exact assigned worktree is a required input. Falling back to
      // process.cwd() here would misroute the session, so it is refused.
      throw new Error('Claude createSession requires an exact project/worktree path; refusing to guess one.');
    }
    const identity = createSessionIdentity({
      kind: 'claude',
      opId: `claude-op-${Math.random().toString(36).slice(2, 10)}`,
      provider: 'anthropic',
      model: this.#options.model ?? '',
      cwd: options.cwd,
      capabilityVersion: this.#options.capabilityVersion ?? 'claude-cli-unknown',
    });
    this.#store.save(identity);
    return { sessionId: serializeSessionIdentity(identity) };
  }

  /**
   * Loads the durable identity for a persisted session id. Malformed tokens,
   * foreign kinds, and unknown op ids all fail safely: they are never treated
   * as a new provider session.
   */
  #resolve(token: string, operation: string): SessionIdentity {
    const parsed = parseSessionIdentity(token);
    if (parsed === null) {
      throw new Error(`Claude ${operation} received a session id that is not a claude session identity; refusing to guess.`);
    }
    if (parsed.kind !== 'claude') {
      throw new Error(`Claude ${operation} received a ${parsed.kind} session identity; provider/session mismatch, refusing to use it.`);
    }
    const durable = this.#store.load(parsed.opId);
    if (durable === null) {
      throw new Error(`Claude ${operation} found no durable session for ${parsed.opId}; the run must be surfaced for a decision, not resumed silently.`);
    }
    if (durable.kind !== 'claude') {
      throw new Error(`Claude ${operation} found a ${durable.kind} session in the store for ${parsed.opId}; provider/session mismatch, refusing to use it.`);
    }
    return durable;
  }

  #persist(identity: SessionIdentity): SessionIdentity {
    const updated: SessionIdentity = { ...identity, lastObservedAt: now() };
    this.#store.save(updated);
    return updated;
  }

  async resumeSession(sessionId: string): Promise<void> {
    // Validates identity, kind, and durable presence without sending anything.
    this.#resolve(sessionId, 'resumeSession');
  }

  async *send(sessionId: string, message: string): AsyncGenerator<NormalizedEvent> {
    const identity = this.#resolve(sessionId, 'send');
    if (identity.cwd === '') {
      throw new Error(`Claude send for ${identity.opId} has no recorded worktree; refusing to use process.cwd().`);
    }
    let run = this.#sessions.get(identity.opId);
    if (run !== undefined && run.terminal !== null) {
      run = undefined;
      this.#sessions.delete(identity.opId);
    }
    if (run === undefined) {
      run = { identity, queue: [], terminal: null, failedReason: null, signal: null };
      this.#sessions.set(identity.opId, run);
    }
    yield* this.#runClaude(run, message);
  }

  async *#runClaude(run: ActiveRun, message: string): AsyncGenerator<NormalizedEvent> {
    let identity = run.identity;
    const resumeId = identity.vendorSessionId ?? undefined;
    const args = ['-p', message, '--output-format', 'stream-json', '--permission-mode', this.#options.permissionMode ?? 'acceptEdits'];
    if (identity.model !== '') args.push('--model', identity.model);
    if (resumeId !== undefined) args.push('--resume', resumeId);
    args.push('--cwd', identity.cwd);

    // Dispatch state is durable before the process starts, so a crash right
    // after this leaves a provably-unacknowledged dispatch rather than silence.
    identity = this.#persist({ ...identity, dispatchState: 'sent' });
    run.identity = identity;

    const child = this.#options.spawn?.(this.#options.claudeExecutable ?? 'claude', args)
      ?? nodeSpawn(this.#options.claudeExecutable ?? 'claude', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.#running.set(identity.opId, child);
    try {
      for await (const line of readLines(child, this.#options.onStderr ?? ((text) => process.stderr.write(text)))) {
        const event = this.#parseEvent(line, run);
        if (event === null) continue;
        identity = run.identity;
        if (event.kind === 'started') {
          if (identity.vendorSessionId === null && event.text !== undefined && event.text !== '') {
            identity = this.#persist({ ...identity, vendorSessionId: event.text, dispatchState: 'delivered' });
            run.identity = identity;
          }
          continue;
        }
        if (event.kind === 'failed') {
          run.terminal = 'failed';
          run.failedReason = event.text ?? 'The claude run failed.';
          identity = this.#persist({ ...identity, dispatchState: 'failed' });
          run.identity = identity;
          run.queue.push(event);
          break;
        }
        if (event.kind === 'finished') {
          run.terminal = 'finished';
          identity = this.#persist({ ...identity, dispatchState: 'finished' });
          run.identity = identity;
          run.queue.push(event);
          break;
        }
        run.queue.push(event);
      }
    } finally {
      this.#running.delete(identity.opId);
      // The process left without a terminal event (killed, or the stream
      // closed): an interrupted turn, never a finished one. The durable
      // dispatch state stays whatever the provider acknowledged.
      if (run.terminal === null) run.terminal = 'interrupted';
      this.#store.save(identity);
    }
    for await (const event of this.#drain(run)) yield event;
  }

  #parseEvent(line: string, run: ActiveRun): NormalizedEvent | null {
    let message: unknown;
    try { message = JSON.parse(line); } catch { return null; }
    if (typeof message !== 'object' || message === null) return null;
    const record = message as Record<string, unknown>;
    const type = String(record.type ?? '');
    const subtype = record.subtype === undefined ? undefined : String(record.subtype);
    if (type === 'system' && subtype === 'init') {
      const sessionId = (record.session_id as string | undefined) ?? '';
      return ev('started', sessionId, 'init');
    }
    if (type === 'assistant') {
      const content = (record.message as { content?: Array<{ type?: string; text?: string }> } | undefined)?.content;
      const text = content?.map((part) => part.text ?? '').filter((part) => part !== '').join('\n') ?? '';
      if (text !== '') return ev('output', text.slice(0, 4000), `assistant:${text.length}`);
    }
    if (type === 'result') {
      const result = record.result === undefined ? '' : String(record.result);
      const isError = record.is_error === true || (subtype ?? '').startsWith('error');
      if (isError) return ev('failed', result.slice(0, 1000), 'error');
      return ev('finished', 'The claude run completed.', 'done');
    }
    return null;
  }

  async *#drain(run: ActiveRun): AsyncGenerator<NormalizedEvent> {
    while (true) {
      if (run.queue.length > 0) { yield run.queue.shift() as NormalizedEvent; continue; }
      if (run.terminal !== null) return;
      await new Promise<void>((resolve) => { run.signal = resolve; });
      run.signal = null;
    }
  }

  async cancel(sessionId: string): Promise<void> {
    const identity = this.#resolve(sessionId, 'cancel');
    const child = this.#running.get(identity.opId);
    if (child !== undefined) {
      child.kill('SIGINT');
      this.#running.delete(identity.opId);
    }
  }

  /**
   * Reads the durable identity for a session id, so a fresh adapter instance
   * can tell what a restart may safely do. Provider-side inspection would need
   * the persisted transcript surface, which the absent CLI cannot serve, so the
   * decision is the durable adapter record.
   */
  inspectSession(sessionId: string): SessionIdentity {
    return this.#resolve(sessionId, 'inspectSession');
  }

  /** Whether the durable record shows the provider acknowledged the session. */
  async hasDelivered(sessionId: string): Promise<boolean> {
    const identity = this.#resolve(sessionId, 'hasDelivered');
    return identity.dispatchState === 'delivered' || identity.dispatchState === 'finished';
  }

  /** What a restart may safely do with this session, decided from durable state. */
  async decideRestart(sessionId: string, message: string): Promise<SessionRestartDecision> {
    const identity = this.#resolve(sessionId, 'decideRestart');
    return decideRestartFromIdentity(identity, message);
  }

  async close(): Promise<void> {
    for (const child of this.#running.values()) child.kill();
    this.#running.clear();
    this.#sessions.clear();
  }
}

async function* readLines(child: ChildProcess, onStderr: (text: string) => void): AsyncGenerator<string> {
  child.stderr?.on('data', (chunk: Buffer) => onStderr(chunk.toString('utf8')));
  const stdout = child.stdout;
  if (stdout === null) return;
  let buffer = '';
  for await (const chunk of stdout) {
    buffer += chunk.toString('utf8');
    let index: number;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line !== '') yield line;
    }
  }
  if (buffer.trim() !== '') yield buffer.trim();
}
