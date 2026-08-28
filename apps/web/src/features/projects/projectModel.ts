import type { WorkUnitView } from '@review-workspace/schema';

/**
 * Navigation is project-first: you pick a repository, then read what each of its
 * worktrees is doing. Attention survives as one selectable lane rather than the
 * landing surface — an owner decision recorded in `context/DECISIONS.md`.
 */
export const ATTENTION_LANE = '__attention__';
/** Archived work stays reachable and is never deleted, only hidden from projects. */
export const ARCHIVED_LANE = '__archived__';

/** Attention kinds that demand the operator; informational items are excluded. */
const ATTENTION_KINDS = new Set<WorkUnitView['attention'][number]['kind']>([
  'merge-conflict', 'gate-failed', 'gate-stale', 'scope', 'risk', 'unavailable', 'agent-stalled',
]);

export function needsAttention(view: WorkUnitView): boolean {
  return view.attention.some((item) => ATTENTION_KINDS.has(item.kind));
}

export function isArchived(view: WorkUnitView): boolean {
  return view.workUnit.visibility === 'archived';
}

export interface Project {
  id: string;
  /** The repository directory name, shared by every worktree of the repository. */
  name: string;
  root: string;
  worktrees: WorkUnitView[];
  /** Worktrees with an agent mid-turn right now. */
  working: number;
  /** Worktrees raising something the operator must act on. */
  attention: number;
}

function directoryName(root: string): string {
  return root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;
}

/**
 * Groups worktrees under the repository they belong to.
 *
 * The name comes from `repositoryRoot`, which is the main checkout rather than
 * each worktree's own top level — twelve worktrees of one repository share it,
 * so the group is named for the repository instead of borrowing the name of
 * whichever worktree happened to sort first.
 */
export function buildProjects(views: readonly WorkUnitView[]): Project[] {
  const byRepository = new Map<string, Project>();
  for (const view of views) {
    if (isArchived(view)) continue;
    const unit = view.workUnit;
    const project = byRepository.get(unit.repositoryId) ?? {
      id: unit.repositoryId,
      name: directoryName(unit.repositoryRoot),
      root: unit.repositoryRoot,
      worktrees: [],
      working: 0,
      attention: 0,
    };
    project.worktrees.push(view);
    if (view.agentActivity.state === 'working') project.working += 1;
    if (needsAttention(view)) project.attention += 1;
    byRepository.set(unit.repositoryId, project);
  }

  for (const project of byRepository.values()) sortWorktrees(project.worktrees);

  // Most worktrees first: a repository being worked by several agents is the one
  // worth opening, and a single-worktree repository is a one-line answer anyway.
  return [...byRepository.values()].sort(
    (a, b) => b.worktrees.length - a.worktrees.length || a.name.localeCompare(b.name),
  );
}

/** Active agents first, then whatever changed most recently. */
function sortWorktrees(views: WorkUnitView[]): void {
  const rank = (view: WorkUnitView): number => {
    if (view.agentActivity.state === 'working') return 0;
    if (view.agentActivity.state === 'stalled') return 1;
    if (needsAttention(view)) return 2;
    return 3;
  };
  views.sort((a, b) => rank(a) - rank(b) || Date.parse(b.workUnit.updatedAt) - Date.parse(a.workUnit.updatedAt));
}

export function matchesQuery(view: WorkUnitView, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  const unit = view.workUnit;
  return [
    unit.task, unit.branch, unit.baseRef, unit.repositoryRoot, unit.worktreePath,
    unit.agentDisplayName ?? '', unit.agentLabel ?? '',
    ...(view.change?.files.map((file) => file.path) ?? []),
  ].join(' ').toLocaleLowerCase().includes(needle);
}

export interface WorktreeSummary {
  /** The one thing to do next, or null when nothing is required. */
  need: string | null;
  tone: 'danger' | 'warn' | 'ok' | 'muted';
}

/**
 * The single most useful sentence about a worktree.
 *
 * Ordered by what blocks the operator soonest. Agent state deliberately does not
 * appear: it has its own column, and it never determines merge readiness.
 */
export function summarizeNeed(view: WorkUnitView): WorktreeSummary {
  if (view.workUnit.lifecycle === 'unavailable' || !view.change) {
    return { need: 'Worktree path unreadable', tone: 'danger' };
  }
  if (view.risk.reasons.some((reason) => reason.code.startsWith('gate.failed'))) {
    return { need: 'A required check failed', tone: 'danger' };
  }
  if (view.mergeReadiness.status === 'blocked') {
    return { need: view.mergeReadiness.reasons[0] ?? 'Blocked', tone: 'danger' };
  }
  if (view.risk.reasons.some((reason) => reason.code.startsWith('gate.stale'))) {
    return { need: 'Checks are stale for this diff', tone: 'warn' };
  }
  if (view.mergeReadiness.status === 'ready') return { need: 'Ready to merge', tone: 'ok' };
  if (view.change.files.length > 0) return { need: 'Changes not reviewed yet', tone: 'warn' };
  return { need: null, tone: 'muted' };
}
