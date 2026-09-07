import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import type { AgentCapabilities, AgentEntry, NormalizedEvent } from '@review-workspace/conductor-schema';
import type { AgentAdapter, DeclaredCapabilities } from '@review-workspace/conductor-core';
import {
  createSessionIdentity, decideRestartFromIdentity, FileSessionStore, InMemorySessionStore,
  parseSessionIdentity, serializeSessionIdentity, type SessionIdentity, type SessionRestartDecision,
  type SessionStore,
} from '@review-workspace/conductor-core';

/**
 * OpenCode adapter, driving the documented headless surface
 * `opencode run --format json --model <provider/model> --dir <cwd> [--session <id>]`.
 * No chat UI is automated.
 *
 * Session identity is durable, not in-memory. `createSession` returns a
 * serialized `SessionIdentity` (versioned JSON) whose `opId` is the durable
 * handle the conductor run store persists and whose `vendorSessionId` is
 * resolved from the first `session.created` event and persisted to a
 * `SessionStore`. A fresh adapter instance over the same store resumes the same
 * provider session with `--session <vendorSessionId>` and the exact persisted
 * worktree and model — never `process.cwd()` and never a new session for an
 * unknown handle.
 *
 * Real runs are blocked on this machine by an opencode 1.15.3 `run` regression
 * ("Session not found" for both fresh and resumed sessions, reproduced and
 * recorded). The adapter is proven by protocol simulation against the
 * documented JSON event format; session resume and restart reconciliation are
 * therefore declared unsupported for the installed version and never advertised
 * as proven.
 */

export interface OpenCodeAdapterOptions {
  id: string;
  /** `provider/model`, e.g. `opencode/gpt-5-codex`. */
  model?: string;
  opencodeExecutable?: string;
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
  auth: 'api-key',
  // The installed opencode 1.15.3 cannot prove a dispatch survived a host
  // restart (resume is broken by the `run` regression), and headless run mode
  // applies configured permission rules instead of asking the operator.
  restartSafe: false,
  operatorQuestions: false,
};

const now = (): string => new Date().toISOString();

function ev(kind: NormalizedEvent['kind'], text: string, salt: string): NormalizedEvent {
  return { id: `opencode:${salt}`, runId: '', stepId: '', at: now(), kind, text };
}

interface ActiveRun {
  identity: SessionIdentity;
  queue: NormalizedEvent[];
  terminal: 'finished' | 'failed' | 'interrupted' | null;
  failedReason: string | null;
  signal: (() => void) | null;
}

export class OpenCodeAdapter implements AgentAdapter {
  readonly id: string;
  readonly #options: OpenCodeAdapterOptions;
  readonly #store: SessionStore;
  /** opId -> in-flight child, so cancellation targets the original session. */
  readonly #running = new Map<string, ChildProcess>();
  /** opId -> active in-process run state. */
  readonly #sessions = new Map<string, ActiveRun>();

  constructor(options: OpenCodeAdapterOptions) {
    this.id = options.id;
    this.#options = { ...options };
    this.#store = options.sessionStore
      ?? (options.sessionStoreDir === undefined ? new InMemorySessionStore() : new FileSessionStore(options.sessionStoreDir));
  }

  capabilities(): AgentCapabilities {
    return CAPABILITIES;
  }

  declaredCapabilities(): DeclaredCapabilities {
    return [
      { point: 'dynamic-model-discovery', supported: true, reason: 'opencode models lists provider/model pairs.' },
      { point: 'exact-model-selection', supported: true, reason: '--model <provider/model> pins the exact model id.' },
      { point: 'session-start', supported: true, reason: 'run --format json creates a session; the identity is persisted to the session store.' },
      { point: 'session-resume-inspection', supported: false, reason: 'The installed opencode 1.15.3 `run --session` fails with "Session not found" for resumed sessions (reproduced). The durable identity + --session path is implemented and protocol-simulated, but it is not reliable or verified with this version, so it is not declared supported.' },
      { point: 'prompt-dispatch', supported: true },
      { point: 'streaming-events', supported: true, reason: '--format json emits message parts as they stream.' },
      { point: 'permission-input-requests', supported: false, reason: 'Headless run mode applies the configured permission rules; interactive prompts are not emitted, so operator-question continuation is unavailable.' },
      { point: 'cancellation', supported: true, reason: 'Terminating the run process interrupts the turn; the child is tracked by the durable operation id.' },
      { point: 'health-diagnostics', supported: true, reason: 'opencode providers list and models exit status.' },
      { point: 'restart-reconciliation', supported: false, reason: 'Reconciliation depends on proving what a provider session contains; with the 1.15.3 resume regression that cannot be relied on and no real restart has been verified. The durable identity path is protocol-simulated only, never advertised as proven.' },
      { point: 'stable-error-mapping', supported: true },
      { point: 'capability-reporting', supported: true },
    ];
  }

  async discover(): Promise<{ models: string[]; entries: AgentEntry[] }> {
    const out = spawnSync(this.#options.opencodeExecutable ?? 'opencode', ['models'], { encoding: 'utf8' });
    if (out.status !== 0) return { models: [], entries: [] };
    const models = out.stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.includes('/') && !line.startsWith('─'));
    const entries: AgentEntry[] = models.map((model) => ({
      id: `opencode:${model.replace('/', '-')}`,
      displayName: model,
      provider: 'opencode',
      model,
      capabilities: CAPABILITIES,
      roles: ['prompter', 'reviewer', 'executor', 'controller'],
    }));
    return { models, entries };
  }

  async health(): Promise<{ ok: boolean; reason?: string }> {
    const out = spawnSync(this.#options.opencodeExecutable ?? 'opencode', ['providers', 'list'], { encoding: 'utf8' });
    if (out.status !== 0) return { ok: false, reason: out.stderr.trim() || `opencode exited ${out.status}` };
    return { ok: true };
  }

  async createSession(options: { cwd: string }): Promise<{ sessionId: string }> {
    if (typeof options.cwd !== 'string' || options.cwd === '') {
      // The exact assigned worktree is a required input. Falling back to
      // process.cwd() here would misroute the session, so it is refused.
      throw new Error('OpenCode createSession requires an exact project/worktree path; refusing to guess one.');
    }
    const identity = createSessionIdentity({
      kind: 'opencode',
      opId: `opencode-op-${Math.random().toString(36).slice(2, 10)}`,
      provider: 'opencode',
      model: this.#options.model ?? '',
      cwd: options.cwd,
      capabilityVersion: this.#options.capabilityVersion ?? 'opencode-unknown',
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
      throw new Error(`OpenCode ${operation} received a session id that is not an opencode session identity; refusing to guess.`);
    }
    if (parsed.kind !== 'opencode') {
      throw new Error(`OpenCode ${operation} received a ${parsed.kind} session identity; provider/session mismatch, refusing to use it.`);
    }
    const durable = this.#store.load(parsed.opId);
    if (durable === null) {
      throw new Error(`OpenCode ${operation} found no durable session for ${parsed.opId}; the run must be surfaced for a decision, not resumed silently.`);
    }
    if (durable.kind !== 'opencode') {
      throw new Error(`OpenCode ${operation} found a ${durable.kind} session in the store for ${parsed.opId}; provider/session mismatch, refusing to use it.`);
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
      throw new Error(`OpenCode send for ${identity.opId} has no recorded worktree; refusing to use process.cwd().`);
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
    yield* this.#runOpenCode(run, message);
  }

  async *#runOpenCode(run: ActiveRun, message: string): AsyncGenerator<NormalizedEvent> {
    let identity = run.identity;
    const args = ['run', '--format', 'json'];
    if (identity.model !== '') args.push('--model', identity.model);
    args.push('--dir', identity.cwd);
    if (identity.vendorSessionId !== null) args.push('--session', identity.vendorSessionId);
    args.push(message);

    // Dispatch state is durable before the process starts, so a crash right
    // after this leaves a provably-unacknowledged dispatch rather than silence.
    identity = this.#persist({ ...identity, dispatchState: 'sent' });
    run.identity = identity;

    const child = this.#options.spawn?.(this.#options.opencodeExecutable ?? 'opencode', args)
      ?? nodeSpawn(this.#options.opencodeExecutable ?? 'opencode', args, { stdio: ['pipe', 'pipe', 'pipe'] });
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
          run.failedReason = event.text ?? 'The opencode run failed.';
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
    if (type === 'session.created') {
      const sessionId = (record.sessionID as string | undefined) ?? '';
      return ev('started', sessionId, 'session-created');
    }
    if (type === 'message.part.updated') {
      const part = record.part as { type?: string; text?: string } | undefined;
      const text = part?.type === 'text' ? (part.text ?? '') : '';
      if (text !== '') return ev('output', text.slice(0, 4000), `part:${text.length}`);
    }
    if (type === 'message.updated') {
      const messageRecord = record.message as { role?: string; content?: Array<{ type?: string; text?: string }> } | undefined;
      if (messageRecord?.role === 'assistant') {
        const text = messageRecord.content?.map((part) => part.text ?? '').filter((part) => part !== '').join('\n') ?? '';
        if (text !== '') return ev('output', text.slice(0, 4000), `assistant:${text.length}`);
      }
    }
    if (type === 'done') return ev('finished', 'The opencode turn completed.', 'done');
    if (type === 'error') {
      const error = record.error as { message?: string } | undefined;
      return ev('failed', (error?.message ?? 'opencode reported an error.').slice(0, 1000), 'error');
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
   * can tell what a restart may safely do. Provider-side inspection needs the
   * `opencode session export` surface, which the installed 1.15.3 cannot be
   * trusted to serve, so the decision is the durable adapter record.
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
