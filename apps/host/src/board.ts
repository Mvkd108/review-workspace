import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type {
  ProviderKind,
  Actor,
  BoardEntry,
  BoardEntryKind,
  NeedsYouItem,
  OrchestratorInput,
  Project,
  ProjectInput,
  ProjectSettings,
  ProjectOverview,
  ProjectSummary,
  StartTaskInput,
  Task,
  TaskInput,
  TaskPatch,
  TaskStatus,
  Thread,
  ThreadDetail,
  TurnOutcome,
  WorkUnit,
  WorkUnitView,
} from '@review-workspace/schema';
import type { GitCliRepositoryAdapter } from './git-adapter.js';
import { canonicalPath } from './paths.js';
import { runGit } from './process.js';
import { clip } from './providers/types.js';
import type { WorkspaceStore } from './store.js';
import { ThreadNotFoundError, actorForThread, type ThreadService } from './thread-service.js';

const TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in-progress', 'blocked', 'review', 'done', 'cancelled'];
const OPEN_STATUSES: ReadonlySet<TaskStatus> = new Set(['todo', 'in-progress', 'blocked', 'review']);
const ENTRY_KINDS: readonly BoardEntryKind[] = ['created', 'status', 'note', 'decision', 'blocker', 'handoff', 'claim', 'agent'];
/** How deep a swarm may nest: orchestrator (0) → agent (1) → sub-agent (2) → sub-sub-agent (3). */
export const MAX_SWARM_DEPTH = Number(process.env.REVIEW_WORKSPACE_MAX_SWARM_DEPTH) || 3;
/** Turns a thread may take on its own, woken by its sub-agents, before a person must speak again. */
const MAX_AUTO_TURNS = 25;

/** Keep only known project settings with sane values. */
export function cleanSettings(input: ProjectSettings): ProjectSettings {
  return {
    ...(typeof input.autoAttack === 'boolean' ? { autoAttack: input.autoAttack } : {}),
    ...(typeof input.maxAutoRounds === 'number' && Number.isFinite(input.maxAutoRounds) ? { maxAutoRounds: Math.max(0, Math.min(10, Math.floor(input.maxAutoRounds))) } : {}),
  };
}

export const HOST_ACTOR: Actor = { kind: 'system', name: 'Review Workspace' };
export const LOCAL_OWNER: Actor = { kind: 'human', userId: 'local', name: 'You' };

export interface BoardDependencies {
  store: WorkspaceStore;
  threads: ThreadService;
  git: GitCliRepositoryAdapter;
  /** Directory new task worktrees are created under. */
  worktreesDirectory: string;
  /** Current views of active work units. */
  views(): WorkUnitView[];
  /** Register a worktree as a work unit (same path as the Observe dialog). */
  register(input: { task: string; worktreePath: string; baseRef: string; agentLabel?: NonNullable<WorkUnit['agentLabel']> }): Promise<WorkUnit>;
  resolveUnit(workUnitId: string): WorkUnit | undefined;
  /** Something on a project's board changed. */
  onChanged(projectId: string): void;
  /** Extra context for an agent on a task: its contract and the house rules. */
  contextFor?(task: Task): string;
  /** A task's status changed; used to start an adversary when work reaches review. */
  onTaskStatus?(task: Task, previous: TaskStatus): void;
  /** Resolve `auto` to the provider with the best track record for the task. */
  resolveProvider?(requested: unknown, task: Task): { provider: ProviderKind; reason?: string };
}

function slug(text: string, max = 40): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '') || 'task';
}

/** The literal part of a glob before its first wildcard, normalized with a trailing slash for directories. */
function staticPrefix(glob: string): string {
  const normalized = glob.replaceAll('\\', '/').replace(/^\.\//, '');
  const wildcard = normalized.search(/[*?[{]/);
  return wildcard === -1 ? normalized : normalized.slice(0, wildcard);
}

/**
 * Whether two path claims may touch the same files. Deliberately conservative:
 * claims overlap when one's literal prefix contains the other's, so `src/**`
 * and `src/api/x.ts` collide while `src/api/**` and `src/web/**` do not.
 */
export function claimsOverlap(a: string, b: string): boolean {
  const left = staticPrefix(a);
  const right = staticPrefix(b);
  return left.startsWith(right) || right.startsWith(left);
}

/**
 * Projects, tasks, and the shared board: the context every agent and person
 * works from. A project groups a product's repositories; a task is a unit of
 * work that gets its own branch and worktree when an agent starts it; board
 * entries record who did what, claims, decisions, and blockers. The board is
 * advisory coordination: Git and trusted gates still decide merge readiness.
 */
export class BoardService {
  private readonly repositoryIds = new Map<string, string>();
  /** Messages waiting for a busy parent thread, delivered when its turn ends. */
  private readonly inbox = new Map<string, string[]>();
  private readonly autoTurns = new Map<string, number>();

  constructor(private readonly deps: BoardDependencies) {}

  private get store(): WorkspaceStore { return this.deps.store; }
  private get threads(): ThreadService { return this.deps.threads; }

  // --- projects -----------------------------------------------------------

  async createProject(input: ProjectInput, actor: Actor): Promise<Project> {
    const name = input?.name?.trim();
    if (!name) throw new Error('A project name is required.');
    const repositories = await this.normalizeRepositories(input.repositories);
    const now = new Date().toISOString();
    const project: Project = { id: randomUUID(), name: name.slice(0, 120), description: (input.description ?? '').trim(), repositories, createdAt: now, updatedAt: now };
    this.store.saveProject(project);
    this.post(project.id, { kind: 'created', text: `Created project ${project.name}.` }, actor);
    return project;
  }

  async updateProject(projectId: string, input: Partial<ProjectInput>, actor: Actor): Promise<Project> {
    const project = this.requireProject(projectId);
    const next: Project = {
      ...project,
      ...(input.name?.trim() ? { name: input.name.trim().slice(0, 120) } : {}),
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
      ...(input.repositories ? { repositories: await this.normalizeRepositories(input.repositories) } : {}),
      ...(input.settings ? { settings: cleanSettings({ ...project.settings, ...input.settings }) } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.store.saveProject(next);
    this.post(projectId, { kind: 'note', text: 'Updated project settings.' }, actor);
    return next;
  }

  /** Removes the project, its tasks, and its board. Worktrees and work units are kept. */
  async deleteProject(projectId: string): Promise<boolean> {
    for (const thread of this.store.listProjectThreads(projectId)) if (this.threads.isRunning(thread.id)) await this.threads.stop(thread.id);
    return this.store.deleteProject(projectId);
  }

  listProjects(): Project[] {
    return this.store.listProjects();
  }

  requireProject(projectId: string): Project {
    const project = this.store.getProject(projectId);
    if (!project) throw new ThreadNotFoundError('Project not found.');
    return project;
  }

  private async normalizeRepositories(paths: unknown): Promise<string[]> {
    if (!Array.isArray(paths) || paths.length === 0) throw new Error('A project needs at least one repository path.');
    const roots: string[] = [];
    for (const entry of paths) {
      if (typeof entry !== 'string' || !entry.trim()) continue;
      const identity = await this.deps.git.resolveIdentity(entry.trim()).catch(() => {
        throw new Error(`${entry} is not a Git repository.`);
      });
      if (!roots.includes(identity.repositoryRoot)) roots.push(identity.repositoryRoot);
      this.repositoryIds.set(identity.repositoryRoot, identity.repositoryId);
    }
    if (roots.length === 0) throw new Error('A project needs at least one repository path.');
    return roots;
  }

  /** Repository id → canonical root, for every repository in the project that still resolves. */
  async repositoryRoots(project: Project): Promise<Map<string, string>> {
    const roots = new Map<string, string>();
    for (const root of project.repositories) {
      let id = this.repositoryIds.get(root);
      if (!id) {
        try {
          id = (await this.deps.git.resolveIdentity(root)).repositoryId;
          this.repositoryIds.set(root, id);
        } catch {
          continue;
        }
      }
      roots.set(id, root);
    }
    return roots;
  }

  private async repositoryIdsFor(project: Project): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const root of project.repositories) {
      let id = this.repositoryIds.get(root);
      if (!id) {
        try {
          id = (await this.deps.git.resolveIdentity(root)).repositoryId;
          this.repositoryIds.set(root, id);
        } catch {
          continue;
        }
      }
      ids.add(id);
    }
    return ids;
  }

  /** The project a work unit belongs to, by repository. */
  async projectForUnit(unit: WorkUnit): Promise<Project | undefined> {
    for (const project of this.store.listProjects()) {
      if ((await this.repositoryIdsFor(project)).has(unit.repositoryId)) return project;
    }
    return undefined;
  }

  // --- tasks --------------------------------------------------------------

  createTask(projectId: string, input: TaskInput, actor: Actor): Task {
    const project = this.requireProject(projectId);
    const title = input?.title?.trim();
    if (!title) throw new Error('A task title is required.');
    if (input.parentTaskId && this.store.getTask(input.parentTaskId)?.projectId !== projectId) throw new Error('The parent task is not in this project.');
    const repositoryRoot = input.repositoryRoot ? canonicalPath(input.repositoryRoot) : project.repositories[0];
    if (repositoryRoot && !project.repositories.includes(repositoryRoot)) throw new Error('That repository is not part of this project.');
    const now = new Date().toISOString();
    const task: Task = {
      id: randomUUID(),
      projectId,
      ...(input.parentTaskId ? { parentTaskId: input.parentTaskId } : {}),
      title: title.slice(0, 200),
      description: (input.description ?? '').trim().slice(0, 20_000),
      status: 'todo',
      ...(repositoryRoot ? { repositoryRoot } : {}),
      claims: this.cleanClaims(input.claims),
      createdBy: actor,
      createdAt: now,
      updatedAt: now,
    };
    this.store.saveTask(task);
    this.post(projectId, { kind: 'created', taskId: task.id, text: `Created task “${task.title}”.` }, actor);
    return task;
  }

  updateTask(taskId: string, patch: TaskPatch, actor: Actor): Task {
    const task = this.requireTask(taskId);
    if (patch.status !== undefined && !TASK_STATUSES.includes(patch.status)) throw new Error(`Unknown status. Use one of: ${TASK_STATUSES.join(', ')}.`);
    const next: Task = {
      ...task,
      ...(patch.title?.trim() ? { title: patch.title.trim().slice(0, 200) } : {}),
      ...(patch.description !== undefined ? { description: patch.description.trim().slice(0, 20_000) } : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.claims ? { claims: this.cleanClaims(patch.claims) } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.store.saveTask(next);
    if (patch.status && patch.status !== task.status) {
      this.post(task.projectId, { kind: 'status', taskId, text: `“${task.title}”: ${task.status} → ${patch.status}.` }, actor);
      this.deps.onTaskStatus?.(next, task.status);
    } else {
      this.deps.onChanged(task.projectId);
    }
    return next;
  }

  requireTask(taskId: string): Task {
    const task = this.store.getTask(taskId);
    if (!task) throw new ThreadNotFoundError('Task not found.');
    return task;
  }

  listTasks(projectId: string, status?: TaskStatus): Task[] {
    return this.store.listTasks(projectId).filter((task) => !status || task.status === status);
  }

  private cleanClaims(claims: unknown): string[] {
    if (!Array.isArray(claims)) return [];
    return [...new Set(claims.filter((claim): claim is string => typeof claim === 'string' && claim.trim().length > 0).map((claim) => claim.trim()))].slice(0, 50);
  }

  /** Claim paths for a task; reports open tasks whose claims overlap, so agents can steer around each other. */
  claimPaths(taskId: string, paths: string[], actor: Actor): { task: Task; conflicts: { taskId: string; title: string; claim: string; assignee?: string }[] } {
    const task = this.requireTask(taskId);
    const requested = this.cleanClaims(paths);
    const conflicts: { taskId: string; title: string; claim: string; assignee?: string }[] = [];
    for (const other of this.store.listTasks(task.projectId)) {
      if (other.id === task.id || !OPEN_STATUSES.has(other.status)) continue;
      for (const claim of other.claims) {
        if (requested.some((mine) => claimsOverlap(mine, claim))) {
          conflicts.push({ taskId: other.id, title: other.title, claim, ...(other.assigneeThreadId ? { assignee: other.assigneeThreadId } : {}) });
        }
      }
    }
    const updated = this.updateTask(taskId, { claims: [...new Set([...task.claims, ...requested])] }, actor);
    this.post(task.projectId, { kind: 'claim', taskId, text: `Claimed ${requested.join(', ')}${conflicts.length ? ` (overlaps ${conflicts.map((item) => `“${item.title}”`).join(', ')})` : ''}.` }, actor);
    return { task: updated, conflicts };
  }

  // --- board entries ------------------------------------------------------

  post(projectId: string, input: { kind: BoardEntryKind; text: string; taskId?: string }, actor: Actor): BoardEntry {
    if (!ENTRY_KINDS.includes(input.kind)) throw new Error(`Unknown update kind. Use one of: ${ENTRY_KINDS.join(', ')}.`);
    const text = input.text?.trim();
    if (!text) throw new Error('An update needs text.');
    if (input.taskId && this.store.getTask(input.taskId)?.projectId !== projectId) throw new Error('That task is not in this project.');
    const entry: BoardEntry = {
      id: randomUUID(),
      projectId,
      ...(input.taskId ? { taskId: input.taskId } : {}),
      actor,
      kind: input.kind,
      text: clip(text, 4_000),
      at: new Date().toISOString(),
    };
    this.store.addBoardEntry(entry);
    this.deps.onChanged(projectId);
    return entry;
  }

  entries(projectId: string, options: { taskId?: string; limit?: number } = {}): BoardEntry[] {
    return this.store.listBoardEntries(projectId, options);
  }

  // --- agents -------------------------------------------------------------

  /** How many parents a thread has; orchestrators are depth 0. */
  depthOf(thread: Thread): number {
    let depth = 0;
    let current: Thread | undefined = thread;
    while (current?.parentThreadId && depth < 10) {
      current = this.store.getThread(current.parentThreadId);
      depth += 1;
    }
    return thread.role === 'orchestrator' ? depth : depth + 1;
  }

  /**
   * Start an agent on a task. Creates the task's branch and worktree on first
   * start and registers it as a work unit, so the queue, diff, and checks
   * cover the agent's work from its first edit.
   */
  async startTask(taskId: string, input: StartTaskInput, actor: Actor, parent?: Thread): Promise<ThreadDetail> {
    const task = this.requireTask(taskId);
    const project = this.requireProject(task.projectId);
    if (parent && this.depthOf(parent) >= MAX_SWARM_DEPTH) {
      throw new Error(`Swarm depth limit reached (${MAX_SWARM_DEPTH}). Do this work yourself or report back to your parent.`);
    }
    if (task.assigneeThreadId && this.threads.isRunning(task.assigneeThreadId)) {
      throw new Error('An agent is already working on this task. Message it or stop it first.');
    }
    const routed = this.deps.resolveProvider ? this.deps.resolveProvider(input.provider, task) : { provider: input.provider };
    input = { ...input, provider: routed.provider };
    const unit = await this.ensureWorktree(task, project, input.baseRef, input.provider);
    const preamble = this.workerPreamble(project, { ...task, workUnitId: unit.id }, unit);
    const prompt = input.prompt?.trim() ? input.prompt : `Do this task: ${task.title}`;
    const detail = await this.threads.startThread({
      provider: input.provider,
      prompt,
      runtimeMode: input.runtimeMode,
      model: input.model,
      title: task.title,
      role: 'worker',
      workUnit: unit,
      projectId: project.id,
      taskId: task.id,
      ...(parent ? { parentThreadId: parent.id } : {}),
      createdBy: actor,
      preamble,
    });
    const started = this.store.getTask(task.id)!;
    this.store.saveTask({ ...started, status: 'in-progress', assigneeThreadId: detail.thread.id, workUnitId: unit.id, updatedAt: new Date().toISOString() });
    this.post(project.id, { kind: 'agent', taskId: task.id, text: `Started ${detail.thread.provider} on “${task.title}” in ${unit.branch}.${'reason' in routed && routed.reason ? ` ${routed.reason}` : ''}` }, actor);
    return detail;
  }

  private async ensureWorktree(task: Task, project: Project, baseRef: string | undefined, provider: unknown): Promise<WorkUnit> {
    if (task.workUnitId) {
      const existing = this.deps.resolveUnit(task.workUnitId);
      if (existing) return existing;
    }
    const repositoryRoot = task.repositoryRoot ?? project.repositories[0];
    if (!repositoryRoot) throw new Error('The project has no repository to create a worktree from.');
    const base = baseRef?.trim() || await this.deps.git.detectBaseRef(repositoryRoot);
    if (!/^[\w./@^~-]+$/.test(base)) throw new Error('That base reference is not valid.');
    const suffix = randomBytes(3).toString('hex');
    const branch = `rw/${slug(task.title)}-${suffix}`;
    const directory = path.join(this.deps.worktreesDirectory, slug(project.name, 30), `${slug(path.basename(repositoryRoot), 30)}-${slug(task.title, 30)}-${suffix}`);
    mkdirSync(path.dirname(directory), { recursive: true });
    const created = await runGit(repositoryRoot, ['worktree', 'add', '-b', branch, directory, base], 120_000);
    if (created.exitCode !== 0) throw new Error(`git worktree add failed: ${created.stderr.trim() || created.stdout.trim()}`);
    const agentLabel = provider === 'codex' || provider === 'claude-code' ? provider : undefined;
    const unit = await this.deps.register({ task: task.title, worktreePath: directory, baseRef: base, ...(agentLabel ? { agentLabel } : {}) });
    const current = this.store.getTask(task.id)!;
    this.store.saveTask({ ...current, workUnitId: unit.id, updatedAt: new Date().toISOString() });
    this.post(project.id, { kind: 'note', taskId: task.id, text: `Created worktree ${directory} on branch ${branch} from ${base}.` }, HOST_ACTOR);
    return unit;
  }

  workerPreamble(project: Project, task: Task, unit: WorkUnit): string {
    const tools = this.threads.mcpAvailable ? `
The \`workspace\` MCP tools are your shared context with the other agents and the people on this project:
- board_overview, list_tasks, get_task: see who is working on what before you start.
- claim_paths: claim the files or directories you will change; avoid paths other open tasks claim.
- post_update: report progress, decisions, handoffs, and blockers (kind "blocker" when you need a person).
- update_task: set your task to "review" when the work is committed and ready, or "blocked" if you are stuck.
- create_task and start_agent: split off a subtask for a sub-agent when it is clearly separable.` : '';
    return `You are an agent working on one task in project “${project.name}”, alongside other agents working in parallel.
Task: ${task.title} (id ${task.id})
${task.description ? `Details:\n${task.description}\n` : ''}Your worktree is ${unit.worktreePath} on branch ${unit.branch}. Change files only there and commit your work to that branch.${task.claims.length ? `\nThis task claims: ${task.claims.join(', ')}.` : ''}
${tools}
Git and the project's trusted checks decide whether the work is ready, not your report, so leave the branch in a state that passes them.${this.deps.contextFor?.(task) ?? ''}`;
  }

  orchestratorPreamble(project: Project): string {
    const limit = this.threads.maxRunning;
    return `You are the orchestrator for project “${project.name}”.
${project.description ? `About the project: ${project.description}\n` : ''}Repositories: ${project.repositories.join(', ')}
You plan the work and drive other coding agents. You run read-only and do not edit code yourself.
Use the \`workspace\` MCP tools:
- board_overview to see tasks, agents, claims, and recent updates.
- create_task for each piece of work small enough for one agent, with path claims that do not overlap.
- start_agent to put an agent on a task. Providers: claude-code or codex. Pick per task; use several in parallel (at most ${limit} agents run at once).
- agent_status, read_agent_output, message_agent, stop_agent to follow and steer agents.
- update_task and post_update to keep the board accurate.
When an agent you started finishes, you receive a message with its result. Check the board, then start follow-up work or report to the person.
- propose_contract for each task before starting it: intent, invariants, check commands, blast radius. A person approves it; work is judged against it.
- plan_order to put tasks into waves whose claimed paths do not overlap, so parallel agents never collide.
- start_agent with provider "auto" routes to the provider whose track record in that kind of work is best; track_records shows them.
- Every change is attacked by an adversary from another provider; findings come back to the builder.
When a decision belongs to the person, post_update with kind "blocker" and stop; do not guess. Agents' reports are claims; Git and the project's checks decide readiness.${this.deps.contextFor ? this.deps.contextFor({ projectId: project.id } as Task) : ''}`;
  }

  orchestratorFor(projectId: string): Thread | undefined {
    return this.store.listProjectThreads(projectId).find((thread) => thread.role === 'orchestrator');
  }

  /** Start the project's orchestrator, or send it a new message if it exists. */
  async messageOrchestrator(projectId: string, input: OrchestratorInput, actor: Actor): Promise<ThreadDetail> {
    const project = this.requireProject(projectId);
    const cwd = project.repositories[0];
    if (!cwd) throw new Error('The project has no repository.');
    if (!this.threads.mcpAvailable) throw new Error('The orchestrator needs the host MCP endpoint, which is not available.');
    this.autoTurns.delete(projectId);
    const existing = this.orchestratorFor(projectId);
    if (existing) {
      this.autoTurns.delete(existing.id);
      await this.threads.sendTurn(existing.id, { prompt: input.prompt, ...(input.model ? { model: input.model } : {}) }, { cwd });
      return this.threads.detail(existing.id);
    }
    const detail = await this.threads.startThread({
      provider: input.provider,
      prompt: input.prompt,
      model: input.model,
      runtimeMode: 'plan',
      role: 'orchestrator',
      title: `Orchestrator — ${project.name}`,
      cwd,
      projectId,
      createdBy: actor,
      preamble: this.orchestratorPreamble(project),
    });
    this.post(projectId, { kind: 'agent', text: `Started the ${detail.thread.provider} orchestrator.` }, actor);
    return detail;
  }

  /** Called by the thread service when any turn ends. */
  onTurnFinished(thread: Thread, outcome: TurnOutcome, summary: string, detail?: string): void {
    const projectId = thread.projectId;
    if (projectId && this.store.getProject(projectId)) {
      const task = thread.taskId ? this.store.getTask(thread.taskId) : undefined;
      const who = actorForThread(thread);
      if (outcome === 'failed') {
        this.post(projectId, { kind: 'blocker', ...(task ? { taskId: task.id } : {}), text: `Turn failed${detail ? `: ${detail}` : '.'}` }, who);
      } else if (thread.role === 'worker') {
        this.post(projectId, { kind: 'agent', ...(task ? { taskId: task.id } : {}), text: `Turn ${outcome}.${summary ? ` ${clip(summary, 600)}` : ''}` }, who);
      } else {
        this.deps.onChanged(projectId);
      }
    }
    // Wake the parent that started this agent, so a swarm keeps moving without a person relaying results.
    if (thread.parentThreadId) {
      const task = thread.taskId ? this.store.getTask(thread.taskId) : undefined;
      this.deliver(thread.parentThreadId, `[workspace] Agent ${thread.id.slice(0, 8)} (${thread.provider})${task ? ` on task “${task.title}” (id ${task.id}, status ${task.status})` : ''} finished its turn: ${outcome}.${detail ? ` ${detail}` : ''}${summary ? `\nIts last message:\n${clip(summary, 1_500)}` : ''}`);
    }
    // A parent that just went idle may have mail.
    this.flush(thread.id);
  }

  overviewThreads(projectId: string): Thread[] {
    return this.store.listProjectThreads(projectId);
  }

  /** Send a thread a message now, or when its running turn ends. */
  deliverMessage(threadId: string, message: string): void {
    this.deliver(threadId, message);
  }

  private deliver(threadId: string, message: string): void {
    const queue = this.inbox.get(threadId) ?? [];
    queue.push(message);
    this.inbox.set(threadId, queue);
    this.flush(threadId);
  }

  private flush(threadId: string): void {
    const queue = this.inbox.get(threadId);
    if (!queue?.length || this.threads.isRunning(threadId)) return;
    const thread = this.store.getThread(threadId);
    if (!thread) {
      this.inbox.delete(threadId);
      return;
    }
    const turns = this.autoTurns.get(threadId) ?? 0;
    if (turns >= MAX_AUTO_TURNS) {
      if (thread.projectId) this.post(thread.projectId, { kind: 'blocker', text: `${actorForThread(thread).name} has taken ${MAX_AUTO_TURNS} turns on its own. Send it a message to continue.` }, HOST_ACTOR);
      return;
    }
    const cwd = thread.workUnitId ? undefined : thread.projectId ? this.store.getProject(thread.projectId)?.repositories[0] : undefined;
    this.inbox.delete(threadId);
    this.autoTurns.set(threadId, turns + 1);
    this.threads.sendTurn(threadId, { prompt: queue.join('\n\n') }, cwd ? { cwd } : {}).catch((error: unknown) => {
      // At the agent limit or otherwise busy: keep the mail and retry when the next turn anywhere ends.
      this.inbox.set(threadId, [...queue, ...(this.inbox.get(threadId) ?? [])]);
      this.autoTurns.set(threadId, turns);
      if (thread.projectId) this.post(thread.projectId, { kind: 'note', text: `Could not wake ${actorForThread(thread).name} yet: ${error instanceof Error ? error.message : String(error)}` }, HOST_ACTOR);
    });
  }

  /** Retry any parked mail; called whenever capacity frees up. */
  flushAll(): void {
    for (const threadId of [...this.inbox.keys()]) this.flush(threadId);
  }

  /** A person spoke to this thread; its auto-turn budget resets. */
  noteHumanTurn(threadId: string): void {
    this.autoTurns.delete(threadId);
  }

  // --- overview -----------------------------------------------------------

  async overview(projectId: string): Promise<ProjectOverview> {
    const project = this.requireProject(projectId);
    const tasks = this.store.listTasks(projectId);
    const threads = this.store.listProjectThreads(projectId);
    const approvals = this.threads.listApprovals({ status: 'pending' }).filter((approval) => approval.projectId === projectId || threads.some((thread) => thread.id === approval.threadId));
    const repositoryIds = await this.repositoryIdsFor(project);
    const taskUnits = new Set(tasks.flatMap((task) => task.workUnitId ? [task.workUnitId] : []));
    const views = this.deps.views().filter((view) => repositoryIds.has(view.workUnit.repositoryId) || taskUnits.has(view.workUnit.id));
    const workUnits = views.map((view) => ({
      workUnitId: view.workUnit.id,
      task: view.workUnit.task,
      branch: view.workUnit.branch,
      repositoryRoot: view.workUnit.repositoryRoot,
      mergeReadiness: view.mergeReadiness.status,
      changedFiles: view.change?.files.length ?? 0,
    }));
    const needsYou = this.needsYou(tasks, threads, approvals, views);
    const runningAgents = threads.filter((thread) => thread.status === 'running').length;
    return {
      project,
      tasks,
      threads,
      entries: this.store.listBoardEntries(projectId, { limit: 150 }),
      approvals,
      workUnits,
      needsYou,
      counts: { runningAgents, openTasks: tasks.filter((task) => OPEN_STATUSES.has(task.status)).length, needsYou: needsYou.length },
    };
  }

  async summaries(): Promise<ProjectSummary[]> {
    const summaries: ProjectSummary[] = [];
    for (const project of this.store.listProjects()) {
      const overview = await this.overview(project.id);
      summaries.push({ project, counts: overview.counts, ...(overview.needsYou[0] ? { topNeedsYou: overview.needsYou[0] } : {}) });
    }
    return summaries;
  }

  private needsYou(tasks: Task[], threads: Thread[], approvals: ProjectOverview['approvals'], views: WorkUnitView[]): NeedsYouItem[] {
    const items: NeedsYouItem[] = [];
    const threadName = (id: string) => {
      const thread = threads.find((item) => item.id === id);
      return thread ? actorForThread(thread).name : 'An agent';
    };
    for (const approval of approvals) {
      items.push({ kind: 'approval', title: `${threadName(approval.threadId)} asks to run ${approval.toolName}`, detail: approval.summary, threadId: approval.threadId, approvalId: approval.id });
    }
    for (const thread of threads) {
      if (thread.status !== 'running' && thread.lastTurnOutcome === 'failed') {
        items.push({ kind: 'turn-failed', title: `${thread.title}: turn failed`, detail: `${actorForThread(thread).name} stopped with an error.`, threadId: thread.id, ...(thread.taskId ? { taskId: thread.taskId } : {}), ...(thread.workUnitId ? { workUnitId: thread.workUnitId } : {}) });
      }
    }
    for (const task of tasks) {
      if (task.status === 'blocked') items.push({ kind: 'task-blocked', title: `Blocked: ${task.title}`, detail: 'An agent or person marked this task blocked.', taskId: task.id, ...(task.workUnitId ? { workUnitId: task.workUnitId } : {}) });
      if (task.status === 'review') items.push({ kind: 'task-review', title: `Review: ${task.title}`, detail: 'The agent reports the work is ready for review.', taskId: task.id, ...(task.workUnitId ? { workUnitId: task.workUnitId } : {}) });
    }
    for (const view of views) {
      if (view.attention.some((item) => item.kind === 'merge-conflict')) items.push({ kind: 'merge-conflict', title: `Merge conflict: ${view.workUnit.task}`, detail: `${view.workUnit.branch} conflicts with ${view.workUnit.baseRef}.`, workUnitId: view.workUnit.id });
      if (view.attention.some((item) => item.kind === 'gate-failed')) items.push({ kind: 'check-failed', title: `Check failed: ${view.workUnit.task}`, detail: 'A required trusted check failed on the current diff.', workUnitId: view.workUnit.id });
    }
    return items;
  }
}
