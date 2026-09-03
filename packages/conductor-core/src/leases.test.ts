import { describe, expect, it } from 'vitest';
import { MemoryLeaseStore, STALE_AFTER_MS, WorktreeLeases } from './leases.js';

/** A clock the test drives, so staleness is exercised without waiting. */
function clock(start = 1_000_000) {
  let current = start;
  return { now: () => current, advance: (ms: number) => { current += ms; } };
}

function leases(options: { alive?: (pid: number) => boolean; pid?: number; now?: () => number } = {}) {
  return new WorktreeLeases(new MemoryLeaseStore(), {
    now: options.now ?? (() => 1_000_000),
    isProcessAlive: options.alive ?? (() => true),
    pid: options.pid ?? 4242,
  });
}

describe('one writer per worktree', () => {
  it('grants the first claim and refuses a second from another step', () => {
    const worktrees = leases();
    expect(worktrees.acquire('C:/w/alpha', 'run-1', 'step-a').acquired).toBe(true);

    const second = worktrees.acquire('C:/w/alpha', 'run-2', 'step-b');
    expect(second.acquired).toBe(false);
    if (!second.acquired) expect(second.heldBy.runId).toBe('run-1');
  });

  it('treats a re-claim by the same step as a renewal rather than a deadlock', () => {
    // A step retried after a transient failure must not block on itself.
    const worktrees = leases();
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');
    expect(worktrees.acquire('C:/w/alpha', 'run-1', 'step-a').acquired).toBe(true);
  });

  it('keys on the canonical path, so two spellings cannot both hold one worktree', () => {
    // The bug this prevents: a lease keyed on the raw string lets a second
    // writer in through a different spelling of the same directory.
    const worktrees = leases();
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');
    expect(worktrees.acquire('C:/w/alpha/../alpha', 'run-2', 'step-b').acquired).toBe(false);
  });

  it('lets a released worktree be claimed by someone else', () => {
    const worktrees = leases();
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');
    expect(worktrees.release('C:/w/alpha', 'run-1', 'step-a')).toBe(true);
    expect(worktrees.acquire('C:/w/alpha', 'run-2', 'step-b').acquired).toBe(true);
  });

  it('refuses a release from a run that does not hold it', () => {
    const worktrees = leases();
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');
    expect(worktrees.release('C:/w/alpha', 'run-2', 'step-b')).toBe(false);
    expect(worktrees.held()).toHaveLength(1);
  });
});

describe('a holder that died', () => {
  it('keeps its lease while its process is alive, however long it takes', () => {
    // A slow agent is not a dead one. Breaking this lease would corrupt work
    // that is still being written.
    const time = clock();
    const worktrees = leases({ now: time.now, alive: () => true });
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');

    time.advance(STALE_AFTER_MS * 10);
    expect(worktrees.acquire('C:/w/alpha', 'run-2', 'step-b').acquired).toBe(false);
  });

  it('keeps its lease when the process is gone but the grace period has not passed', () => {
    const time = clock();
    const worktrees = leases({ now: time.now, alive: () => false });
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');

    time.advance(STALE_AFTER_MS / 2);
    expect(worktrees.acquire('C:/w/alpha', 'run-2', 'step-b').acquired).toBe(false);
  });

  it('releases only when the heartbeat lapsed and the process is gone', () => {
    const time = clock();
    const worktrees = leases({ now: time.now, alive: () => false });
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');

    time.advance(STALE_AFTER_MS + 1);
    const stolen = worktrees.acquire('C:/w/alpha', 'run-2', 'step-b');
    expect(stolen.acquired).toBe(true);
    if (stolen.acquired) expect(stolen.lease.runId).toBe('run-2');
  });

  it('lets a live holder keep its lease by renewing the heartbeat', () => {
    const time = clock();
    const worktrees = leases({ now: time.now, alive: () => false });
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');

    for (let tick = 0; tick < 5; tick += 1) {
      time.advance(STALE_AFTER_MS - 1);
      expect(worktrees.heartbeat('C:/w/alpha', 'run-1', 'step-a')).toBe(true);
    }
    expect(worktrees.acquire('C:/w/alpha', 'run-2', 'step-b').acquired).toBe(false);
  });

  it('reports a failed heartbeat once the lease was taken away', () => {
    const time = clock();
    const worktrees = leases({ now: time.now, alive: () => false });
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');
    time.advance(STALE_AFTER_MS + 1);
    worktrees.acquire('C:/w/alpha', 'run-2', 'step-b');

    expect(worktrees.heartbeat('C:/w/alpha', 'run-1', 'step-a')).toBe(false);
  });
});

describe('startup reaping', () => {
  it('clears leases whose processes are gone and keeps the rest', () => {
    const time = clock();
    const dead = new Set([1111]);
    const worktrees = new WorktreeLeases(new MemoryLeaseStore(), {
      now: time.now,
      isProcessAlive: (pid) => !dead.has(pid),
      pid: 1111,
    });
    worktrees.acquire('C:/w/alpha', 'run-1', 'step-a');

    const survivor = new WorktreeLeases(new MemoryLeaseStore(), { now: time.now, isProcessAlive: () => true, pid: 2222 });
    survivor.acquire('C:/w/beta', 'run-2', 'step-b');

    time.advance(STALE_AFTER_MS + 1);
    expect(worktrees.reapStale().map((lease) => lease.runId)).toEqual(['run-1']);
    expect(worktrees.held()).toHaveLength(0);
    expect(survivor.reapStale()).toEqual([]);
    expect(survivor.held()).toHaveLength(1);
  });
});
