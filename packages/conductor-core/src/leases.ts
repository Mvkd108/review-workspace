import { canonicalWorktreePath } from './paths.js';

/**
 * One writer per worktree.
 *
 * Two agents writing the same worktree corrupt each other's work in a way Git
 * cannot untangle afterwards, so the lease is taken before a step runs and the
 * launch contract treats a violation as a vulnerability.
 *
 * The hard case is not contention, it is a crash. A holder that dies still owns
 * its row, and a lease nothing can release would block that worktree forever.
 * Expiry alone is not enough either: a slow-but-alive holder must not have its
 * worktree stolen while it is still writing. So a lease is breakable only when
 * its heartbeat has lapsed *and* its owning process is gone.
 */

/** A holder must renew within this window or be considered lapsed. */
export const HEARTBEAT_INTERVAL_MS = 15_000;
/** Grace beyond the interval before a lapsed lease is even considered stale. */
export const STALE_AFTER_MS = 60_000;

export interface Lease {
  worktreePath: string;
  runId: string;
  stepId: string;
  /** The process holding it, so liveness can be checked rather than assumed. */
  pid: number;
  acquiredAt: string;
  heartbeatAt: string;
}

export interface LeaseStore {
  read(worktreePath: string): Lease | undefined;
  write(lease: Lease): void;
  remove(worktreePath: string): void;
  list(): Lease[];
}

/** In-memory store, for tests and for a host that keeps leases process-local. */
export class MemoryLeaseStore implements LeaseStore {
  readonly #leases = new Map<string, Lease>();
  read(worktreePath: string): Lease | undefined { return this.#leases.get(worktreePath); }
  write(lease: Lease): void { this.#leases.set(lease.worktreePath, lease); }
  remove(worktreePath: string): void { this.#leases.delete(worktreePath); }
  list(): Lease[] { return [...this.#leases.values()]; }
}

export type AcquireResult =
  | { acquired: true; lease: Lease }
  | { acquired: false; heldBy: Lease; reason: string };

export interface LeaseOptions {
  now?: () => number;
  /**
   * Whether a process is still running. Overridable so tests need not spawn one.
   *
   * `process.kill(pid, 0)` sends no signal and reports reachability, which is
   * the portable way to ask this on Windows and POSIX alike.
   */
  isProcessAlive?: (pid: number) => boolean;
  pid?: number;
}

function defaultIsProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means it exists and belongs to someone else, which still counts.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export class WorktreeLeases {
  readonly #store: LeaseStore;
  readonly #now: () => number;
  readonly #isAlive: (pid: number) => boolean;
  readonly #pid: number;

  constructor(store: LeaseStore = new MemoryLeaseStore(), options: LeaseOptions = {}) {
    this.#store = store;
    this.#now = options.now ?? Date.now;
    this.#isAlive = options.isProcessAlive ?? defaultIsProcessAlive;
    this.#pid = options.pid ?? process.pid;
  }

  /**
   * True when a lease may be broken: its heartbeat lapsed and its process is
   * gone. Both conditions are required — a live holder that is merely slow keeps
   * its lease, and a dead holder is not waited out beyond the grace period.
   *
   * A caveat worth stating rather than hiding: an operating system can reuse a
   * pid, so a long-dead holder whose number was recycled reads as alive. The
   * effect is a lease held longer than necessary, never one broken while its
   * owner writes, which is the failure that would actually corrupt work.
   */
  isBreakable(lease: Lease, at: number = this.#now()): boolean {
    const lapsed = at - Date.parse(lease.heartbeatAt) > STALE_AFTER_MS;
    return lapsed && !this.#isAlive(lease.pid);
  }

  acquire(worktreePathInput: string, runId: string, stepId: string): AcquireResult {
    const worktreePath = canonicalWorktreePath(worktreePathInput);
    const at = this.#now();
    const existing = this.#store.read(worktreePath);

    if (existing !== undefined) {
      // Re-entry by the same step is idempotent, so a retry after a transient
      // failure does not deadlock against the lease it already holds.
      if (existing.runId === runId && existing.stepId === stepId) {
        const renewed = { ...existing, heartbeatAt: new Date(at).toISOString() };
        this.#store.write(renewed);
        return { acquired: true, lease: renewed };
      }
      if (!this.isBreakable(existing, at)) {
        return {
          acquired: false,
          heldBy: existing,
          reason: `Worktree ${worktreePath} is held by run ${existing.runId} step ${existing.stepId}.`,
        };
      }
    }

    const lease: Lease = {
      worktreePath,
      runId,
      stepId,
      pid: this.#pid,
      acquiredAt: new Date(at).toISOString(),
      heartbeatAt: new Date(at).toISOString(),
    };
    this.#store.write(lease);
    return { acquired: true, lease };
  }

  /** Renews a lease this run still holds. Returns false if it was taken away. */
  heartbeat(worktreePathInput: string, runId: string, stepId: string): boolean {
    const worktreePath = canonicalWorktreePath(worktreePathInput);
    const existing = this.#store.read(worktreePath);
    if (existing === undefined || existing.runId !== runId || existing.stepId !== stepId) return false;
    this.#store.write({ ...existing, heartbeatAt: new Date(this.#now()).toISOString() });
    return true;
  }

  /**
   * Releases a lease. Releasing one held by someone else is refused rather than
   * ignored, so a confused caller cannot unlock another run's worktree.
   */
  release(worktreePathInput: string, runId: string, stepId: string): boolean {
    const worktreePath = canonicalWorktreePath(worktreePathInput);
    const existing = this.#store.read(worktreePath);
    if (existing === undefined || existing.runId !== runId || existing.stepId !== stepId) return false;
    this.#store.remove(worktreePath);
    return true;
  }

  /**
   * Clears leases whose processes are gone. Called at startup, where the common
   * case is this host's own leases from before a crash.
   */
  reapStale(): Lease[] {
    const at = this.#now();
    const reaped: Lease[] = [];
    for (const lease of this.#store.list()) {
      if (this.isBreakable(lease, at)) {
        this.#store.remove(lease.worktreePath);
        reaped.push(lease);
      }
    }
    return reaped;
  }

  held(): Lease[] { return this.#store.list(); }
}
