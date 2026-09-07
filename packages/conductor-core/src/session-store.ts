import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SessionIdentity } from './session-identity.js';

/**
 * Where an adapter keeps durable session identities.
 *
 * The conductor run store persists a step's `sessionId` (the serialized
 * identity), but the identity's live state — the vendor session id resolved
 * from the first provider event — must survive the process too. That state
 * belongs on disk, keyed by the operation id, so a genuinely fresh adapter
 * instance can reload the same provider session. An in-memory store exists for
 * protocol simulation only and never satisfies a durable restart.
 */

export interface SessionStore {
  load(opId: string): SessionIdentity | null;
  save(identity: SessionIdentity): void;
  remove(opId: string): void;
}

/** Simulation-only store; durable restarts must use a FileSessionStore. */
export class InMemorySessionStore implements SessionStore {
  readonly #records = new Map<string, SessionIdentity>();

  load(opId: string): SessionIdentity | null {
    const record = this.#records.get(opId);
    return record === undefined ? null : { ...record };
  }

  save(identity: SessionIdentity): void {
    this.#records.set(identity.opId, { ...identity });
  }

  remove(opId: string): void {
    this.#records.delete(opId);
  }
}

function safeName(opId: string): string {
  return opId.replace(/[^A-Za-z0-9._-]/g, '_');
}

/** A directory of one JSON file per session identity. */
export class FileSessionStore implements SessionStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  load(opId: string): SessionIdentity | null {
    try {
      const raw = readFileSync(path.join(this.dir, `${safeName(opId)}.json`), 'utf8');
      const parsed = JSON.parse(raw) as SessionIdentity;
      return parsed;
    } catch {
      return null;
    }
  }

  save(identity: SessionIdentity): void {
    writeFileSync(path.join(this.dir, `${safeName(identity.opId)}.json`), JSON.stringify(identity, null, 2), 'utf8');
  }

  remove(opId: string): void {
    try {
      rmSync(path.join(this.dir, `${safeName(opId)}.json`), { force: true });
    } catch {
      // Nothing to remove.
    }
  }
}
