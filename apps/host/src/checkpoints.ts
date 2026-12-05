import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Checkpoint, Thread, Timeline, TurnOutcome, WorkUnit } from '@review-workspace/schema';
import { runProcess, type ProcessResult } from './process.js';
import type { WorkspaceStore } from './store.js';
import { actorForThread } from './thread-service.js';

/** Where checkpoint refs live: hidden from branch and tag listings, scoped per work unit. */
export const CHECKPOINT_REF_PREFIX = 'refs/review-workspace/checkpoints';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Review Workspace',
  GIT_AUTHOR_EMAIL: 'checkpoints@review-workspace.invalid',
  GIT_COMMITTER_NAME: 'Review Workspace',
  GIT_COMMITTER_EMAIL: 'checkpoints@review-workspace.invalid',
};

async function git(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<ProcessResult> {
  return runProcess('git', ['-c', `safe.directory=${cwd}`, ...args], { cwd, timeoutMs: 120_000, maxOutputBytes: 32_000_000, env: { ...process.env, ...env } });
}

async function text(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const result = await git(cwd, args, env);
  if (result.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/**
 * Replay checkpoints. After each agent turn in a managed worktree the host
 * snapshots the whole working tree — tracked and untracked, honouring
 * .gitignore — into a commit object referenced from a hidden ref. It uses a
 * private copy of the index, so the worktree, the real index, HEAD, and every
 * branch stay exactly as the agent left them.
 *
 * Checkpoints make "how did this change come to be" a scrubbable timeline and
 * let the lens judge any slice of it. They are only taken for worktrees the
 * host runs agents in, never for a worktree it merely observes.
 */
export class CheckpointService {
  constructor(private readonly store: WorkspaceStore, private readonly scratch: string) {}

  /** Write the worktree's current state as a commit object without touching its index or HEAD. */
  async snapshot(worktreePath: string, message: string): Promise<string> {
    mkdirSync(this.scratch, { recursive: true });
    const index = path.join(this.scratch, `index-${randomUUID()}`);
    try {
      // Start from a copy of the real index so `add -A` only hashes files whose stat changed.
      const realIndex = path.resolve(worktreePath, await text(worktreePath, ['rev-parse', '--git-path', 'index']));
      if (existsSync(realIndex)) copyFileSync(realIndex, index);
      const env = { GIT_INDEX_FILE: index, ...IDENTITY };
      await text(worktreePath, ['add', '-A'], env);
      const tree = await text(worktreePath, ['write-tree'], env);
      const head = await text(worktreePath, ['rev-parse', '--verify', 'HEAD']);
      return await text(worktreePath, ['commit-tree', tree, '-p', head, '-m', message], env);
    } finally {
      rmSync(index, { force: true });
    }
  }

  /** Captures in flight per work unit; two turns ending together must not take the same sequence number. */
  private readonly queues = new Map<string, Promise<unknown>>();

  /** Take a checkpoint after a turn and record what it changed since the previous one. One at a time per work unit. */
  capture(unit: WorkUnit, thread: Thread, turnId: string, outcome: TurnOutcome, instruction: string): Promise<Checkpoint> {
    const previous = this.queues.get(unit.id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => this.captureNow(unit, thread, turnId, outcome, instruction));
    this.queues.set(unit.id, next);
    void next.catch(() => undefined).finally(() => { if (this.queues.get(unit.id) === next) this.queues.delete(unit.id); });
    return next;
  }

  private async captureNow(unit: WorkUnit, thread: Thread, turnId: string, outcome: TurnOutcome, instruction: string): Promise<Checkpoint> {
    const label = instruction.trim().split('\n').find((line) => line.trim())?.slice(0, 200) ?? 'Agent turn';
    const commit = await this.snapshot(unit.worktreePath, `Review Workspace checkpoint: ${label}`);
    const previous = this.store.listCheckpoints(unit.id).at(-1);
    const from = previous?.commit ?? await this.baseCommit(unit);
    const numstat = await text(unit.worktreePath, ['diff', '--numstat', '--find-renames', from, commit]);
    let additions = 0;
    let deletions = 0;
    const files: string[] = [];
    for (const line of numstat.split('\n').filter(Boolean)) {
      const [added, removed, ...rest] = line.split('\t');
      additions += Number(added) || 0;
      deletions += Number(removed) || 0;
      files.push(rest.join('\t').replace(/^.* => /, '').replace(/[{}]/g, ''));
    }
    const seq = (previous ? Number(previous.id.split(':').at(-1)) : 0) + 1;
    const checkpoint: Checkpoint = {
      id: `${unit.id}:${seq}`,
      workUnitId: unit.id,
      threadId: thread.id,
      turnId,
      commit,
      at: new Date().toISOString(),
      label,
      agent: actorForThread(thread).name,
      provider: thread.provider,
      outcome,
      files,
      additions,
      deletions,
    };
    await text(unit.worktreePath, ['update-ref', `${CHECKPOINT_REF_PREFIX}/${unit.id}/${seq}`, commit]);
    this.store.saveCheckpoint(checkpoint);
    return checkpoint;
  }

  async baseCommit(unit: WorkUnit): Promise<string> {
    const base = await git(unit.worktreePath, ['merge-base', 'HEAD', unit.baseRef]);
    if (base.exitCode === 0 && base.stdout.trim()) return base.stdout.trim();
    return text(unit.worktreePath, ['rev-parse', '--verify', 'HEAD']);
  }

  async timeline(unit: WorkUnit): Promise<Timeline> {
    return {
      workUnitId: unit.id,
      base: { commit: await this.baseCommit(unit), label: `Base (${unit.baseRef})` },
      checkpoints: this.store.listCheckpoints(unit.id),
    };
  }

  /** Resolve a range endpoint: `base`, `current`, or a checkpoint id. */
  async resolve(unit: WorkUnit, endpoint: string): Promise<{ commit: string; label: string; checkpoint?: Checkpoint }> {
    if (endpoint === 'base') return { commit: await this.baseCommit(unit), label: `base (${unit.baseRef})` };
    if (endpoint === 'current') return { commit: await this.snapshot(unit.worktreePath, 'Review Workspace transient snapshot'), label: 'now' };
    const checkpoints = this.store.listCheckpoints(unit.id);
    const position = checkpoints.findIndex((item) => item.id === endpoint);
    const checkpoint = checkpoints[position];
    if (!checkpoint) throw new Error('Unknown checkpoint.');
    const index = position + 1;
    return { commit: checkpoint.commit, label: `after turn ${index}`, checkpoint };
  }

  /** The diff between two snapshots, in the same format the lens reads. */
  async diff(unit: WorkUnit, from: string, to: string): Promise<string> {
    const result = await git(unit.worktreePath, ['diff', '--find-renames', '--no-color', from, to]);
    if (result.exitCode !== 0) throw new Error(`git diff failed: ${result.stderr.trim()}`);
    return result.stdout;
  }

  /** Drop a work unit's checkpoint refs so their objects can be collected. Best effort. */
  async forget(unit: WorkUnit): Promise<void> {
    try {
      const refs = await text(unit.worktreePath, ['for-each-ref', '--format=%(refname)', `${CHECKPOINT_REF_PREFIX}/${unit.id}/`]);
      for (const ref of refs.split('\n').filter(Boolean)) await git(unit.worktreePath, ['update-ref', '-d', ref]);
    } catch {
      // The worktree may already be gone; the rows go with the registration.
    }
  }
}
