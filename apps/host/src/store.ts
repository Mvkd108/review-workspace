import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Preferences, ViewSpec, AdversaryFinding, AdversaryRound, Policy, TaskContract, Actor, Approval, BoardEntry, Checkpoint, GateDefinition, GateRun, Project, Task, TaskScope, Thread, ThreadEvent, ThreadItem, User, WorkUnit, WorkUnitVisibility } from '@review-workspace/schema';
import { isWithinPath } from './paths.js';

export { isWithinPath };

type SqlValue = string | number | bigint | null;

/** The storage schema version, tracked with SQLite's PRAGMA user_version. */
export const DATABASE_SCHEMA_VERSION = 8;

interface Migration {
  version: number;
  up(database: DatabaseSync): void;
}

function tableHasColumn(database: DatabaseSync, table: string, column: string): boolean {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return columns.some((item) => item.name === column);
}

const MIGRATIONS: ReadonlyArray<Migration> = [
  {
    // Version 1: the 0.3.0-beta.1 storage shape. A legacy 0.2.0 database is
    // recognised by the absence of the visibility column and upgraded in place,
    // so registrations, gates, runs, and reviewed state survive the move.
    version: 1,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS work_units (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          task TEXT NOT NULL,
          agent_label TEXT,
          agent_display_name TEXT,
          repository_id TEXT NOT NULL,
          repository_root TEXT NOT NULL,
          worktree_path TEXT NOT NULL UNIQUE,
          branch TEXT NOT NULL,
          base_ref TEXT NOT NULL,
          lifecycle TEXT NOT NULL,
          visibility TEXT NOT NULL DEFAULT 'active',
          scope_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS gate_definitions (
          id TEXT PRIMARY KEY,
          repository_id TEXT NOT NULL,
          name TEXT NOT NULL,
          program TEXT NOT NULL,
          args_json TEXT NOT NULL,
          cwd TEXT,
          env_allowlist_json TEXT NOT NULL,
          timeout_ms INTEGER NOT NULL,
          required INTEGER NOT NULL,
          definition_hash TEXT NOT NULL,
          approved_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS gate_runs (
          id TEXT PRIMARY KEY,
          gate_id TEXT NOT NULL REFERENCES gate_definitions(id) ON DELETE CASCADE,
          work_unit_id TEXT NOT NULL REFERENCES work_units(id) ON DELETE CASCADE,
          status TEXT NOT NULL,
          definition_hash TEXT NOT NULL,
          worktree_fingerprint TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          exit_code INTEGER,
          duration_ms INTEGER,
          output TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS gate_runs_lookup ON gate_runs(work_unit_id, gate_id, started_at DESC);
        CREATE TABLE IF NOT EXISTS reviewed_files (
          work_unit_id TEXT NOT NULL REFERENCES work_units(id) ON DELETE CASCADE,
          file_path TEXT NOT NULL,
          reviewed_at TEXT NOT NULL,
          PRIMARY KEY (work_unit_id, file_path)
        );
      `);
      if (!tableHasColumn(database, 'work_units', 'visibility')) {
        database.exec(`ALTER TABLE work_units ADD COLUMN visibility TEXT NOT NULL DEFAULT 'active'`);
      }
    },
  },
  {
    // Version 2: reviewed markers record the content hash of the patch they
    // reviewed, so a later content change can reset the marker.
    version: 2,
    up(database) {
      if (!tableHasColumn(database, 'reviewed_files', 'content_hash')) {
        database.exec(`ALTER TABLE reviewed_files ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''`);
      }
    },
  },
  {
    // Version 3: managed threads. A thread is the durable conversation bound to
    // a work unit; its events are append-only and ordered by a per-thread seq.
    version: 3,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS threads (
          id TEXT PRIMARY KEY,
          work_unit_id TEXT NOT NULL REFERENCES work_units(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          runtime_mode TEXT NOT NULL,
          model TEXT,
          title TEXT NOT NULL,
          status TEXT NOT NULL,
          provider_session_id TEXT,
          last_turn_outcome TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS threads_by_unit ON threads(work_unit_id, updated_at DESC);
        CREATE TABLE IF NOT EXISTS thread_events (
          thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL,
          turn_id TEXT NOT NULL,
          at TEXT NOT NULL,
          item_json TEXT NOT NULL,
          PRIMARY KEY (thread_id, seq)
        );
      `);
    },
  },
  {
    // Version 4: projects, tasks, the shared board, approvals, and users.
    // Threads gain a role and links to projects, tasks, and parent threads; an
    // orchestrator has no worktree, so work_unit_id becomes nullable, which
    // SQLite can only do by rebuilding the table.
    version: 4,
    up(database) {
      database.exec(`
        CREATE TABLE threads_v4 (
          id TEXT PRIMARY KEY,
          work_unit_id TEXT REFERENCES work_units(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'worker',
          project_id TEXT,
          task_id TEXT,
          parent_thread_id TEXT,
          created_by_json TEXT,
          provider TEXT NOT NULL,
          runtime_mode TEXT NOT NULL,
          model TEXT,
          title TEXT NOT NULL,
          status TEXT NOT NULL,
          provider_session_id TEXT,
          last_turn_outcome TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO threads_v4 (id, work_unit_id, provider, runtime_mode, model, title, status, provider_session_id, last_turn_outcome, created_at, updated_at)
          SELECT id, work_unit_id, provider, runtime_mode, model, title, status, provider_session_id, last_turn_outcome, created_at, updated_at FROM threads;
        DROP TABLE threads;
        ALTER TABLE threads_v4 RENAME TO threads;
        CREATE INDEX IF NOT EXISTS threads_by_unit ON threads(work_unit_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS threads_by_project ON threads(project_id, updated_at DESC);
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          repositories_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          parent_task_id TEXT,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          status TEXT NOT NULL,
          repository_root TEXT,
          work_unit_id TEXT REFERENCES work_units(id) ON DELETE SET NULL,
          assignee_thread_id TEXT,
          claims_json TEXT NOT NULL,
          created_by_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS tasks_by_project ON tasks(project_id, updated_at DESC);
        CREATE TABLE IF NOT EXISTS board_entries (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          task_id TEXT,
          actor_json TEXT NOT NULL,
          kind TEXT NOT NULL,
          text TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS board_by_project ON board_entries(project_id, at DESC);
        CREATE TABLE IF NOT EXISTS approvals (
          id TEXT PRIMARY KEY,
          thread_id TEXT NOT NULL,
          project_id TEXT,
          tool_name TEXT NOT NULL,
          summary TEXT NOT NULL,
          input TEXT NOT NULL,
          status TEXT NOT NULL,
          requested_at TEXT NOT NULL,
          resolved_at TEXT,
          resolved_by TEXT
        );
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          role TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS user_tokens (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Version 5: replay checkpoints taken after each managed agent turn.
    version: 5,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS checkpoints (
          id TEXT PRIMARY KEY,
          work_unit_id TEXT NOT NULL REFERENCES work_units(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL,
          thread_id TEXT,
          turn_id TEXT,
          commit_sha TEXT NOT NULL,
          at TEXT NOT NULL,
          label TEXT NOT NULL,
          agent TEXT,
          provider TEXT,
          outcome TEXT,
          files_json TEXT NOT NULL,
          additions INTEGER NOT NULL,
          deletions INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS checkpoints_by_unit ON checkpoints(work_unit_id, seq);
      `);
    },
  },
  {
    // Version 6: contracts, proof reports, adversary rounds, house rules, outcomes, audits.
    version: 6,
    up(database) {
      if (!tableHasColumn(database, 'tasks', 'contract_json')) database.exec('ALTER TABLE tasks ADD COLUMN contract_json TEXT');
      database.exec(`
        CREATE TABLE IF NOT EXISTS reports (
          work_unit_id TEXT NOT NULL REFERENCES work_units(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          json TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (work_unit_id, kind)
        );
        CREATE TABLE IF NOT EXISTS adversary_rounds (
          id TEXT PRIMARY KEY,
          work_unit_id TEXT NOT NULL REFERENCES work_units(id) ON DELETE CASCADE,
          json TEXT NOT NULL,
          started_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS adversary_findings (
          id TEXT PRIMARY KEY,
          work_unit_id TEXT NOT NULL REFERENCES work_units(id) ON DELETE CASCADE,
          round_id TEXT NOT NULL,
          json TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS policies (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS outcomes (
          id TEXT PRIMARY KEY,
          provider TEXT NOT NULL,
          area TEXT NOT NULL,
          work_unit_id TEXT,
          json TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audits (
          work_unit_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          result TEXT NOT NULL,
          by_user TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (work_unit_id, fingerprint)
        );
        CREATE TABLE IF NOT EXISTS user_state (
          user_id TEXT PRIMARY KEY,
          last_seen TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Version 7: views people compose, and per-person preferences.
    version: 7,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS views (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          shared INTEGER NOT NULL,
          json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS preferences (
          user_id TEXT PRIMARY KEY,
          json TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Version 8: per-project settings (auto-attack) and host state (housekeeping reports).
    version: 8,
    up(database) {
      if (!tableHasColumn(database, 'projects', 'settings_json')) database.exec('ALTER TABLE projects ADD COLUMN settings_json TEXT');
      database.exec(`
        CREATE TABLE IF NOT EXISTS host_state (
          key TEXT PRIMARY KEY,
          json TEXT NOT NULL
        );
      `);
    },
  },
];

const parseActor = (value: SqlValue | undefined): Actor | undefined => (value ? JSON.parse(String(value)) as Actor : undefined);

function threadFromRow(row: Record<string, SqlValue>): Thread {
  return {
    id: String(row.id),
    ...(row.work_unit_id ? { workUnitId: String(row.work_unit_id) } : {}),
    role: (row.role ? String(row.role) : 'worker') as Thread['role'],
    ...(row.project_id ? { projectId: String(row.project_id) } : {}),
    ...(row.task_id ? { taskId: String(row.task_id) } : {}),
    ...(row.parent_thread_id ? { parentThreadId: String(row.parent_thread_id) } : {}),
    ...(row.created_by_json ? { createdBy: parseActor(row.created_by_json)! } : {}),
    provider: String(row.provider) as Thread['provider'],
    runtimeMode: String(row.runtime_mode) as Thread['runtimeMode'],
    ...(row.model ? { model: String(row.model) } : {}),
    title: String(row.title),
    status: String(row.status) as Thread['status'],
    ...(row.provider_session_id ? { providerSessionId: String(row.provider_session_id) } : {}),
    ...(row.last_turn_outcome ? { lastTurnOutcome: String(row.last_turn_outcome) as NonNullable<Thread['lastTurnOutcome']> } : {}),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export class WorkspaceStore {
  private readonly database: DatabaseSync;

  constructor(readonly dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true });
    this.database = new DatabaseSync(path.join(dataDirectory, 'review-workspace.db'));
    this.database.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    this.applyMigrations();
    for (const unit of this.listWorkUnits({ includeArchived: true })) {
      if (isWithinPath(this.dataDirectory, unit.worktreePath)) {
        // A failed construction must not leak an open database handle.
        this.database.close();
        throw new Error(
          `Host-owned data directory ${this.dataDirectory} is inside observed worktree ${unit.worktreePath}. ` +
            `Move --data-dir outside any observed repository so a branch cannot alter the checks that judge it.`,
        );
      }
    }
  }

  private applyMigrations(): void {
    const row = this.database.prepare('PRAGMA user_version').get() as { user_version: number };
    const current = Number(row.user_version);
    if (current > DATABASE_SCHEMA_VERSION) {
      throw new Error(`Database schema version ${current} is newer than this host supports (${DATABASE_SCHEMA_VERSION}).`);
    }
    for (const migration of MIGRATIONS) {
      if (migration.version <= current) continue;
      this.database.exec('BEGIN');
      try {
        migration.up(this.database);
        this.database.exec(`PRAGMA user_version = ${migration.version}`);
        this.database.exec('COMMIT');
      } catch (error) {
        this.database.exec('ROLLBACK');
        throw error;
      }
    }
  }

  close(): void {
    this.database.close();
  }

  listWorkUnits(options?: { includeArchived?: boolean }): WorkUnit[] {
    const includeArchived = options?.includeArchived ?? false;
    const rows = this.database
      .prepare(includeArchived ? 'SELECT * FROM work_units ORDER BY created_at' : "SELECT * FROM work_units WHERE visibility != 'archived' ORDER BY created_at")
      .all() as Record<string, SqlValue>[];
    return rows.map((row) => ({
      id: String(row.id),
      kind: String(row.kind) as WorkUnit['kind'],
      task: String(row.task),
      ...(row.agent_label ? { agentLabel: String(row.agent_label) as NonNullable<WorkUnit['agentLabel']> } : {}),
      ...(row.agent_display_name ? { agentDisplayName: String(row.agent_display_name) } : {}),
      repositoryId: String(row.repository_id),
      repositoryRoot: String(row.repository_root),
      worktreePath: String(row.worktree_path),
      branch: String(row.branch),
      baseRef: String(row.base_ref),
      lifecycle: String(row.lifecycle) as WorkUnit['lifecycle'],
      visibility: String(row.visibility) as WorkUnit['visibility'],
      scope: JSON.parse(String(row.scope_json)) as TaskScope,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  }

  getWorkUnit(id: string, options?: { includeArchived?: boolean }): WorkUnit | undefined {
    return this.listWorkUnits(options).find((unit) => unit.id === id);
  }

  saveWorkUnit(workUnit: WorkUnit): void {
    if (isWithinPath(this.dataDirectory, workUnit.worktreePath)) {
      throw new Error(
        `Worktree ${workUnit.worktreePath} contains the host-owned data directory ${this.dataDirectory}. ` +
          `Refusing to register it so a branch cannot alter the checks that judge it.`,
      );
    }
    this.database.prepare(`
      INSERT INTO work_units (
        id, kind, task, agent_label, agent_display_name, repository_id, repository_root,
        worktree_path, branch, base_ref, lifecycle, visibility, scope_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        kind=excluded.kind, task=excluded.task, agent_label=excluded.agent_label,
        agent_display_name=excluded.agent_display_name, repository_id=excluded.repository_id,
        repository_root=excluded.repository_root, worktree_path=excluded.worktree_path,
        branch=excluded.branch, base_ref=excluded.base_ref, lifecycle=excluded.lifecycle,
        scope_json=excluded.scope_json, updated_at=excluded.updated_at
    `).run(
      workUnit.id, workUnit.kind, workUnit.task, workUnit.agentLabel ?? null,
      workUnit.agentDisplayName ?? null, workUnit.repositoryId, workUnit.repositoryRoot,
      workUnit.worktreePath, workUnit.branch, workUnit.baseRef, workUnit.lifecycle,
      workUnit.visibility, JSON.stringify(workUnit.scope), workUnit.createdAt, workUnit.updatedAt,
    );
  }

  unregisterWorkUnit(id: string): boolean {
    return this.database.prepare('DELETE FROM work_units WHERE id = ?').run(id).changes > 0;
  }

  /** Archive or unarchive a single work unit. Returns whether a row changed. */
  setVisibility(id: string, visibility: WorkUnitVisibility): boolean {
    return this.database.prepare('UPDATE work_units SET visibility = ? WHERE id = ?').run(visibility, id).changes > 0;
  }

  /** Bulk archive or unarchive. Returns the ids whose visibility actually changed. */
  setVisibilityMany(ids: readonly string[], visibility: WorkUnitVisibility): string[] {
    const affected: string[] = [];
    const statement = this.database.prepare('UPDATE work_units SET visibility = ? WHERE id = ?');
    for (const id of ids) if (statement.run(visibility, id).changes > 0) affected.push(id);
    return affected;
  }

  listGateDefinitions(repositoryId: string): GateDefinition[] {
    const rows = this.database.prepare('SELECT * FROM gate_definitions WHERE repository_id = ? ORDER BY name').all(repositoryId) as Record<string, SqlValue>[];
    return rows.map((row) => ({
      id: String(row.id),
      repositoryId: String(row.repository_id),
      name: String(row.name),
      program: String(row.program),
      args: JSON.parse(String(row.args_json)) as string[],
      ...(row.cwd ? { cwd: String(row.cwd) } : {}),
      envAllowlist: JSON.parse(String(row.env_allowlist_json)) as string[],
      timeoutMs: Number(row.timeout_ms),
      required: Number(row.required) === 1,
      definitionHash: String(row.definition_hash),
      approvedAt: String(row.approved_at),
    }));
  }

  getGateDefinition(id: string): GateDefinition | undefined {
    const row = this.database.prepare('SELECT repository_id FROM gate_definitions WHERE id = ?').get(id) as { repository_id?: string } | undefined;
    return row?.repository_id ? this.listGateDefinitions(row.repository_id).find((gate) => gate.id === id) : undefined;
  }

  saveGateDefinition(gate: GateDefinition): void {
    this.database.prepare(`
      INSERT INTO gate_definitions (
        id, repository_id, name, program, args_json, cwd, env_allowlist_json,
        timeout_ms, required, definition_hash, approved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, program=excluded.program,
        args_json=excluded.args_json, cwd=excluded.cwd, env_allowlist_json=excluded.env_allowlist_json,
        timeout_ms=excluded.timeout_ms, required=excluded.required,
        definition_hash=excluded.definition_hash, approved_at=excluded.approved_at
    `).run(
      gate.id, gate.repositoryId, gate.name, gate.program, JSON.stringify(gate.args), gate.cwd ?? null,
      JSON.stringify(gate.envAllowlist), gate.timeoutMs, gate.required ? 1 : 0,
      gate.definitionHash, gate.approvedAt,
    );
  }

  removeGateDefinition(id: string): boolean {
    return this.database.prepare('DELETE FROM gate_definitions WHERE id = ?').run(id).changes > 0;
  }

  saveGateRun(run: GateRun): void {
    this.database.prepare(`
      INSERT INTO gate_runs (
        id, gate_id, work_unit_id, status, definition_hash, worktree_fingerprint,
        started_at, finished_at, exit_code, duration_ms, output
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      run.id, run.gateId, run.workUnitId, run.status, run.definitionHash,
      run.worktreeFingerprint, run.startedAt, run.finishedAt ?? null, run.exitCode ?? null,
      run.durationMs ?? null, run.output,
    );
  }

  listGateRuns(workUnitId: string): GateRun[] {
    const rows = this.database.prepare('SELECT * FROM gate_runs WHERE work_unit_id = ? ORDER BY started_at DESC').all(workUnitId) as Record<string, SqlValue>[];
    return rows.map((row) => ({
      id: String(row.id),
      gateId: String(row.gate_id),
      workUnitId: String(row.work_unit_id),
      status: String(row.status) as GateRun['status'],
      definitionHash: String(row.definition_hash),
      worktreeFingerprint: String(row.worktree_fingerprint),
      startedAt: String(row.started_at),
      ...(row.finished_at ? { finishedAt: String(row.finished_at) } : {}),
      ...(row.exit_code !== null ? { exitCode: Number(row.exit_code) } : {}),
      ...(row.duration_ms !== null ? { durationMs: Number(row.duration_ms) } : {}),
      output: String(row.output),
    }));
  }

  reviewedFiles(workUnitId: string): Set<string> {
    const rows = this.database.prepare('SELECT file_path FROM reviewed_files WHERE work_unit_id = ?').all(workUnitId) as { file_path: string }[];
    return new Set(rows.map((row) => row.file_path));
  }

  reviewedFileHashes(workUnitId: string): Map<string, string> {
    const rows = this.database.prepare('SELECT file_path, content_hash FROM reviewed_files WHERE work_unit_id = ?').all(workUnitId) as { file_path: string; content_hash: string }[];
    return new Map(rows.map((row) => [row.file_path, row.content_hash]));
  }

  setFilesReviewed(workUnitId: string, files: readonly { path: string; contentHash: string }[], reviewed: boolean): void {
    const insert = this.database.prepare('INSERT OR REPLACE INTO reviewed_files (work_unit_id, file_path, reviewed_at, content_hash) VALUES (?, ?, ?, ?)');
    const remove = this.database.prepare('DELETE FROM reviewed_files WHERE work_unit_id = ? AND file_path = ?');
    const now = new Date().toISOString();
    for (const file of files) {
      if (reviewed) insert.run(workUnitId, file.path, now, file.contentHash);
      else remove.run(workUnitId, file.path);
    }
  }

  /**
   * Reset reviewed markers whose patch changed and drop markers for files no
   * longer in the change set. Legacy markers without a stored hash are upgraded
   * to the current hash so they stay valid until the patch actually changes.
   * Returns the paths whose review was cleared.
   */
  reconcileReviewedHashes(workUnitId: string, fileHashes: ReadonlyMap<string, string>, currentPaths: readonly string[]): string[] {
    const cleared: string[] = [];
    const current = new Set(currentPaths);
    const setHash = this.database.prepare('UPDATE reviewed_files SET content_hash = ? WHERE work_unit_id = ? AND file_path = ?');
    const remove = this.database.prepare('DELETE FROM reviewed_files WHERE work_unit_id = ? AND file_path = ?');
    for (const [filePath, storedHash] of this.reviewedFileHashes(workUnitId)) {
      if (!current.has(filePath)) {
        remove.run(workUnitId, filePath);
        cleared.push(filePath);
        continue;
      }
      const currentHash = fileHashes.get(filePath) ?? '';
      if (storedHash === '') {
        setHash.run(currentHash, workUnitId, filePath);
      } else if (storedHash !== currentHash) {
        remove.run(workUnitId, filePath);
        cleared.push(filePath);
      }
    }
    return cleared;
  }

  saveThread(thread: Thread): void {
    this.database.prepare(`
      INSERT INTO threads (
        id, work_unit_id, role, project_id, task_id, parent_thread_id, created_by_json,
        provider, runtime_mode, model, title, status,
        provider_session_id, last_turn_outcome, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET runtime_mode=excluded.runtime_mode, model=excluded.model, task_id=excluded.task_id,
        title=excluded.title, status=excluded.status, provider_session_id=excluded.provider_session_id,
        last_turn_outcome=excluded.last_turn_outcome, updated_at=excluded.updated_at
    `).run(
      thread.id, thread.workUnitId ?? null, thread.role, thread.projectId ?? null, thread.taskId ?? null,
      thread.parentThreadId ?? null, thread.createdBy ? JSON.stringify(thread.createdBy) : null, thread.provider, thread.runtimeMode, thread.model ?? null, thread.title,
      thread.status, thread.providerSessionId ?? null, thread.lastTurnOutcome ?? null, thread.createdAt, thread.updatedAt,
    );
  }

  getThread(id: string): Thread | undefined {
    const row = this.database.prepare('SELECT * FROM threads WHERE id = ?').get(id) as Record<string, SqlValue> | undefined;
    return row ? threadFromRow(row) : undefined;
  }

  listProjectThreads(projectId: string): Thread[] {
    const rows = this.database.prepare('SELECT * FROM threads WHERE project_id = ? ORDER BY updated_at DESC').all(projectId) as Record<string, SqlValue>[];
    return rows.map(threadFromRow);
  }

  listThreads(workUnitId?: string): Thread[] {
    const rows = (workUnitId === undefined
      ? this.database.prepare('SELECT * FROM threads ORDER BY updated_at DESC').all()
      : this.database.prepare('SELECT * FROM threads WHERE work_unit_id = ? ORDER BY updated_at DESC').all(workUnitId)) as Record<string, SqlValue>[];
    return rows.map(threadFromRow);
  }

  appendThreadEvent(threadId: string, turnId: string, item: ThreadItem): ThreadEvent {
    const row = this.database.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM thread_events WHERE thread_id = ?').get(threadId) as { seq: number };
    const event: ThreadEvent = { threadId, seq: Number(row.seq) + 1, turnId, at: new Date().toISOString(), item };
    this.database.prepare('INSERT INTO thread_events (thread_id, seq, turn_id, at, item_json) VALUES (?, ?, ?, ?, ?)')
      .run(threadId, event.seq, turnId, event.at, JSON.stringify(item));
    return event;
  }

  listThreadEvents(threadId: string, afterSeq = 0): ThreadEvent[] {
    const rows = this.database.prepare('SELECT * FROM thread_events WHERE thread_id = ? AND seq > ? ORDER BY seq').all(threadId, afterSeq) as Record<string, SqlValue>[];
    return rows.map((row) => ({
      threadId: String(row.thread_id),
      seq: Number(row.seq),
      turnId: String(row.turn_id),
      at: String(row.at),
      item: JSON.parse(String(row.item_json)) as ThreadItem,
    }));
  }

  // --- projects -----------------------------------------------------------

  saveProject(project: Project): void {
    this.database.prepare(`
      INSERT INTO projects (id, name, description, repositories_json, settings_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description,
        repositories_json=excluded.repositories_json, settings_json=excluded.settings_json, updated_at=excluded.updated_at
    `).run(project.id, project.name, project.description, JSON.stringify(project.repositories), project.settings ? JSON.stringify(project.settings) : null, project.createdAt, project.updatedAt);
  }

  listProjects(): Project[] {
    const rows = this.database.prepare('SELECT * FROM projects ORDER BY name COLLATE NOCASE').all() as Record<string, SqlValue>[];
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      description: String(row.description),
      repositories: JSON.parse(String(row.repositories_json)) as string[],
      ...(row.settings_json ? { settings: JSON.parse(String(row.settings_json)) as NonNullable<Project['settings']> } : {}),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  }

  getProject(id: string): Project | undefined {
    return this.listProjects().find((project) => project.id === id);
  }

  deleteProject(id: string): boolean {
    return this.database.prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0;
  }

  // --- tasks --------------------------------------------------------------

  saveTask(task: Task): void {
    this.database.prepare(`
      INSERT INTO tasks (id, project_id, parent_task_id, title, description, status, repository_root, work_unit_id,
        assignee_thread_id, claims_json, created_by_json, created_at, updated_at, contract_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, description=excluded.description, status=excluded.status,
        repository_root=excluded.repository_root, work_unit_id=excluded.work_unit_id,
        assignee_thread_id=excluded.assignee_thread_id, claims_json=excluded.claims_json, updated_at=excluded.updated_at,
        contract_json=excluded.contract_json
    `).run(
      task.id, task.projectId, task.parentTaskId ?? null, task.title, task.description, task.status,
      task.repositoryRoot ?? null, task.workUnitId ?? null, task.assigneeThreadId ?? null,
      JSON.stringify(task.claims), JSON.stringify(task.createdBy), task.createdAt, task.updatedAt,
      task.contract ? JSON.stringify(task.contract) : null,
    );
  }

  listTasks(projectId?: string): Task[] {
    const rows = (projectId === undefined
      ? this.database.prepare('SELECT * FROM tasks ORDER BY created_at').all()
      : this.database.prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at').all(projectId)) as Record<string, SqlValue>[];
    return rows.map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      ...(row.parent_task_id ? { parentTaskId: String(row.parent_task_id) } : {}),
      title: String(row.title),
      description: String(row.description),
      status: String(row.status) as Task['status'],
      ...(row.repository_root ? { repositoryRoot: String(row.repository_root) } : {}),
      ...(row.work_unit_id ? { workUnitId: String(row.work_unit_id) } : {}),
      ...(row.assignee_thread_id ? { assigneeThreadId: String(row.assignee_thread_id) } : {}),
      claims: JSON.parse(String(row.claims_json)) as string[],
      ...(row.contract_json ? { contract: JSON.parse(String(row.contract_json)) as TaskContract } : {}),
      createdBy: parseActor(row.created_by_json)!,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  }

  getTask(id: string): Task | undefined {
    const row = this.database.prepare('SELECT project_id FROM tasks WHERE id = ?').get(id) as { project_id?: string } | undefined;
    return row?.project_id ? this.listTasks(row.project_id).find((task) => task.id === id) : undefined;
  }

  // --- board --------------------------------------------------------------

  addBoardEntry(entry: BoardEntry): void {
    this.database.prepare('INSERT INTO board_entries (id, project_id, task_id, actor_json, kind, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(entry.id, entry.projectId, entry.taskId ?? null, JSON.stringify(entry.actor), entry.kind, entry.text, entry.at);
  }

  listBoardEntries(projectId: string, options: { taskId?: string; limit?: number } = {}): BoardEntry[] {
    const limit = options.limit ?? 100;
    const rows = (options.taskId
      ? this.database.prepare('SELECT * FROM board_entries WHERE project_id = ? AND task_id = ? ORDER BY at DESC, rowid DESC LIMIT ?').all(projectId, options.taskId, limit)
      : this.database.prepare('SELECT * FROM board_entries WHERE project_id = ? ORDER BY at DESC, rowid DESC LIMIT ?').all(projectId, limit)) as Record<string, SqlValue>[];
    return rows.map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      ...(row.task_id ? { taskId: String(row.task_id) } : {}),
      actor: parseActor(row.actor_json)!,
      kind: String(row.kind) as BoardEntry['kind'],
      text: String(row.text),
      at: String(row.at),
    }));
  }

  // --- approvals ----------------------------------------------------------

  saveApproval(approval: Approval): void {
    this.database.prepare(`
      INSERT INTO approvals (id, thread_id, project_id, tool_name, summary, input, status, requested_at, resolved_at, resolved_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status, resolved_at=excluded.resolved_at, resolved_by=excluded.resolved_by
    `).run(
      approval.id, approval.threadId, approval.projectId ?? null, approval.toolName, approval.summary, approval.input,
      approval.status, approval.requestedAt, approval.resolvedAt ?? null, approval.resolvedBy ?? null,
    );
  }

  listApprovals(filter: { status?: Approval['status']; threadId?: string } = {}): Approval[] {
    const rows = this.database.prepare('SELECT * FROM approvals ORDER BY requested_at').all() as Record<string, SqlValue>[];
    return rows
      .map((row): Approval => ({
        id: String(row.id),
        threadId: String(row.thread_id),
        ...(row.project_id ? { projectId: String(row.project_id) } : {}),
        toolName: String(row.tool_name),
        summary: String(row.summary),
        input: String(row.input),
        status: String(row.status) as Approval['status'],
        requestedAt: String(row.requested_at),
        ...(row.resolved_at ? { resolvedAt: String(row.resolved_at) } : {}),
        ...(row.resolved_by ? { resolvedBy: String(row.resolved_by) } : {}),
      }))
      .filter((approval) => (!filter.status || approval.status === filter.status) && (!filter.threadId || approval.threadId === filter.threadId));
  }

  // --- users --------------------------------------------------------------

  saveUser(user: User): void {
    this.database.prepare('INSERT INTO users (id, name, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, role=excluded.role')
      .run(user.id, user.name, user.role, user.createdAt);
  }

  listUsers(): User[] {
    const rows = this.database.prepare('SELECT * FROM users ORDER BY created_at').all() as Record<string, SqlValue>[];
    return rows.map((row) => ({ id: String(row.id), name: String(row.name), role: String(row.role) as User['role'], createdAt: String(row.created_at) }));
  }

  deleteUser(id: string): boolean {
    return this.database.prepare('DELETE FROM users WHERE id = ?').run(id).changes > 0;
  }

  addUserToken(tokenHash: string, userId: string): void {
    this.database.prepare('INSERT INTO user_tokens (token_hash, user_id, created_at) VALUES (?, ?, ?)').run(tokenHash, userId, new Date().toISOString());
  }

  userForToken(tokenHash: string): User | undefined {
    const row = this.database.prepare('SELECT user_id FROM user_tokens WHERE token_hash = ?').get(tokenHash) as { user_id?: string } | undefined;
    return row?.user_id ? this.listUsers().find((user) => user.id === row.user_id) : undefined;
  }

  revokeUserTokens(userId: string): number {
    return Number(this.database.prepare('DELETE FROM user_tokens WHERE user_id = ?').run(userId).changes);
  }

  // --- checkpoints --------------------------------------------------------

  saveCheckpoint(checkpoint: Checkpoint): void {
    this.database.prepare(`
      INSERT INTO checkpoints (id, work_unit_id, seq, thread_id, turn_id, commit_sha, at, label, agent, provider, outcome, files_json, additions, deletions)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      checkpoint.id, checkpoint.workUnitId, Number(checkpoint.id.split(':').at(-1)), checkpoint.threadId ?? null, checkpoint.turnId ?? null,
      checkpoint.commit, checkpoint.at, checkpoint.label, checkpoint.agent ?? null, checkpoint.provider ?? null, checkpoint.outcome ?? null,
      JSON.stringify(checkpoint.files), checkpoint.additions, checkpoint.deletions,
    );
  }

  listCheckpoints(workUnitId: string): Checkpoint[] {
    const rows = this.database.prepare('SELECT * FROM checkpoints WHERE work_unit_id = ? ORDER BY seq').all(workUnitId) as Record<string, SqlValue>[];
    return rows.map((row) => ({
      id: String(row.id),
      workUnitId: String(row.work_unit_id),
      ...(row.thread_id ? { threadId: String(row.thread_id) } : {}),
      ...(row.turn_id ? { turnId: String(row.turn_id) } : {}),
      commit: String(row.commit_sha),
      at: String(row.at),
      label: String(row.label),
      ...(row.agent ? { agent: String(row.agent) } : {}),
      ...(row.provider ? { provider: String(row.provider) as NonNullable<Checkpoint['provider']> } : {}),
      ...(row.outcome ? { outcome: String(row.outcome) as NonNullable<Checkpoint['outcome']> } : {}),
      files: JSON.parse(String(row.files_json)) as string[],
      additions: Number(row.additions),
      deletions: Number(row.deletions),
    }));
  }

  /** Remove checkpoint rows; the caller deletes their refs. */
  deleteCheckpoints(workUnitId: string, ids: readonly string[]): number {
    let removed = 0;
    const statement = this.database.prepare('DELETE FROM checkpoints WHERE work_unit_id = ? AND id = ?');
    for (const id of ids) removed += Number(statement.run(workUnitId, id).changes);
    return removed;
  }

  getHostState<T>(key: string): T | undefined {
    const row = this.database.prepare('SELECT json FROM host_state WHERE key = ?').get(key) as { json?: string } | undefined;
    return row?.json ? JSON.parse(row.json) as T : undefined;
  }

  setHostState(key: string, value: unknown): void {
    this.database.prepare('INSERT OR REPLACE INTO host_state (key, json) VALUES (?, ?)').run(key, JSON.stringify(value));
  }

  /** The most recent files an agent's tool wrote, for live presence on the map. */
  latestToolPaths(threadId: string): { paths: string[]; at: string } | undefined {
    const row = this.database.prepare(`SELECT at, item_json FROM thread_events WHERE thread_id = ? AND item_json LIKE '%"paths":%' ORDER BY seq DESC LIMIT 1`).get(threadId) as { at?: string; item_json?: string } | undefined;
    if (!row?.item_json) return undefined;
    const item = JSON.parse(row.item_json) as { paths?: string[] };
    return item.paths?.length ? { paths: item.paths, at: String(row.at) } : undefined;
  }

  // --- proof, memory, attention -------------------------------------------

  saveReport(workUnitId: string, kind: string, fingerprint: string, value: unknown): void {
    this.database.prepare('INSERT OR REPLACE INTO reports (work_unit_id, kind, fingerprint, json, at) VALUES (?, ?, ?, ?, ?)')
      .run(workUnitId, kind, fingerprint, JSON.stringify(value), new Date().toISOString());
  }

  getReport<T>(workUnitId: string, kind: string): { fingerprint: string; value: T } | undefined {
    const row = this.database.prepare('SELECT fingerprint, json FROM reports WHERE work_unit_id = ? AND kind = ?').get(workUnitId, kind) as { fingerprint?: string; json?: string } | undefined;
    return row?.json ? { fingerprint: String(row.fingerprint), value: JSON.parse(row.json) as T } : undefined;
  }

  saveRound(round: AdversaryRound): void {
    this.database.prepare('INSERT OR REPLACE INTO adversary_rounds (id, work_unit_id, json, started_at) VALUES (?, ?, ?, ?)').run(round.id, round.workUnitId, JSON.stringify(round), round.startedAt);
  }

  listRounds(workUnitId?: string): AdversaryRound[] {
    const rows = (workUnitId
      ? this.database.prepare('SELECT json FROM adversary_rounds WHERE work_unit_id = ? ORDER BY started_at').all(workUnitId)
      : this.database.prepare('SELECT json FROM adversary_rounds ORDER BY started_at').all()) as { json: string }[];
    return rows.map((row) => JSON.parse(row.json) as AdversaryRound);
  }

  saveFinding(finding: AdversaryFinding): void {
    this.database.prepare('INSERT OR REPLACE INTO adversary_findings (id, work_unit_id, round_id, json, at) VALUES (?, ?, ?, ?, ?)').run(finding.id, finding.workUnitId, finding.roundId, JSON.stringify(finding), finding.at);
  }

  listFindings(workUnitId: string): AdversaryFinding[] {
    const rows = this.database.prepare('SELECT json FROM adversary_findings WHERE work_unit_id = ? ORDER BY at').all(workUnitId) as { json: string }[];
    return rows.map((row) => JSON.parse(row.json) as AdversaryFinding);
  }

  savePolicy(policy: Policy): void {
    this.database.prepare('INSERT OR REPLACE INTO policies (id, project_id, json, created_at) VALUES (?, ?, ?, ?)').run(policy.id, policy.projectId ?? null, JSON.stringify(policy), policy.createdAt);
  }

  listPolicies(): Policy[] {
    const rows = this.database.prepare('SELECT json FROM policies ORDER BY created_at').all() as { json: string }[];
    return rows.map((row) => JSON.parse(row.json) as Policy);
  }

  deletePolicy(id: string): boolean {
    return this.database.prepare('DELETE FROM policies WHERE id = ?').run(id).changes > 0;
  }

  saveOutcome(id: string, provider: string, area: string, workUnitId: string | undefined, value: unknown): void {
    this.database.prepare('INSERT OR REPLACE INTO outcomes (id, provider, area, work_unit_id, json, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, provider, area, workUnitId ?? null, JSON.stringify(value), new Date().toISOString());
  }

  listOutcomes<T>(): (T & { provider: string; area: string; at: string })[] {
    const rows = this.database.prepare('SELECT provider, area, json, at FROM outcomes ORDER BY at').all() as { provider: string; area: string; json: string; at: string }[];
    return rows.map((row) => ({ ...(JSON.parse(row.json) as T), provider: row.provider, area: row.area, at: row.at }));
  }

  saveAudit(workUnitId: string, fingerprint: string, result: 'clean' | 'defect', by: string): void {
    this.database.prepare('INSERT OR REPLACE INTO audits (work_unit_id, fingerprint, result, by_user, at) VALUES (?, ?, ?, ?, ?)').run(workUnitId, fingerprint, result, by, new Date().toISOString());
  }

  listAudits(): { workUnitId: string; fingerprint: string; result: 'clean' | 'defect'; at: string }[] {
    const rows = this.database.prepare('SELECT * FROM audits ORDER BY at').all() as Record<string, SqlValue>[];
    return rows.map((row) => ({ workUnitId: String(row.work_unit_id), fingerprint: String(row.fingerprint), result: String(row.result) as 'clean' | 'defect', at: String(row.at) }));
  }

  lastSeen(userId: string): string | undefined {
    const row = this.database.prepare('SELECT last_seen FROM user_state WHERE user_id = ?').get(userId) as { last_seen?: string } | undefined;
    return row?.last_seen;
  }

  markSeen(userId: string, at = new Date().toISOString()): void {
    this.database.prepare('INSERT OR REPLACE INTO user_state (user_id, last_seen) VALUES (?, ?)').run(userId, at);
  }

  countTurnsSince(since: string): number {
    const row = this.database.prepare(`SELECT COUNT(*) AS n FROM thread_events WHERE at > ? AND item_json LIKE '%"kind":"turn-finished"%'`).get(since) as { n: number };
    return Number(row.n);
  }

  // --- views and preferences ----------------------------------------------

  saveView(view: ViewSpec): void {
    this.database.prepare('INSERT OR REPLACE INTO views (id, owner_id, shared, json, updated_at) VALUES (?, ?, ?, ?, ?)').run(view.id, view.ownerId, view.shared ? 1 : 0, JSON.stringify(view), view.updatedAt);
  }

  getView(id: string): ViewSpec | undefined {
    const row = this.database.prepare('SELECT json FROM views WHERE id = ?').get(id) as { json?: string } | undefined;
    return row?.json ? JSON.parse(row.json) as ViewSpec : undefined;
  }

  listViews(): ViewSpec[] {
    const rows = this.database.prepare('SELECT json FROM views ORDER BY json_extract(json, \'$.createdAt\')').all() as { json: string }[];
    return rows.map((row) => JSON.parse(row.json) as ViewSpec);
  }

  deleteView(id: string): boolean {
    return this.database.prepare('DELETE FROM views WHERE id = ?').run(id).changes > 0;
  }

  getPreferences(userId: string): Preferences | undefined {
    const row = this.database.prepare('SELECT json FROM preferences WHERE user_id = ?').get(userId) as { json?: string } | undefined;
    return row?.json ? JSON.parse(row.json) as Preferences : undefined;
  }

  savePreferences(userId: string, preferences: Preferences): void {
    this.database.prepare('INSERT OR REPLACE INTO preferences (user_id, json) VALUES (?, ?)').run(userId, JSON.stringify(preferences));
  }
}
