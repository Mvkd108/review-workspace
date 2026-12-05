import path from 'node:path';
import type {
  MapChange,
  MapClaim,
  MapCollision,
  MapCollisionSide,
  MapEntry,
  MapPresence,
  MapTree,
  ProjectMap,
  Task,
  WorkUnitView,
} from '@review-workspace/schema';
import { claimsOverlap, type BoardService } from './board.js';
import { canonicalPath } from './paths.js';
import { runGit } from './process.js';
import type { WorkspaceStore } from './store.js';
import { actorForThread } from './thread-service.js';

/** Presence fades after this long without a write. */
const PRESENCE_WINDOW_MS = 15 * 60_000;
/** Above this many active branches in one repository, only file overlaps are computed. */
const MAX_MERGE_PAIRS = 300;
const MAX_ENTRIES = 1_500;

interface TreeIndex {
  /** Directory path ('' for root) → aggregate size and file count. */
  dirs: Map<string, { size: number; files: number }>;
  /** Directory path → its immediate files. */
  files: Map<string, { name: string; path: string; size: number }[]>;
  /** Directory path → its immediate subdirectories. */
  children: Map<string, Set<string>>;
}

function parentOf(filePath: string): string {
  const index = filePath.lastIndexOf('/');
  return index === -1 ? '' : filePath.slice(0, index);
}

/**
 * The living map: a project's code as territory, with every agent's branch
 * changes, claims, and live position laid over it, and a collision radar that
 * asks Git whether two agents' branches already conflict with each other —
 * before either is merged.
 */
export class MapService {
  private readonly trees = new Map<string, { head: string; index: TreeIndex }>();
  private readonly merges = new Map<string, string[] | null>();

  constructor(
    private readonly store: WorkspaceStore,
    private readonly board: BoardService,
    private readonly views: () => WorkUnitView[],
  ) {}

  private async index(root: string): Promise<TreeIndex> {
    const head = (await runGit(root, ['rev-parse', '--verify', 'HEAD'])).stdout.trim();
    const cached = this.trees.get(root);
    if (cached && cached.head === head) return cached.index;
    const listing = await runGit(root, ['ls-tree', '-r', '-l', '-z', '--full-tree', 'HEAD'], 60_000);
    const index: TreeIndex = { dirs: new Map([['', { size: 0, files: 0 }]]), files: new Map(), children: new Map() };
    for (const record of listing.stdout.split('\0')) {
      const tab = record.indexOf('\t');
      if (tab === -1) continue;
      const [, type, , sizeText] = record.slice(0, tab).split(/\s+/);
      if (type !== 'blob') continue;
      const filePath = record.slice(tab + 1);
      const size = Math.max(1, Number(sizeText) || 1);
      const dir = parentOf(filePath);
      const list = index.files.get(dir) ?? [];
      list.push({ name: filePath.slice(dir ? dir.length + 1 : 0), path: filePath, size });
      index.files.set(dir, list);
      // Aggregate up the chain and record parent → child links.
      let current = dir;
      for (;;) {
        const aggregate = index.dirs.get(current) ?? { size: 0, files: 0 };
        aggregate.size += size;
        aggregate.files += 1;
        index.dirs.set(current, aggregate);
        if (current === '') break;
        const parent = parentOf(current);
        const set = index.children.get(parent) ?? new Set<string>();
        set.add(current);
        index.children.set(parent, set);
        current = parent;
      }
    }
    this.trees.set(root, { head, index });
    return index;
  }

  /** One directory level of a project repository at HEAD, largest first. */
  async tree(projectId: string, repositoryRoot: string, dir: string): Promise<MapTree> {
    const project = this.board.requireProject(projectId);
    const root = canonicalPath(repositoryRoot);
    if (!project.repositories.includes(root)) throw new Error('That repository is not part of this project.');
    const clean = dir.replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
    if (clean.split('/').includes('..')) throw new Error('Invalid directory.');
    const index = await this.index(root);
    const entries: MapEntry[] = [
      ...[...(index.children.get(clean) ?? [])].map((child) => {
        const aggregate = index.dirs.get(child)!;
        return { name: child.slice(clean ? clean.length + 1 : 0), path: child, kind: 'dir' as const, size: aggregate.size, files: aggregate.files };
      }),
      ...(index.files.get(clean) ?? []).map((file) => ({ name: file.name, path: file.path, kind: 'file' as const, size: file.size, files: 1 })),
    ].sort((a, b) => b.size - a.size).slice(0, MAX_ENTRIES);
    return { repositoryRoot: root, dir: clean, entries };
  }

  async overlay(projectId: string): Promise<ProjectMap> {
    const project = this.board.requireProject(projectId);
    const roots = await this.board.repositoryRoots(project);
    const tasks = this.store.listTasks(projectId);
    const taskByUnit = new Map<string, Task>(tasks.flatMap((task) => (task.workUnitId ? [[task.workUnitId, task] as const] : [])));
    const views = this.views().filter((view) => roots.has(view.workUnit.repositoryId));

    const changes: MapChange[] = views.flatMap((view) => (view.change?.files ?? []).map((file) => {
      const task = taskByUnit.get(view.workUnit.id);
      return {
        repositoryRoot: roots.get(view.workUnit.repositoryId)!,
        path: file.path,
        workUnitId: view.workUnit.id,
        branch: view.workUnit.branch,
        ...(task ? { taskId: task.id, taskTitle: task.title } : {}),
        additions: file.additions,
        deletions: file.deletions,
        status: file.status,
      };
    }));

    const claims: MapClaim[] = tasks
      .filter((task) => ['todo', 'in-progress', 'blocked', 'review'].includes(task.status))
      .flatMap((task) => task.claims.map((glob) => ({
        repositoryRoot: task.repositoryRoot ?? project.repositories[0] ?? '',
        glob,
        taskId: task.id,
        taskTitle: task.title,
        ...(task.assigneeThreadId ? { assigneeThreadId: task.assigneeThreadId } : {}),
      })));

    const presence: MapPresence[] = [];
    const now = Date.now();
    const unitIds = new Set(views.map((view) => view.workUnit.id));
    const threads = [...new Map([
      ...this.store.listProjectThreads(projectId),
      ...[...unitIds].flatMap((id) => this.store.listThreads(id)),
    ].map((thread) => [thread.id, thread])).values()];
    for (const thread of threads) {
      if (!thread.workUnitId) continue;
      const unit = this.store.getWorkUnit(thread.workUnitId);
      const root = unit ? roots.get(unit.repositoryId) : undefined;
      const latest = this.store.latestToolPaths(thread.id);
      if (!unit || !root || !latest) continue;
      const running = thread.status === 'running';
      if (!running && now - Date.parse(latest.at) > PRESENCE_WINDOW_MS) continue;
      const worktree = unit.worktreePath.replaceAll('\\', '/');
      const raw = latest.paths[latest.paths.length - 1]!.replaceAll('\\', '/');
      const relative = path.isAbsolute(raw) && raw.toLowerCase().startsWith(`${worktree.toLowerCase()}/`) ? raw.slice(worktree.length + 1) : raw.replace(/^\.\//, '');
      presence.push({ threadId: thread.id, name: actorForThread(thread).name, provider: thread.provider, role: thread.role, repositoryRoot: root, path: relative, at: latest.at, running, workUnitId: unit.id });
    }

    return {
      projectId,
      repositories: project.repositories.map((root) => ({ root, name: path.basename(root) })),
      changes,
      claims,
      presence,
      collisions: [...await this.collisions(views, roots, taskByUnit), ...this.predicted(tasks, project.repositories[0] ?? '')],
      generatedAt: new Date().toISOString(),
    };
  }

  private side(view: WorkUnitView, taskByUnit: ReadonlyMap<string, Task>): MapCollisionSide {
    const task = taskByUnit.get(view.workUnit.id);
    const assignee = task?.assigneeThreadId ? this.store.getThread(task.assigneeThreadId) : undefined;
    return {
      workUnitId: view.workUnit.id,
      branch: view.workUnit.branch,
      ...(task ? { taskTitle: task.title } : {}),
      ...(assignee ? { agent: actorForThread(assignee).name } : {}),
    };
  }

  /** Pairwise: do two active branches touch the same files, and does Git say they conflict? */
  private async collisions(views: WorkUnitView[], roots: ReadonlyMap<string, string>, taskByUnit: ReadonlyMap<string, Task>): Promise<MapCollision[]> {
    const collisions: MapCollision[] = [];
    const byRepo = new Map<string, WorkUnitView[]>();
    for (const view of views) {
      if (!view.change || view.change.files.length === 0) continue;
      const list = byRepo.get(view.workUnit.repositoryId) ?? [];
      list.push(view);
      byRepo.set(view.workUnit.repositoryId, list);
    }
    for (const [repositoryId, list] of byRepo) {
      const root = roots.get(repositoryId)!;
      let pairs = 0;
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const a = list[i]!;
          const b = list[j]!;
          if (a.change!.headCommit === b.change!.headCommit && a.change!.files.length && a.workUnit.branch === b.workUnit.branch) continue;
          const filesA = new Set(a.change!.files.map((file) => file.path));
          const shared = b.change!.files.map((file) => file.path).filter((file) => filesA.has(file));
          let conflicted: string[] | null = null;
          if (pairs < MAX_MERGE_PAIRS && a.change!.ahead > 0 && b.change!.ahead > 0 && a.change!.headCommit !== b.change!.headCommit) {
            pairs += 1;
            conflicted = await this.mergeConflicts(root, a.change!.headCommit, b.change!.headCommit);
          }
          const sides = { a: this.side(a, taskByUnit), b: this.side(b, taskByUnit) };
          if (conflicted?.length) collisions.push({ kind: 'conflict', repositoryRoot: root, paths: conflicted, ...sides });
          else if (shared.length) collisions.push({ kind: 'overlap', repositoryRoot: root, paths: shared, ...sides });
        }
      }
    }
    return collisions.sort((x, y) => (x.kind === y.kind ? y.paths.length - x.paths.length : x.kind === 'conflict' ? -1 : 1));
  }

  /**
   * Planned collisions: open tasks whose claimed ground (contract blast radius,
   * else claims) overlaps, where at least one has not started. Seen before a
   * line is written, so the orchestrator can sequence instead of colliding.
   */
  private predicted(tasks: Task[], defaultRoot: string): MapCollision[] {
    const open = tasks.filter((task) => ['todo', 'in-progress', 'blocked', 'review'].includes(task.status));
    const ground = (task: Task) => (task.contract?.blastRadius.length ? task.contract.blastRadius : task.claims);
    const result: MapCollision[] = [];
    for (let i = 0; i < open.length; i += 1) {
      for (let j = i + 1; j < open.length; j += 1) {
        const a = open[i]!;
        const b = open[j]!;
        if (a.status !== 'todo' && b.status !== 'todo') continue;
        const shared = ground(a).filter((x) => ground(b).some((y) => claimsOverlap(x, y)));
        if (shared.length === 0) continue;
        const side = (task: Task): MapCollisionSide => ({ workUnitId: task.workUnitId ?? '', taskId: task.id, branch: task.workUnitId ? '' : 'not started', taskTitle: task.title });
        result.push({ kind: 'predicted', repositoryRoot: a.repositoryRoot ?? defaultRoot, paths: shared, a: side(a), b: side(b) });
      }
    }
    return result;
  }

  /** Files Git cannot merge cleanly between two commits, or null when unknown. Cached by commit pair. */
  private async mergeConflicts(root: string, left: string, right: string): Promise<string[] | null> {
    const key = [left, right].sort().join(':');
    if (this.merges.has(key)) return this.merges.get(key)!;
    const result = await runGit(root, ['merge-tree', '--write-tree', '--name-only', '--no-messages', left, right], 60_000);
    let value: string[] | null = null;
    if (result.exitCode === 0) value = [];
    else if (result.exitCode === 1) value = [...new Set(result.stdout.split('\n').slice(1).map((line) => line.trim()).filter(Boolean))];
    this.merges.set(key, value);
    if (this.merges.size > 5_000) this.merges.delete(this.merges.keys().next().value!);
    return value;
  }
}
