import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentCapabilities, AgentEntry } from '@review-workspace/conductor-schema';
import { RUN_TABLES, RunStore } from './run-store.js';

type SqlValue = string | number | bigint | null;

/** The conductor storage schema version, tracked with SQLite's PRAGMA user_version. */
export const DATABASE_SCHEMA_VERSION = 5;

interface Migration {
  version: number;
  up(database: DatabaseSync): void;
}

const MIGRATIONS: ReadonlyArray<Migration> = [
  {
    // Version 1: the initial conductor registry. Frameworks are keyed by
    // (id, version) so a written version can never be replaced in place.
    version: 1,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          provider TEXT NOT NULL,
          model TEXT NOT NULL,
          vendor_session_id TEXT,
          project_id TEXT,
          worktree_path TEXT,
          capabilities_json TEXT NOT NULL,
          roles_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS frameworks (
          id TEXT NOT NULL,
          version TEXT NOT NULL,
          name TEXT,
          description TEXT,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (id, version)
        );
        CREATE INDEX IF NOT EXISTS frameworks_versions ON frameworks(id, created_at DESC);
      `);
    },
  },  {
    // Version 2: framework versions become store-allocated ordinals.
    //
    // A caller-supplied TEXT version had three linked consequences. Ordering was
    // lexical, so "10" sorted before "9" and the tenth edit of any framework
    // would have become invisible as the latest. "Latest" was resolved by write
    // time, so a version written out of order became latest incorrectly. And
    // allocation was a read-then-write in every caller, which two processes
    // sharing this database could interleave.
    //
    // An INTEGER ordinal allocated inside a transaction removes all three, and
    // makes "the version a run pinned" unambiguous, which the launch contract
    // depends on for reproducibility.
    version: 2,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS frameworks_v2 (
          id TEXT NOT NULL,
          version INTEGER NOT NULL,
          name TEXT,
          description TEXT,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (id, version)
        );
        INSERT OR IGNORE INTO frameworks_v2 (id, version, name, description, body, created_at)
          SELECT id, CAST(version AS INTEGER), name, description, body, created_at FROM frameworks;
        DROP TABLE IF EXISTS frameworks;
        ALTER TABLE frameworks_v2 RENAME TO frameworks;
        CREATE INDEX IF NOT EXISTS frameworks_versions ON frameworks(id, version DESC);
      `);
    },
  },
  {
    // Version 3: durable run records, so a restart can decide what a
    // part-finished run may safely resume. Tables live with the registry
    // because a run pins a framework version and both must survive together.
    version: 3,
    up(database) {
      database.exec(RUN_TABLES);
    },
  },
  {
    // Version 4: human acceptance. `complete` describes the pipeline; only the
    // operator's final acceptance sets `accepted_at`, so a restart can tell a
    // technically finished run from one the operator has actually accepted.
    version: 4,
    up(database) {
      database.exec('ALTER TABLE runs ADD COLUMN accepted_at TEXT');
    },
  },
  {
    // Version 5: run-to-worktree linkage. A run assigns isolated worktrees to
    // writers and registers them with Verify; this table keeps the work unit
    // ids so the Verify surface can identify the exact run and session that
    // produced a change.
    version: 5,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS run_worktrees (
          run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
          worktree_path TEXT NOT NULL,
          work_unit_id TEXT,
          PRIMARY KEY (run_id, worktree_path)
        );
      `);
    },
  },
];

/**
 * A pinned framework definition. The body is the immutable configuration a run
 * pins when it records a framework version, so a later edit can never change
 * what an older run says it ran.
 */
export interface FrameworkDefinition {
  id: string;
  /** Store-allocated ordinal. Callers never choose it; see createFrameworkVersion. */
  version: number;
  name?: string;
  description?: string;
  body: string;
  createdAt: string;
}

export class ConductorStore {
  private readonly database: DatabaseSync;
  /** Durable run records, sharing this database so a run and the framework
   *  version it pinned can never be separated by a partial backup. */
  readonly runs: RunStore;

  constructor(readonly dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true });
    this.database = new DatabaseSync(path.join(dataDirectory, 'conductor.db'));
    this.database.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    this.applyMigrations();
    this.runs = new RunStore(this.database);
  }

  private applyMigrations(): void {
    const row = this.database.prepare('PRAGMA user_version').get() as { user_version: number };
    const current = Number(row.user_version);
    if (current > DATABASE_SCHEMA_VERSION) {
      throw new Error(`Database schema version ${current} is newer than this conductor supports (${DATABASE_SCHEMA_VERSION}).`);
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

  listAgents(): AgentEntry[] {
    const rows = this.database.prepare('SELECT * FROM agents ORDER BY id').all() as Record<string, SqlValue>[];
    return rows.map((row) => this.#rowToAgent(row));
  }

  upsertAgent(agent: AgentEntry): void {
    this.database.prepare(`
      INSERT INTO agents (
        id, display_name, provider, model, vendor_session_id, project_id,
        worktree_path, capabilities_json, roles_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        display_name=excluded.display_name, provider=excluded.provider,
        model=excluded.model, vendor_session_id=excluded.vendor_session_id,
        project_id=excluded.project_id, worktree_path=excluded.worktree_path,
        capabilities_json=excluded.capabilities_json, roles_json=excluded.roles_json
    `).run(
      agent.id, agent.displayName, agent.provider, agent.model, agent.vendorSessionId ?? null,
      agent.projectId ?? null, agent.worktreePath ?? null, JSON.stringify(agent.capabilities),
      JSON.stringify(agent.roles),
    );
  }

  removeAgent(id: string): boolean {
    return this.database.prepare('DELETE FROM agents WHERE id = ?').run(id).changes > 0;
  }

  /**
   * The newest version of each framework, one entry per id, resolved by ordinal
   * rather than write time. Routing consults this when a run pins no version.
   */
  listFrameworks(): FrameworkDefinition[] {
    const rows = this.database
      .prepare('SELECT * FROM frameworks ORDER BY id, version DESC')
      .all() as Record<string, SqlValue>[];
    const latest = new Map<string, FrameworkDefinition>();
    for (const row of rows) {
      const definition = this.#rowToFramework(row);
      if (!latest.has(definition.id)) latest.set(definition.id, definition);
    }
    return [...latest.values()];
  }

  getFramework(id: string, version: number): FrameworkDefinition | undefined {
    const row = this.database.prepare('SELECT * FROM frameworks WHERE id = ? AND version = ?').get(id, version) as
      | Record<string, SqlValue>
      | undefined;
    return row === undefined ? undefined : this.#rowToFramework(row);
  }

  /**
   * Writes a framework version. A version, once written, is immutable: editing
   * means writing a new version, and re-writing an existing one is refused
   * here rather than left to the caller, because historical runs must stay
   * reproducible.
   */
  putFramework(framework: FrameworkDefinition): void {
    const exists = this.database
      .prepare('SELECT 1 FROM frameworks WHERE id = ? AND version = ?')
      .get(framework.id, framework.version);
    if (exists !== undefined) {
      throw new Error(
        `Framework ${framework.id}@${framework.version} already exists; a written version is immutable, so edit by writing a new version.`,
      );
    }
    this.#insertFramework(framework);
  }

  listFrameworkVersions(id: string): number[] {
    const rows = this.database
      .prepare('SELECT version FROM frameworks WHERE id = ? ORDER BY version')
      .all(id) as { version: number }[];
    return rows.map((row) => Number(row.version));
  }

  /**
   * Writes the next version of a framework and returns what was written.
   *
   * Allocation and insert share one immediate transaction, so two processes
   * against this database cannot both read the same maximum and then both write
   * it. This is the only supported way to edit a framework: an existing version
   * is immutable, so an edit is always a new ordinal.
   */
  createFrameworkVersion(input: Omit<FrameworkDefinition, 'version' | 'createdAt'> & { createdAt?: string }): FrameworkDefinition {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const row = this.database
        .prepare('SELECT MAX(version) AS highest FROM frameworks WHERE id = ?')
        .get(input.id) as { highest: number | null } | undefined;
      const version = Number(row?.highest ?? 0) + 1;
      const definition: FrameworkDefinition = {
        ...input,
        version,
        createdAt: input.createdAt ?? new Date().toISOString(),
      };
      this.#insertFramework(definition);
      this.database.exec('COMMIT');
      return definition;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  #insertFramework(framework: FrameworkDefinition): void {
    this.database
      .prepare('INSERT INTO frameworks (id, version, name, description, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(
        framework.id, framework.version, framework.name ?? null, framework.description ?? null,
        framework.body, framework.createdAt,
      );
  }

  #rowToAgent(row: Record<string, SqlValue>): AgentEntry {
    return {
      id: String(row.id),
      displayName: String(row.display_name),
      provider: String(row.provider),
      model: String(row.model),
      ...(row.vendor_session_id ? { vendorSessionId: String(row.vendor_session_id) } : {}),
      ...(row.project_id ? { projectId: String(row.project_id) } : {}),
      ...(row.worktree_path ? { worktreePath: String(row.worktree_path) } : {}),
      capabilities: JSON.parse(String(row.capabilities_json)) as AgentCapabilities,
      roles: JSON.parse(String(row.roles_json)) as AgentEntry['roles'],
    };
  }

  #rowToFramework(row: Record<string, SqlValue>): FrameworkDefinition {
    return {
      id: String(row.id),
      version: Number(row.version),
      ...(row.name ? { name: String(row.name) } : {}),
      ...(row.description ? { description: String(row.description) } : {}),
      body: String(row.body),
      createdAt: String(row.created_at),
    };
  }
}
