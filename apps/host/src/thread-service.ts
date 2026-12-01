import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type {
  AgentSession,
  RuntimeMode,
  Thread,
  ThreadCreateInput,
  ThreadDetail,
  ThreadItem,
  ThreadStreamEvent,
  TurnInput,
  TurnOutcome,
  WorkUnit,
} from '@review-workspace/schema';
import type { ProviderAdapter, ProviderRegistry } from './providers/index.js';
import type { WorkspaceStore } from './store.js';

const RUNTIME_MODES: readonly RuntimeMode[] = ['plan', 'auto-accept-edits', 'auto', 'full-access'];
/** New threads edit files but keep the provider's own command review. Full access is an explicit choice. */
export const DEFAULT_RUNTIME_MODE: RuntimeMode = 'auto-accept-edits';
const MAX_PROMPT_LENGTH = 100_000;
/** Model names are passed as argv; keep them to a conservative token alphabet. */
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:\-[\]]{0,99}$/;
const STDERR_TAIL = 4_000;
const STOP_GRACE_MS = 3_000;

/** Environment that marks the host itself as running inside an agent; a child agent must not inherit it. */
const STRIPPED_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT'];

export class ThreadConflictError extends Error {}
export class ThreadNotFoundError extends Error {}

interface RunningTurn {
  child: ChildProcess;
  turnId: string;
  stopRequested: boolean;
  done: Promise<void>;
}

export interface ThreadServiceHooks {
  /** The active (non-archived) work unit, or undefined. */
  resolveUnit(workUnitId: string): WorkUnit | undefined;
  /** A thread started or finished a turn; agent activity should be re-derived. */
  onActivityChange(): void;
}

type Listener = (event: ThreadStreamEvent) => void;

/**
 * Resolve a bare program name to something `spawn` can start without a shell.
 * On Windows, npm-installed CLIs are `.cmd` shims, which Node refuses to spawn
 * directly; those run through `cmd.exe` with arguments that were validated to
 * contain no shell metacharacters. The prompt always travels on stdin.
 */
function resolveLaunch(program: string, args: readonly string[]): { command: string; args: string[]; verbatim: boolean } {
  if (process.platform !== 'win32') return { command: program, args: [...args], verbatim: false };
  const extensions = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const candidates = path.isAbsolute(program) || program.includes('\\') || program.includes('/')
    ? [program, ...extensions.map((ext) => program + ext)]
    : (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).flatMap((dir) => [path.join(dir, program), ...extensions.map((ext) => path.join(dir, program + ext))]);
  const found = candidates.find((candidate) => path.extname(candidate) !== '' && existsSync(candidate)) ?? program;
  if (!/\.(cmd|bat)$/i.test(found)) return { command: found, args: [...args], verbatim: false };
  for (const arg of args) {
    if (!/^[\w.:\-[\]=/]+$/.test(arg)) throw new Error(`Refusing to pass ${JSON.stringify(arg)} through a Windows command shim.`);
  }
  return { command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${found} ${args.join(' ')}"`], verbatim: true };
}

function killTree(child: ChildProcess, force: boolean): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', ...(force ? ['/F'] : [])], { stdio: 'ignore', windowsHide: true, shell: false });
  } else {
    child.kill(force ? 'SIGKILL' : 'SIGTERM');
  }
}

/**
 * Managed agent threads on registered worktrees, after T3 Code's thread model:
 * a thread is durable, each turn runs one provider process, and the provider's
 * own session id lets the next turn resume the conversation. Only one turn may
 * run per worktree at a time, so two agents never write the same checkout.
 *
 * Threads never touch merge readiness and never delete or clean a worktree;
 * the agent's edits are judged by Git and trusted gates like any other change.
 */
export class ThreadService {
  private readonly running = new Map<string, RunningTurn>();
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(
    private readonly store: WorkspaceStore,
    private readonly providers: ProviderRegistry,
    private readonly hooks: ThreadServiceHooks,
  ) {
    this.recoverInterrupted();
  }

  /** A turn cannot outlive the host process; record any that were cut off. */
  private recoverInterrupted(): void {
    for (const thread of this.store.listThreads()) {
      if (thread.status !== 'running') continue;
      const turnId = [...this.store.listThreadEvents(thread.id)].reverse().find((event) => event.item.kind === 'turn-started')?.turnId ?? randomUUID();
      this.store.appendThreadEvent(thread.id, turnId, { kind: 'turn-finished', outcome: 'interrupted', detail: 'The host stopped while this turn was running.', durationMs: 0 });
      this.store.saveThread({ ...thread, status: 'idle', lastTurnOutcome: 'interrupted', updatedAt: new Date().toISOString() });
    }
  }

  list(workUnitId: string): Thread[] {
    return this.store.listThreads(workUnitId);
  }

  detail(threadId: string): ThreadDetail {
    const thread = this.store.getThread(threadId);
    if (!thread) throw new ThreadNotFoundError('Thread not found.');
    return { thread, events: this.store.listThreadEvents(threadId) };
  }

  /** Sessions for running turns, in the agent channel's shape, so the queue shows managed work as `working`. */
  runningSessions(): AgentSession[] {
    const sessions: AgentSession[] = [];
    for (const threadId of this.running.keys()) {
      const thread = this.store.getThread(threadId);
      const unit = thread ? this.hooks.resolveUnit(thread.workUnitId) : undefined;
      if (!thread || !unit) continue;
      sessions.push({
        sessionId: thread.providerSessionId ?? thread.id,
        agentLabel: thread.provider,
        cwd: unit.worktreePath,
        state: 'working',
        lastActivityAt: thread.updatedAt,
        lastTurnComplete: false,
      });
    }
    return sessions;
  }

  subscribe(threadId: string, listener: Listener): () => void {
    let set = this.listeners.get(threadId);
    if (!set) {
      set = new Set();
      this.listeners.set(threadId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(threadId);
    };
  }

  async create(workUnitId: string, input: ThreadCreateInput): Promise<ThreadDetail> {
    const unit = this.requireActiveUnit(workUnitId);
    const provider = this.requireProvider(input?.provider);
    const prompt = this.validatePrompt(input.prompt);
    const runtimeMode = this.validateMode(input.runtimeMode) ?? DEFAULT_RUNTIME_MODE;
    const model = this.validateModel(input.model);
    this.assertWorktreeFree(unit);
    const now = new Date().toISOString();
    const firstLine = prompt.split('\n').find((line) => line.trim())?.trim() ?? 'New thread';
    const thread: Thread = {
      id: randomUUID(),
      workUnitId: unit.id,
      provider: provider.kind,
      runtimeMode,
      ...(model ? { model } : {}),
      title: (input.title?.trim() || firstLine).slice(0, 120),
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    };
    this.store.saveThread(thread);
    this.startTurn(thread, unit, provider, prompt);
    return this.detail(thread.id);
  }

  async sendTurn(threadId: string, input: TurnInput): Promise<Thread> {
    const thread = this.store.getThread(threadId);
    if (!thread) throw new ThreadNotFoundError('Thread not found.');
    const unit = this.requireActiveUnit(thread.workUnitId);
    const provider = this.requireProvider(thread.provider);
    const prompt = this.validatePrompt(input?.prompt);
    const runtimeMode = this.validateMode(input.runtimeMode) ?? thread.runtimeMode;
    const model = input.model === undefined ? thread.model : this.validateModel(input.model);
    this.assertWorktreeFree(unit);
    const next: Thread = { ...thread, runtimeMode, ...(model ? { model } : {}) };
    if (!model) delete next.model;
    this.startTurn(next, unit, provider, prompt);
    return this.store.getThread(threadId)!;
  }

  /** Interrupt the running turn. The thread, its history, and the worktree are kept. */
  async stop(threadId: string): Promise<Thread> {
    const thread = this.store.getThread(threadId);
    if (!thread) throw new ThreadNotFoundError('Thread not found.');
    const turn = this.running.get(threadId);
    if (turn) {
      turn.stopRequested = true;
      killTree(turn.child, false);
      const force = setTimeout(() => killTree(turn.child, true), STOP_GRACE_MS);
      force.unref();
      await turn.done;
      clearTimeout(force);
    }
    return this.store.getThread(threadId)!;
  }

  /** Stop every running turn in a work unit, e.g. before it is unregistered or archived. */
  async stopForUnit(workUnitId: string): Promise<void> {
    const ids = [...this.running.keys()].filter((id) => this.store.getThread(id)?.workUnitId === workUnitId);
    await Promise.all(ids.map((id) => this.stop(id)));
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.running.keys()].map((id) => this.stop(id)));
  }

  isRunningInUnit(workUnitId: string): boolean {
    return [...this.running.keys()].some((id) => this.store.getThread(id)?.workUnitId === workUnitId);
  }

  private requireActiveUnit(workUnitId: string): WorkUnit {
    const unit = this.hooks.resolveUnit(workUnitId);
    if (!unit) throw new ThreadNotFoundError('Work unit not found or archived. Restore it before running an agent in it.');
    return unit;
  }

  private requireProvider(kind: unknown): ProviderAdapter {
    const provider = typeof kind === 'string' ? this.providers.get(kind as Thread['provider']) : undefined;
    if (!provider) throw new Error(`Unknown provider. Use one of: ${[...this.providers.keys()].join(', ')}.`);
    return provider;
  }

  private validatePrompt(prompt: unknown): string {
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('A message is required.');
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error(`Messages are limited to ${MAX_PROMPT_LENGTH} characters.`);
    return prompt;
  }

  private validateMode(mode: unknown): RuntimeMode | undefined {
    if (mode === undefined) return undefined;
    if (!RUNTIME_MODES.includes(mode as RuntimeMode)) throw new Error(`Unknown runtime mode. Use one of: ${RUNTIME_MODES.join(', ')}.`);
    return mode as RuntimeMode;
  }

  private validateModel(model: unknown): string | undefined {
    if (model === undefined || model === null || model === '') return undefined;
    if (typeof model !== 'string' || !MODEL_PATTERN.test(model)) throw new Error('Model names may contain only letters, digits, and . _ : - [ ].');
    return model;
  }

  private assertWorktreeFree(unit: WorkUnit): void {
    if (this.isRunningInUnit(unit.id)) {
      throw new ThreadConflictError('An agent turn is already running in this worktree. Stop it or wait for it to finish.');
    }
  }

  private emit(threadId: string, event: ThreadStreamEvent): void {
    for (const listener of this.listeners.get(threadId) ?? []) listener(event);
  }

  private append(threadId: string, turnId: string, item: ThreadItem): void {
    this.emit(threadId, { type: 'thread.event', event: this.store.appendThreadEvent(threadId, turnId, item) });
  }

  private saveThread(thread: Thread): void {
    this.store.saveThread(thread);
    this.emit(thread.id, { type: 'thread.updated', thread });
  }

  private startTurn(thread: Thread, unit: WorkUnit, provider: ProviderAdapter, prompt: string): void {
    const turnId = randomUUID();
    const started = Date.now();
    const resume = Boolean(thread.providerSessionId);
    const sessionId = thread.providerSessionId ?? (provider.assignsSessionId ? randomUUID() : undefined);
    const launch = provider.launch({
      prompt,
      runtimeMode: thread.runtimeMode,
      ...(thread.model ? { model: thread.model } : {}),
      ...(sessionId ? { sessionId } : {}),
      resume,
    });
    const resolved = resolveLaunch(launch.program, launch.args);

    let current: Thread = { ...thread, status: 'running', updatedAt: new Date().toISOString() };
    this.saveThread(current);
    this.append(thread.id, turnId, { kind: 'user-message', text: prompt });
    this.append(thread.id, turnId, { kind: 'turn-started', runtimeMode: thread.runtimeMode, ...(thread.model ? { model: thread.model } : {}) });

    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const key of STRIPPED_ENV) delete env[key];
    const child = spawn(resolved.command, resolved.args, {
      cwd: unit.worktreePath,
      env,
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: resolved.verbatim,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let finished: { ok: boolean; detail?: string } | undefined;
    let stderrTail = '';
    let buffer = '';
    let spawnError: Error | undefined;
    let resolveDone!: () => void;
    const done = new Promise<void>((resolve) => { resolveDone = resolve; });
    const turn: RunningTurn = { child, turnId, stopRequested: false, done };
    this.running.set(thread.id, turn);
    this.hooks.onActivityChange();

    const handleLine = (line: string) => {
      if (!line.trim()) return;
      const parsed = provider.parseLine(line);
      if (parsed.sessionId && parsed.sessionId !== current.providerSessionId) {
        current = { ...current, providerSessionId: parsed.sessionId, updatedAt: new Date().toISOString() };
        this.saveThread(current);
      }
      for (const item of parsed.items) this.append(thread.id, turnId, item);
      if (parsed.finished) finished = parsed.finished;
    };

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL);
    });
    child.stdin?.on('error', () => { /* the provider may exit before reading stdin; close handles it */ });
    child.stdin?.end(prompt);

    const finish = (exitCode: number | null) => {
      if (!this.running.has(thread.id)) return;
      if (buffer.trim()) handleLine(buffer);
      buffer = '';
      let outcome: TurnOutcome;
      let detail: string | undefined;
      if (turn.stopRequested) {
        outcome = 'interrupted';
        detail = 'Stopped by the operator.';
      } else if (spawnError) {
        outcome = 'failed';
        detail = (spawnError as NodeJS.ErrnoException).code === 'ENOENT'
          ? `Could not start ${provider.displayName}: \`${launch.program}\` was not found. Install it and sign in, or set REVIEW_WORKSPACE_${provider.kind === 'codex' ? 'CODEX' : 'CLAUDE'}_BIN.`
          : `Could not start ${provider.displayName}: ${spawnError.message}`;
      } else if (finished) {
        outcome = finished.ok ? 'completed' : 'failed';
        detail = finished.detail;
      } else if (exitCode === 0) {
        outcome = 'completed';
      } else {
        outcome = 'failed';
        detail = stderrTail.trim().split('\n').slice(-5).join('\n') || `${provider.displayName} exited with code ${exitCode ?? 'unknown'}.`;
      }
      this.running.delete(thread.id);
      this.append(thread.id, turnId, { kind: 'turn-finished', outcome, ...(detail ? { detail } : {}), durationMs: Date.now() - started });
      current = { ...current, status: 'idle', lastTurnOutcome: outcome, updatedAt: new Date().toISOString() };
      this.saveThread(current);
      this.hooks.onActivityChange();
      resolveDone();
    };

    child.once('error', (error) => {
      spawnError = error;
      // 'close' may not follow a spawn failure.
      setImmediate(() => finish(null));
    });
    child.once('close', (code) => finish(code));
  }
}
