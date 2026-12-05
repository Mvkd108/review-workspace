import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Actor,
  AgentSession,
  Approval,
  RuntimeMode,
  Thread,
  ThreadCreateInput,
  ThreadDetail,
  ThreadItem,
  ThreadRole,
  ThreadStreamEvent,
  TurnInput,
  TurnOutcome,
  WorkUnit,
} from '@review-workspace/schema';
import type { ProviderAdapter, ProviderRegistry } from './providers/index.js';
import { MCP_SERVER_NAME, clip } from './providers/types.js';
import type { WorkspaceStore } from './store.js';

const RUNTIME_MODES: readonly RuntimeMode[] = ['plan', 'supervised', 'auto-accept-edits', 'auto', 'full-access'];
/** New threads edit files but keep the provider's own command review. Full access is an explicit choice. */
export const DEFAULT_RUNTIME_MODE: RuntimeMode = 'auto-accept-edits';
const MAX_PROMPT_LENGTH = 100_000;
/** Model names are passed as argv; keep them to a conservative token alphabet. */
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:\-[\]]{0,99}$/;
const STDERR_TAIL = 4_000;
const STOP_GRACE_MS = 3_000;
/** An unanswered approval is denied after this long so a turn never hangs forever. */
const APPROVAL_TIMEOUT_MS = 60 * 60_000;
export const DEFAULT_MAX_RUNNING = Number(process.env.REVIEW_WORKSPACE_MAX_AGENTS) || 8;

/** Environment that marks the host itself as running inside an agent; a child agent must not inherit it. */
const STRIPPED_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT'];

export class ThreadConflictError extends Error {}
export class ThreadNotFoundError extends Error {}

interface RunningTurn {
  child: ChildProcess;
  turnId: string;
  stopRequested: boolean;
  done: Promise<void>;
  token?: string;
  runFile?: string;
}

interface PendingApproval {
  approval: Approval;
  input: unknown;
  resolve: (decision: ApprovalDecision) => void;
  timer: NodeJS.Timeout;
}

export type ApprovalDecision = { behavior: 'allow'; updatedInput: unknown } | { behavior: 'deny'; message: string };

export interface ThreadServiceHooks {
  /** The active (non-archived) work unit, or undefined. */
  resolveUnit(workUnitId: string): WorkUnit | undefined;
  /** A thread started or finished a turn; agent activity should be re-derived. */
  onActivityChange(): void;
  /** A thread, its approvals, or its outcome changed; boards showing it should refresh. */
  onThreadChanged?(thread: Thread): void;
  /** A turn ended. `summary` is the last assistant message, clipped. */
  onTurnFinished?(thread: Thread, outcome: TurnOutcome, summary: string, detail?: string): void;
}

export interface ThreadServiceOptions {
  /** Where per-turn MCP run files (holding the bearer token) are written. */
  runDirectory?: string;
  maxRunning?: number;
}

/** Everything needed to start a thread, whoever starts it: a person, the orchestrator, or another agent. */
export interface ThreadSpec {
  provider: ProviderKindInput;
  prompt: string;
  runtimeMode?: unknown;
  model?: unknown;
  title?: string;
  role?: ThreadRole;
  workUnit?: WorkUnit;
  /** Working directory when there is no work unit (orchestrators). */
  cwd?: string;
  projectId?: string;
  taskId?: string;
  parentThreadId?: string;
  createdBy?: Actor;
  /** Context sent to the provider ahead of the first prompt, not shown as the user's message. */
  preamble?: string;
}

type ProviderKindInput = unknown;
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
    if (!/^[\w.:\-[\]=/\\]+$/.test(arg)) throw new Error(`Refusing to pass ${JSON.stringify(arg)} through a Windows command shim.`);
  }
  return { command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${found} ${args.join(' ')}"`], verbatim: true };
}

/** Whether these arguments could pass through a Windows command shim. */
function shimSafe(program: string, args: readonly string[]): boolean {
  try {
    resolveLaunch(program, args);
    return true;
  } catch {
    return false;
  }
}

function killTree(child: ChildProcess, force: boolean): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', ...(force ? ['/F'] : [])], { stdio: 'ignore', windowsHide: true, shell: false });
  } else {
    child.kill(force ? 'SIGKILL' : 'SIGTERM');
  }
}

/** The stdio bridge agents launch to reach the host's MCP endpoint. Built output is `.js`; tests run the `.ts` source. */
function bridgeScript(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const built = path.join(here, 'mcp-bridge.js');
  return existsSync(built) ? built : path.join(here, 'mcp-bridge.ts');
}

export function actorForThread(thread: Thread): Actor {
  return { kind: 'agent', threadId: thread.id, provider: thread.provider, role: thread.role, name: `${thread.role === 'orchestrator' ? 'Orchestrator' : 'Agent'} ${thread.id.slice(0, 6)} (${thread.provider})` };
}

/**
 * Managed agent threads: a thread is durable,
 * each turn runs one provider process, and the provider's own session id lets
 * the next turn resume the conversation. Workers run in a work unit's
 * worktree, one running turn per worktree; orchestrators run read-only at a
 * project root. Each turn gets a short-lived token for the host's MCP server,
 * which is how an agent reads and writes the shared board.
 *
 * Threads never touch merge readiness and never delete or clean a worktree.
 */
export class ThreadService {
  private readonly running = new Map<string, RunningTurn>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly tokens = new Map<string, string>();
  private readonly pendingApprovals = new Map<string, PendingApproval>();
  private mcpUrl: string | undefined;
  private readonly runDirectory: string | undefined;
  readonly maxRunning: number;

  constructor(
    private readonly store: WorkspaceStore,
    private readonly providers: ProviderRegistry,
    private readonly hooks: ThreadServiceHooks,
    options: ThreadServiceOptions = {},
  ) {
    this.runDirectory = options.runDirectory;
    this.maxRunning = options.maxRunning ?? DEFAULT_MAX_RUNNING;
    this.recoverInterrupted();
  }

  /** Called once the HTTP server is listening, so turns can be given MCP access. */
  setMcpEndpoint(url: string | undefined): void {
    this.mcpUrl = url;
  }

  get mcpAvailable(): boolean {
    return Boolean(this.mcpUrl && this.runDirectory);
  }

  /** A turn cannot outlive the host process; record any that were cut off. */
  private recoverInterrupted(): void {
    for (const thread of this.store.listThreads()) {
      if (thread.status !== 'running') continue;
      const turnId = [...this.store.listThreadEvents(thread.id)].reverse().find((event) => event.item.kind === 'turn-started')?.turnId ?? randomUUID();
      this.store.appendThreadEvent(thread.id, turnId, { kind: 'turn-finished', outcome: 'interrupted', detail: 'The host stopped while this turn was running.', durationMs: 0 });
      this.store.saveThread({ ...thread, status: 'idle', lastTurnOutcome: 'interrupted', updatedAt: new Date().toISOString() });
    }
    for (const approval of this.store.listApprovals({ status: 'pending' })) {
      this.store.saveApproval({ ...approval, status: 'expired', resolvedAt: new Date().toISOString(), resolvedBy: 'host restart' });
    }
  }

  list(workUnitId: string): Thread[] {
    return this.store.listThreads(workUnitId);
  }

  get(threadId: string): Thread | undefined {
    return this.store.getThread(threadId);
  }

  detail(threadId: string): ThreadDetail {
    const thread = this.store.getThread(threadId);
    if (!thread) throw new ThreadNotFoundError('Thread not found.');
    return { thread, events: this.store.listThreadEvents(threadId) };
  }

  isRunning(threadId: string): boolean {
    return this.running.has(threadId);
  }

  runningCount(): number {
    return this.running.size;
  }

  /** The thread a per-turn MCP token belongs to, while that turn runs. */
  threadForToken(token: string): Thread | undefined {
    const threadId = this.tokens.get(token);
    return threadId ? this.store.getThread(threadId) : undefined;
  }

  /** The last thing the agent said, for summaries on the board and for the orchestrator. */
  lastAssistantText(threadId: string, limit = 2_000): string {
    const events = this.store.listThreadEvents(threadId);
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const item = events[index]!.item;
      if (item.kind === 'assistant-message') return clip(item.text, limit);
    }
    return '';
  }

  /** Sessions for running turns, in the agent channel's shape, so the queue shows managed work as `working`. */
  runningSessions(): AgentSession[] {
    const sessions: AgentSession[] = [];
    for (const threadId of this.running.keys()) {
      const thread = this.store.getThread(threadId);
      const unit = thread?.workUnitId ? this.hooks.resolveUnit(thread.workUnitId) : undefined;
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

  /** Start a worker thread in a work unit's worktree (the Thread tab). */
  async create(workUnitId: string, input: ThreadCreateInput, createdBy?: Actor, extras: Partial<ThreadSpec> = {}): Promise<ThreadDetail> {
    const unit = this.requireActiveUnit(workUnitId);
    return this.startThread({ ...extras, ...input, provider: input?.provider, prompt: input?.prompt, workUnit: unit, ...(createdBy ? { createdBy } : {}) });
  }

  /** Start any thread. Validation happens here so every entry point gets the same rules. */
  async startThread(spec: ThreadSpec): Promise<ThreadDetail> {
    const provider = this.requireProvider(spec.provider);
    const prompt = this.validatePrompt(spec.prompt);
    const role = spec.role ?? 'worker';
    const runtimeMode = this.validateMode(spec.runtimeMode) ?? (role === 'orchestrator' ? 'plan' : DEFAULT_RUNTIME_MODE);
    const model = this.validateModel(spec.model);
    this.assertModeSupported(provider, runtimeMode);
    if (spec.workUnit) this.assertWorktreeFree(spec.workUnit);
    this.assertCapacity();
    const cwd = spec.workUnit?.worktreePath ?? spec.cwd;
    if (!cwd) throw new Error('A thread needs a worktree or a working directory.');
    const now = new Date().toISOString();
    const firstLine = prompt.split('\n').find((line) => line.trim())?.trim() ?? 'New thread';
    const thread: Thread = {
      id: randomUUID(),
      ...(spec.workUnit ? { workUnitId: spec.workUnit.id } : {}),
      role,
      ...(spec.projectId ? { projectId: spec.projectId } : {}),
      ...(spec.taskId ? { taskId: spec.taskId } : {}),
      ...(spec.parentThreadId ? { parentThreadId: spec.parentThreadId } : {}),
      ...(spec.createdBy ? { createdBy: spec.createdBy } : {}),
      provider: provider.kind,
      runtimeMode,
      ...(model ? { model } : {}),
      title: (spec.title?.trim() || firstLine).slice(0, 120),
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    };
    this.store.saveThread(thread);
    this.startTurn(thread, cwd, provider, prompt, spec.preamble);
    return this.detail(thread.id);
  }

  async sendTurn(threadId: string, input: TurnInput, options: { cwd?: string; preamble?: string } = {}): Promise<Thread> {
    const thread = this.store.getThread(threadId);
    if (!thread) throw new ThreadNotFoundError('Thread not found.');
    const unit = thread.workUnitId ? this.requireActiveUnit(thread.workUnitId) : undefined;
    const provider = this.requireProvider(thread.provider);
    const prompt = this.validatePrompt(input?.prompt);
    const runtimeMode = this.validateMode(input.runtimeMode) ?? thread.runtimeMode;
    const model = input.model === undefined ? thread.model : this.validateModel(input.model);
    this.assertModeSupported(provider, runtimeMode);
    if (this.running.has(threadId)) throw new ThreadConflictError('This thread is already running a turn.');
    if (unit) this.assertWorktreeFree(unit);
    this.assertCapacity();
    const cwd = unit?.worktreePath ?? options.cwd;
    if (!cwd) throw new Error('This thread has no working directory; its project or worktree is gone.');
    const next: Thread = { ...thread, runtimeMode, ...(model ? { model } : {}) };
    if (!model) delete next.model;
    this.startTurn(next, cwd, provider, prompt, options.preamble);
    return this.store.getThread(threadId)!;
  }

  /** Interrupt the running turn. The thread, its history, and the worktree are kept. */
  async stop(threadId: string): Promise<Thread> {
    const thread = this.store.getThread(threadId);
    if (!thread) throw new ThreadNotFoundError('Thread not found.');
    const turn = this.running.get(threadId);
    if (turn) {
      turn.stopRequested = true;
      this.denyPendingFor(threadId, 'The turn was stopped.');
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

  // --- approvals ----------------------------------------------------------

  /** Called by the MCP approval tool: hold the agent until a person decides. */
  requestApproval(threadId: string, toolName: string, input: unknown): Promise<ApprovalDecision> {
    const thread = this.store.getThread(threadId);
    const turn = this.running.get(threadId);
    if (!thread || !turn) return Promise.resolve({ behavior: 'deny', message: 'The turn is no longer running.' });
    const approval: Approval = {
      id: randomUUID(),
      threadId,
      ...(thread.projectId ? { projectId: thread.projectId } : {}),
      toolName,
      summary: summarizeForApproval(toolName, input),
      input: clip(JSON.stringify(input ?? {}, null, 2), 8_000),
      status: 'pending',
      requestedAt: new Date().toISOString(),
    };
    this.store.saveApproval(approval);
    this.append(threadId, turn.turnId, { kind: 'approval-requested', approvalId: approval.id, toolName, summary: approval.summary });
    this.hooks.onThreadChanged?.(thread);
    return new Promise<ApprovalDecision>((resolve) => {
      const timer = setTimeout(() => this.resolveApproval(approval.id, 'deny', 'timeout', 'No one answered within an hour.', 'expired'), APPROVAL_TIMEOUT_MS);
      timer.unref();
      this.pendingApprovals.set(approval.id, { approval, input, resolve, timer });
    });
  }

  listApprovals(filter: { status?: Approval['status']; threadId?: string } = {}): Approval[] {
    return this.store.listApprovals(filter);
  }

  resolveApproval(approvalId: string, decision: 'allow' | 'deny', by: string, message?: string, status?: Approval['status']): Approval {
    const pending = this.pendingApprovals.get(approvalId);
    if (!pending) {
      const stored = this.store.listApprovals().find((item) => item.id === approvalId);
      if (!stored) throw new ThreadNotFoundError('Approval not found.');
      throw new ThreadConflictError(`This approval was already ${stored.status}.`);
    }
    this.pendingApprovals.delete(approvalId);
    clearTimeout(pending.timer);
    const resolved: Approval = { ...pending.approval, status: status ?? (decision === 'allow' ? 'allowed' : 'denied'), resolvedAt: new Date().toISOString(), resolvedBy: by };
    this.store.saveApproval(resolved);
    const turn = this.running.get(pending.approval.threadId);
    const note = message?.trim();
    this.append(pending.approval.threadId, turn?.turnId ?? 'approval', { kind: 'approval-resolved', approvalId, decision, by, ...(note ? { message: note } : {}) });
    pending.resolve(decision === 'allow'
      ? { behavior: 'allow', updatedInput: pending.input }
      : { behavior: 'deny', message: note || `Denied by ${by}.` });
    const thread = this.store.getThread(pending.approval.threadId);
    if (thread) this.hooks.onThreadChanged?.(thread);
    return resolved;
  }

  private denyPendingFor(threadId: string, message: string): void {
    for (const [id, pending] of [...this.pendingApprovals]) {
      if (pending.approval.threadId === threadId) this.resolveApproval(id, 'deny', 'host', message, 'expired');
    }
  }

  // --- validation ---------------------------------------------------------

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
    if (mode === undefined || mode === null) return undefined;
    if (!RUNTIME_MODES.includes(mode as RuntimeMode)) throw new Error(`Unknown runtime mode. Use one of: ${RUNTIME_MODES.join(', ')}.`);
    return mode as RuntimeMode;
  }

  private validateModel(model: unknown): string | undefined {
    if (model === undefined || model === null || model === '') return undefined;
    if (typeof model !== 'string' || !MODEL_PATTERN.test(model)) throw new Error('Model names may contain only letters, digits, and . _ : - [ ].');
    return model;
  }

  private assertModeSupported(provider: ProviderAdapter, mode: RuntimeMode): void {
    if (mode !== 'supervised') return;
    if (!provider.supportsApprovals) throw new Error(`${provider.displayName} cannot ask for approvals yet. Use Plan or Auto-accept edits.`);
    if (!this.mcpAvailable) throw new Error('Supervised mode needs the host MCP endpoint, which is not available.');
  }

  private assertWorktreeFree(unit: WorkUnit): void {
    if (this.isRunningInUnit(unit.id)) {
      throw new ThreadConflictError('An agent turn is already running in this worktree. Stop it or wait for it to finish.');
    }
  }

  private assertCapacity(): void {
    if (this.running.size >= this.maxRunning) {
      throw new ThreadConflictError(`${this.running.size} agents are already running, the limit is ${this.maxRunning}. Wait for one to finish or raise REVIEW_WORKSPACE_MAX_AGENTS.`);
    }
  }

  // --- turns --------------------------------------------------------------

  private emit(threadId: string, event: ThreadStreamEvent): void {
    for (const listener of this.listeners.get(threadId) ?? []) listener(event);
  }

  private append(threadId: string, turnId: string, item: ThreadItem): void {
    this.emit(threadId, { type: 'thread.event', event: this.store.appendThreadEvent(threadId, turnId, item) });
  }

  private saveThread(thread: Thread): void {
    this.store.saveThread(thread);
    this.emit(thread.id, { type: 'thread.updated', thread });
    this.hooks.onThreadChanged?.(thread);
  }

  /** Mint a per-turn token and write the bridge's run file. */
  private prepareMcp(thread: Thread, provider: ProviderAdapter): { token: string; runFile: string; mcp: NonNullable<Parameters<ProviderAdapter['launch']>[0]['mcp']> } | undefined {
    if (!this.mcpUrl || !this.runDirectory) return undefined;
    const token = randomBytes(24).toString('hex');
    mkdirSync(this.runDirectory, { recursive: true });
    const runFile = path.join(this.runDirectory, `${thread.id}-${token.slice(0, 8)}.json`);
    writeFileSync(runFile, JSON.stringify({ url: this.mcpUrl, token }), { mode: 0o600 });
    const command = process.execPath;
    const args = [bridgeScript(), runFile];
    // Inside the desktop app the host runs on Electron's binary in Node mode; the bridge must too.
    const env = process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : undefined;
    const configPath = path.join(this.runDirectory, `${thread.id}-${token.slice(0, 8)}.mcp.json`);
    writeFileSync(configPath, JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { type: 'stdio', command, args, ...(env ? { env } : {}) } } }), { mode: 0o600 });
    void provider;
    return { token, runFile, mcp: { command, args, configPath, ...(env ? { env } : {}) } };
  }

  private startTurn(thread: Thread, cwd: string, provider: ProviderAdapter, prompt: string, preamble?: string): void {
    const turnId = randomUUID();
    const started = Date.now();
    const resume = Boolean(thread.providerSessionId);
    const sessionId = thread.providerSessionId ?? (provider.assignsSessionId ? randomUUID() : undefined);
    let prepared = this.prepareMcp(thread, provider);
    const request = {
      prompt: preamble ? `${preamble}\n\n---\n\n${prompt}` : prompt,
      runtimeMode: thread.runtimeMode,
      ...(thread.model ? { model: thread.model } : {}),
      ...(sessionId ? { sessionId } : {}),
      resume,
    };
    let launch = provider.launch({ ...request, ...(prepared ? { mcp: prepared.mcp } : {}) });
    let mcpNotice: string | undefined;
    if (prepared && !shimSafe(launch.program, launch.args)) {
      // A Windows command shim cannot carry the MCP arguments safely; run without the board tools.
      this.cleanupRunFiles(prepared.runFile);
      prepared = undefined;
      launch = provider.launch(request);
      mcpNotice = `${provider.displayName} is installed as a Windows command shim, so this turn runs without the workspace board tools.`;
    }
    const resolved = resolveLaunch(launch.program, launch.args);

    let current: Thread = { ...thread, status: 'running', updatedAt: new Date().toISOString() };
    this.saveThread(current);
    this.append(thread.id, turnId, { kind: 'user-message', text: prompt });
    this.append(thread.id, turnId, { kind: 'turn-started', runtimeMode: thread.runtimeMode, ...(thread.model ? { model: thread.model } : {}) });
    if (mcpNotice) this.append(thread.id, turnId, { kind: 'notice', text: mcpNotice });

    const env: NodeJS.ProcessEnv = { ...process.env, MCP_TOOL_TIMEOUT: String(APPROVAL_TIMEOUT_MS + 60_000) };
    for (const key of STRIPPED_ENV) delete env[key];
    const child = spawn(resolved.command, resolved.args, {
      cwd,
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
    const turn: RunningTurn = { child, turnId, stopRequested: false, done, ...(prepared ? { token: prepared.token, runFile: prepared.runFile } : {}) };
    this.running.set(thread.id, turn);
    if (prepared) this.tokens.set(prepared.token, thread.id);
    this.hooks.onActivityChange();

    const handleLine = (line: string) => {
      if (!line.trim()) return;
      const parsed = provider.parseLine(line);
      if (parsed.sessionId && parsed.sessionId !== current.providerSessionId) {
        current = { ...current, providerSessionId: parsed.sessionId, updatedAt: new Date().toISOString() };
        this.saveThread(current);
      }
      for (const item of parsed.items) this.append(thread.id, turnId, item);
      // A write moves the agent on the living map; boards coalesce these.
      if (parsed.items.some((item) => item.kind === 'tool-call' && item.paths?.length)) this.hooks.onThreadChanged?.(current);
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
    child.stdin?.end(request.prompt);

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
      this.denyPendingFor(thread.id, 'The turn ended.');
      this.running.delete(thread.id);
      if (turn.token) this.tokens.delete(turn.token);
      if (turn.runFile) this.cleanupRunFiles(turn.runFile);
      this.append(thread.id, turnId, { kind: 'turn-finished', outcome, ...(detail ? { detail } : {}), durationMs: Date.now() - started });
      current = { ...this.store.getThread(thread.id) ?? current, status: 'idle', lastTurnOutcome: outcome, updatedAt: new Date().toISOString() };
      this.saveThread(current);
      this.hooks.onActivityChange();
      resolveDone();
      this.hooks.onTurnFinished?.(current, outcome, this.lastAssistantText(thread.id), detail);
    };

    child.once('error', (error) => {
      spawnError = error;
      // 'close' may not follow a spawn failure.
      setImmediate(() => finish(null));
    });
    child.once('close', (code) => finish(code));
  }

  private cleanupRunFiles(runFile: string): void {
    for (const file of [runFile, runFile.replace(/\.json$/, '.mcp.json')]) {
      try { rmSync(file, { force: true }); } catch { /* best effort */ }
    }
  }
}

function summarizeForApproval(toolName: string, input: unknown): string {
  const record = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  for (const key of ['command', 'file_path', 'path', 'url', 'pattern', 'description']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return `${toolName}: ${value.replace(/\s+/g, ' ').slice(0, 200)}`;
  }
  return toolName;
}
