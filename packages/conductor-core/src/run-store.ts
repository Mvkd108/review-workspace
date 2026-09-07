import type { DatabaseSync } from 'node:sqlite';
import type { NormalizedEvent, RunRecord, RunState, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { RunProgress, StepPhase, StepProgress } from './pipeline.js';

type SqlValue = string | number | bigint | null;

/**
 * Durable run records.
 *
 * The pipeline's `RunProgress` is a value; this is where it survives a restart.
 * One property drives the design: a step's dispatch must be on disk *before* its
 * message leaves the process. `recordDispatch` is therefore synchronous and
 * separate from the rest of the write path, so a caller cannot accidentally
 * batch it behind the send it is supposed to precede.
 */

export const RUN_TABLES = `
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    plan_json TEXT NOT NULL,
    state TEXT NOT NULL,
    approvals_json TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE TABLE IF NOT EXISTS run_steps (
    run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    step_id TEXT NOT NULL,
    phase TEXT NOT NULL,
    dispatched_at TEXT,
    finished_at TEXT,
    session_id TEXT,
    PRIMARY KEY (run_id, step_id)
  );
  CREATE TABLE IF NOT EXISTS run_events (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    step_id TEXT NOT NULL,
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    text TEXT
  );
  CREATE INDEX IF NOT EXISTS run_events_by_run ON run_events(run_id, at);
  CREATE INDEX IF NOT EXISTS runs_unfinished ON runs(state) WHERE finished_at IS NULL;
`;

/** Runs that were still going when the process stopped. */
const UNFINISHED_STATES: readonly RunState[] = ['planned', 'awaiting-approval', 'running', 'blocked'];

export class RunStore {
  constructor(private readonly database: DatabaseSync) {}

  save(progress: RunProgress): void {
    const { run } = progress;
    this.database.prepare(`
      INSERT INTO runs (id, plan_json, state, approvals_json, started_at, finished_at, accepted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        plan_json=excluded.plan_json, state=excluded.state,
        approvals_json=excluded.approvals_json, finished_at=excluded.finished_at,
        accepted_at=excluded.accepted_at
    `).run(
      run.id, JSON.stringify(run.plan), run.state, JSON.stringify(run.approvals),
      run.startedAt, run.finishedAt ?? null, run.acceptedAt ?? null,
    );

    const upsertStep = this.database.prepare(`
      INSERT INTO run_steps (run_id, step_id, phase, dispatched_at, finished_at, session_id)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(run_id, step_id) DO UPDATE SET
        phase=excluded.phase, dispatched_at=excluded.dispatched_at,
        finished_at=excluded.finished_at, session_id=excluded.session_id
    `);
    for (const step of progress.steps) {
      upsertStep.run(run.id, step.stepId, step.phase, step.dispatchedAt ?? null, step.finishedAt ?? null, step.sessionId ?? null);
    }

    const insertEvent = this.database.prepare(
      'INSERT OR IGNORE INTO run_events (id, run_id, step_id, at, kind, text) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const event of run.events) {
      insertEvent.run(event.id, run.id, event.stepId, event.at, event.kind, event.text ?? null);
    }
  }

  /**
   * Persists a dispatch on its own, before the message is sent.
   *
   * Kept apart from `save` deliberately. A crash between this write and the send
   * leaves a step recorded as dispatched that never left, which recovery treats
   * as ambiguous and surfaces. The opposite ordering loses the record entirely
   * and the restart silently resends.
   */
  recordDispatch(runId: string, stepId: string, at: string, sessionId?: string): void {
    this.database.prepare(`
      INSERT INTO run_steps (run_id, step_id, phase, dispatched_at, session_id)
      VALUES (?, ?, 'dispatched', ?, ?)
      ON CONFLICT(run_id, step_id) DO UPDATE SET
        phase='dispatched', dispatched_at=excluded.dispatched_at, session_id=excluded.session_id
    `).run(runId, stepId, at, sessionId ?? null);
  }

  load(runId: string): RunProgress | undefined {
    const row = this.database.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as Record<string, SqlValue> | undefined;
    if (row === undefined) return undefined;

    const plan = JSON.parse(String(row.plan_json)) as TypedActionPlan;
    const stepRows = this.database
      .prepare('SELECT * FROM run_steps WHERE run_id = ?')
      .all(runId) as Record<string, SqlValue>[];
    const eventRows = this.database
      .prepare('SELECT * FROM run_events WHERE run_id = ? ORDER BY at, id')
      .all(runId) as Record<string, SqlValue>[];

    const byStep = new Map(stepRows.map((step) => [String(step.step_id), step]));
    // Drive from the plan, not the rows: a step never written yet is pending,
    // and reading it from the plan keeps the two from drifting apart.
    const steps: StepProgress[] = plan.steps.map((step) => {
      const stored = byStep.get(step.id);
      if (stored === undefined) return { stepId: step.id, phase: 'pending' };
      return {
        stepId: step.id,
        phase: String(stored.phase) as StepPhase,
        ...(stored.dispatched_at ? { dispatchedAt: String(stored.dispatched_at) } : {}),
        ...(stored.finished_at ? { finishedAt: String(stored.finished_at) } : {}),
        ...(stored.session_id ? { sessionId: String(stored.session_id) } : {}),
      };
    });

    const run: RunRecord = {
      id: String(row.id),
      plan,
      state: String(row.state) as RunState,
      approvals: JSON.parse(String(row.approvals_json)) as RunRecord['approvals'],
      events: eventRows.map((event): NormalizedEvent => ({
        id: String(event.id),
        runId,
        stepId: String(event.step_id),
        at: String(event.at),
        kind: String(event.kind) as NormalizedEvent['kind'],
        ...(event.text === null ? {} : { text: String(event.text) }),
      })),
      startedAt: String(row.started_at),
      ...(row.finished_at ? { finishedAt: String(row.finished_at) } : {}),
      ...(row.accepted_at ? { acceptedAt: String(row.accepted_at) } : {}),
    };
    return { run, steps };
  }

  /** Runs a restart must decide about, newest first. */
  listUnfinished(): RunProgress[] {
    const placeholders = UNFINISHED_STATES.map(() => '?').join(', ');
    const rows = this.database
      .prepare(`SELECT id FROM runs WHERE state IN (${placeholders}) ORDER BY started_at DESC`)
      .all(...UNFINISHED_STATES) as { id: string }[];
    return rows.map((row) => this.load(row.id)).filter((progress): progress is RunProgress => progress !== undefined);
  }

  listRuns(limit = 50): RunRecord[] {
    const rows = this.database
      .prepare('SELECT id FROM runs ORDER BY started_at DESC LIMIT ?')
      .all(limit) as { id: string }[];
    return rows.map((row) => this.load(row.id)?.run).filter((run): run is RunRecord => run !== undefined);
  }

  /** Records which Verify work unit a run assigned to a worktree. */
  linkWorktree(runId: string, worktreePath: string, workUnitId?: string): void {
    this.database.prepare(`
      INSERT INTO run_worktrees (run_id, worktree_path, work_unit_id) VALUES (?, ?, ?)
      ON CONFLICT(run_id, worktree_path) DO UPDATE SET work_unit_id=excluded.work_unit_id
    `).run(runId, worktreePath, workUnitId ?? null);
  }

  /** The work unit id a run assigned to a worktree, if it registered one. */
  workUnitFor(runId: string, worktreePath: string): string | undefined {
    const row = this.database
      .prepare('SELECT work_unit_id FROM run_worktrees WHERE run_id = ? AND worktree_path = ?')
      .get(runId, worktreePath) as { work_unit_id: string | null } | undefined;
    return row?.work_unit_id ?? undefined;
  }

  /** Every registered run-to-worktree link, for the Drive-to-Verify surface. */
  listRunWorktreeLinks(): Array<{ runId: string; worktreePath: string; workUnitId: string | null }> {
    const rows = this.database.prepare('SELECT run_id, worktree_path, work_unit_id FROM run_worktrees').all() as
      Array<{ run_id: string; worktree_path: string; work_unit_id: string | null }>;
    return rows.map((row) => ({ runId: row.run_id, worktreePath: row.worktree_path, workUnitId: row.work_unit_id }));
  }
}
