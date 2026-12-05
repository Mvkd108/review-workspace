import { existsSync, lstatSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import type { HousekeepingAction, HousekeepingReport, HousekeepingStatus, WorkUnit } from '@review-workspace/schema';
import { CHECKPOINT_REF_PREFIX } from './checkpoints.js';
import { runGit } from './process.js';
import type { WorkspaceStore } from './store.js';

const DAY = 24 * 60 * 60 * 1000;

export interface HousekeepingPolicy {
  /** Mutation and probe checkouts unused this long are removed. */
  scratchIdleDays: number;
  /** An archived change keeps its scratch checkouts and checkpoints this long. */
  archivedRetentionDays: number;
  /** Newest checkpoints kept per active change; older ones are dropped. */
  maxCheckpointsPerUnit: number;
  /** Most recent adversary checkouts kept per change. */
  keepAdversaryCheckouts: number;
  intervalHours: number;
}

export const DEFAULT_POLICY: HousekeepingPolicy = {
  scratchIdleDays: Number(process.env.REVIEW_WORKSPACE_SCRATCH_IDLE_DAYS) || 7,
  archivedRetentionDays: Number(process.env.REVIEW_WORKSPACE_ARCHIVE_RETENTION_DAYS) || 30,
  maxCheckpointsPerUnit: Number(process.env.REVIEW_WORKSPACE_MAX_CHECKPOINTS) || 300,
  keepAdversaryCheckouts: 2,
  intervalHours: 6,
};

export interface HousekeepingDependencies {
  store: WorkspaceStore;
  /** Root of host-owned scratch checkouts: `<root>/<workUnitId>/<key>`. */
  scratchRoot: string;
  /** Host run directory: per-turn MCP run files and temporary index files. */
  runDirectory: string;
  /** Whether any agent turn is running; run files are only orphans when none is. */
  anyRunning: () => boolean;
  now?: () => number;
}

/** Bytes on disk under a path, never following symbolic links (dependency links point into agents' worktrees). */
function sizeOf(target: string, budget = { entries: 200_000 }): number {
  let total = 0;
  const stack = [target];
  while (stack.length && budget.entries-- > 0) {
    const current = stack.pop()!;
    let info;
    try { info = lstatSync(current); } catch { continue; }
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) {
      try { for (const name of readdirSync(current)) stack.push(path.join(current, name)); } catch { /* unreadable */ }
    } else total += info.size;
  }
  return total;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

interface Planned extends HousekeepingAction {
  apply: () => Promise<void>;
}

/**
 * Housekeeping: the host removes only what it created. Scratch checkouts
 * (detached worktrees under `.scratch`), checkpoint refs and rows past the
 * policy, and orphaned run files. It never removes a registered worktree, never
 * follows a symbolic link, and refuses any path outside its own directories.
 */
export class HousekeepingService {
  readonly policy: HousekeepingPolicy;
  private timer: NodeJS.Timeout | undefined;
  private first: NodeJS.Timeout | undefined;
  private running: Promise<HousekeepingReport> | undefined;

  constructor(private readonly deps: HousekeepingDependencies, policy: Partial<HousekeepingPolicy> = {}) {
    this.policy = { ...DEFAULT_POLICY, ...policy };
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  start(delayMs = 60_000): void {
    const run = () => void this.run().catch(() => undefined);
    this.first = setTimeout(run, delayMs);
    this.first.unref();
    this.timer = setInterval(run, this.policy.intervalHours * 60 * 60 * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
  }

  status(): HousekeepingStatus {
    const last = this.deps.store.getHostState<HousekeepingReport>('housekeeping.last');
    return { ...(last ? { last } : {}), pending: this.report(this.plan(), true, []), policy: this.policy };
  }

  /** Remove what the policy says can go. Runs one at a time. */
  async run(): Promise<HousekeepingReport> {
    if (this.running) return this.running;
    this.running = (async () => {
      const planned = this.plan();
      const done: Planned[] = [];
      const errors: string[] = [];
      for (const action of planned) {
        try {
          await action.apply();
          done.push(action);
        } catch (error) {
          errors.push(`${action.description}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const report = this.report(done, false, errors);
      this.deps.store.setHostState('housekeeping.last', report);
      return report;
    })();
    try {
      return await this.running;
    } finally {
      this.running = undefined;
    }
  }

  private report(actions: Planned[], dryRun: boolean, errors: string[]): HousekeepingReport {
    return {
      at: new Date(this.now()).toISOString(),
      dryRun,
      actions: actions.map(({ apply: _apply, ...action }) => action),
      bytesFreed: actions.reduce((sum, action) => sum + (action.bytes ?? 0), 0),
      errors,
    };
  }

  /** When each archived change was first seen archived; archiving records no time of its own. */
  private archivedSince(units: WorkUnit[]): Map<string, number> {
    const known = new Map(Object.entries(this.deps.store.getHostState<Record<string, number>>('housekeeping.archivedSince') ?? {}));
    const next = new Map<string, number>();
    for (const unit of units) if (unit.visibility === 'archived') next.set(unit.id, known.get(unit.id) ?? this.now());
    this.deps.store.setHostState('housekeeping.archivedSince', Object.fromEntries(next));
    return next;
  }

  plan(): Planned[] {
    const store = this.deps.store;
    const units = store.listWorkUnits({ includeArchived: true });
    const byId = new Map(units.map((unit) => [unit.id, unit]));
    const archived = this.archivedSince(units);
    const expired = (unit: WorkUnit) => unit.visibility === 'archived' && this.now() - (archived.get(unit.id) ?? this.now()) > this.policy.archivedRetentionDays * DAY;
    const protectedPaths = new Set(units.map((unit) => path.resolve(unit.worktreePath)));
    const actions: Planned[] = [];

    // Scratch checkouts.
    const root = existsSync(this.deps.scratchRoot) ? realpathSync(this.deps.scratchRoot) : undefined;
    if (root) {
      for (const unitDir of readdirSync(root)) {
        const unitPath = path.join(root, unitDir);
        if (!lstatSync(unitPath).isDirectory()) continue;
        const unit = byId.get(unitDir);
        const keys = readdirSync(unitPath).filter((key) => lstatSync(path.join(unitPath, key)).isDirectory());
        const removeAll = !unit || expired(unit);
        const rounds = unit ? store.listRounds(unit.id) : [];
        const attacking = rounds.some((round) => round.outcome === 'running');
        const adversaries = keys.filter((key) => /^adversary-\d+$/.test(key)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
        const keepAdversaries = new Set(attacking ? adversaries : adversaries.slice(0, this.policy.keepAdversaryCheckouts));
        for (const key of keys) {
          const dir = path.join(unitPath, key);
          let reason: string | undefined;
          if (removeAll) reason = unit ? 'the change has been archived past the retention period' : 'the change is no longer registered';
          else if (key.startsWith('adversary-')) reason = keepAdversaries.has(key) ? undefined : 'an older adversary round';
          else if (this.now() - statSync(dir).mtimeMs > this.policy.scratchIdleDays * DAY) reason = `unused for over ${this.policy.scratchIdleDays} days`;
          if (!reason) continue;
          if (!isInside(root, dir) || protectedPaths.has(path.resolve(dir))) continue;
          actions.push({
            kind: 'scratch',
            description: `Scratch checkout ${unitDir.slice(0, 8)}/${key}: ${reason}`,
            ...(unit ? { workUnitId: unit.id } : {}),
            path: dir,
            bytes: sizeOf(dir),
            apply: async () => {
              if (unit && existsSync(unit.worktreePath)) await runGit(unit.worktreePath, ['worktree', 'remove', '--force', dir], 60_000);
              if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
              if (unit && existsSync(unit.worktreePath)) await runGit(unit.worktreePath, ['worktree', 'prune'], 60_000);
            },
          });
        }
        if (removeAll) {
          actions.push({ kind: 'scratch', description: `Empty scratch folder ${unitDir.slice(0, 8)}`, path: unitPath, bytes: 0, apply: async () => { if (existsSync(unitPath) && readdirSync(unitPath).length === 0) rmSync(unitPath, { recursive: true }); } });
        }
      }
    }

    // Checkpoints: past the cap for active changes, all of them for expired archived ones.
    for (const unit of units) {
      const checkpoints = store.listCheckpoints(unit.id);
      const drop = expired(unit) ? checkpoints : checkpoints.slice(0, Math.max(0, checkpoints.length - this.policy.maxCheckpointsPerUnit));
      if (drop.length === 0) continue;
      actions.push({
        kind: 'checkpoints',
        description: `${drop.length} checkpoint${drop.length === 1 ? '' : 's'} of “${unit.task.slice(0, 60)}”: ${expired(unit) ? 'archived past the retention period' : `beyond the newest ${this.policy.maxCheckpointsPerUnit}`}`,
        workUnitId: unit.id,
        count: drop.length,
        apply: async () => {
          if (existsSync(unit.worktreePath)) {
            for (const checkpoint of drop) await runGit(unit.worktreePath, ['update-ref', '-d', `${CHECKPOINT_REF_PREFIX}/${unit.id}/${checkpoint.id.split(':').at(-1)}`]);
          }
          store.deleteCheckpoints(unit.id, drop.map((checkpoint) => checkpoint.id));
        },
      });
    }

    // Orphaned run files: per-turn MCP files left by a crash, and stray temporary indexes.
    if (existsSync(this.deps.runDirectory)) {
      const idle = !this.deps.anyRunning();
      for (const name of readdirSync(this.deps.runDirectory)) {
        const file = path.join(this.deps.runDirectory, name);
        const info = lstatSync(file);
        if (!info.isFile()) continue;
        const age = this.now() - info.mtimeMs;
        const orphan = (/\.json$/.test(name) && (idle || age > 2 * DAY)) || (/^index-/.test(name) && age > 60 * 60 * 1000);
        if (!orphan) continue;
        actions.push({ kind: 'run-file', description: `Orphaned run file ${name}`, path: file, bytes: info.size, apply: async () => rmSync(file, { force: true }) });
      }
    }
    return actions;
  }
}
