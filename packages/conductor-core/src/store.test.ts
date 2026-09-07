import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentEntry, TypedActionPlan } from '@review-workspace/conductor-schema';
import { ConductorStore, DATABASE_SCHEMA_VERSION, type FrameworkDefinition } from './store.js';
import { beginRun, markAccepted, transition } from './pipeline.js';

const temporary: string[] = [];
const now = new Date().toISOString();

function agent(id: string, overrides: Partial<AgentEntry> = {}): AgentEntry {
  return {
    id,
    displayName: `Agent ${id}`,
    provider: 'fake-provider',
    model: 'fake-model',
    capabilities: {
      canCreateSession: true,
      canResumeSession: true,
      canForkSession: true,
      canStream: true,
      canCancel: true,
      handlesPermissions: false,
      runtime: 'local',
      auth: 'none',
    },
    roles: ['executor'],
    ...overrides,
  };
}

function framework(id: string, version: number, overrides: Partial<FrameworkDefinition> = {}): FrameworkDefinition {
  return {
    id,
    version,
    body: `body for ${id}@${version}`,
    createdAt: now,
    ...overrides,
  };
}

async function temporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  temporary.push(directory);
  return directory;
}

afterEach(async () => {
  for (const directory of temporary.splice(0)) {
    // Retries matter on Windows, where a just-closed SQLite file can still be
    // held for a moment and the removal would otherwise fail the whole suite.
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('Conductor store schema versioning and migration', () => {
  it('creates a fresh database at the current schema version', async () => {
    const dataDir = await temporaryDirectory('conductor-fresh-');
    const store = new ConductorStore(dataDir);
    store.close();

    const db = new DatabaseSync(path.join(dataDir, 'conductor.db'));
    expect(Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version)).toBe(
      DATABASE_SCHEMA_VERSION,
    );
    db.close();
  });
});

describe('ConductorStore framework registry', () => {
  it('allocates ascending ordinals so an edit never replaces what a run pinned', async () => {
    const store = new ConductorStore(await temporaryDirectory('conductor-frameworks-'));
    const first = store.createFrameworkVersion({ id: 'planner', body: 'first' });
    const second = store.createFrameworkVersion({ id: 'planner', body: 'second' });

    expect([first.version, second.version]).toEqual([1, 2]);
    expect(store.listFrameworkVersions('planner')).toEqual([1, 2]);
    expect(store.getFramework('planner', 1)?.body).toBe('first');
    expect(store.getFramework('planner', 2)?.body).toBe('second');
    store.close();
  });

  it('refuses to rewrite a version that already exists', async () => {
    const store = new ConductorStore(await temporaryDirectory('conductor-frameworks-old-'));
    store.createFrameworkVersion({ id: 'planner', body: 'original' });
    store.createFrameworkVersion({ id: 'planner', body: 'revised' });

    expect(store.getFramework('planner', 1)?.body).toBe('original');
    expect(() => store.putFramework(framework('planner', 1, { body: 'mutated' }))).toThrow(/immutable/);
    expect(store.getFramework('planner', 1)?.body).toBe('original');
    store.close();
  });

  it('resolves the latest version past the ninth, where a text version would sort wrongly', async () => {
    // "10" sorts before "9" lexically. Ordinals are the reason this holds.
    const store = new ConductorStore(await temporaryDirectory('conductor-frameworks-ten-'));
    for (let index = 0; index < 11; index += 1) {
      store.createFrameworkVersion({ id: 'planner', body: `body ${index + 1}` });
    }

    expect(store.listFrameworkVersions('planner').at(-1)).toBe(11);
    expect(store.listFrameworks().find((entry) => entry.id === 'planner')?.version).toBe(11);
    expect(store.listFrameworks().find((entry) => entry.id === 'planner')?.body).toBe('body 11');
    store.close();
  });

  it('reports the newest ordinal as latest even when an older one is written afterwards', async () => {
    // Import can write history out of order. Latest must follow the ordinal,
    // not the write time, or a restored old version would shadow the current one.
    const store = new ConductorStore(await temporaryDirectory('conductor-frameworks-order-'));
    store.putFramework(framework('planner', 2, { body: 'newer' }));
    store.putFramework(framework('planner', 1, { body: 'older' }));

    expect(store.listFrameworks().find((entry) => entry.id === 'planner')?.version).toBe(2);
    expect(store.createFrameworkVersion({ id: 'planner', body: 'next' }).version).toBe(3);
    store.close();
  });
});

describe('ConductorStore persistence', () => {
  it('upserts and removes agents', async () => {
    const store = new ConductorStore(await temporaryDirectory('conductor-agents-'));
    store.upsertAgent(agent('agent-1', { roles: ['executor'] }));
    store.upsertAgent(agent('agent-1', { roles: ['executor', 'reviewer'] }));
    expect(store.listAgents()).toHaveLength(1);
    expect(store.listAgents()[0]?.roles).toEqual(['executor', 'reviewer']);
    expect(store.removeAgent('agent-1')).toBe(true);
    expect(store.removeAgent('agent-1')).toBe(false);
    expect(store.listAgents()).toHaveLength(0);
    store.close();
  });

  it('survives close and reopen', async () => {
    const dataDir = await temporaryDirectory('conductor-reopen-');
    let store = new ConductorStore(dataDir);
    store.upsertAgent(agent('agent-1'));
    store.createFrameworkVersion({ id: 'planner', body: 'body for planner@1' });
    store.createFrameworkVersion({ id: 'planner', body: 'body for planner@2' });
    store.close();

    store = new ConductorStore(dataDir);
    expect(store.listAgents().map((entry) => entry.id)).toEqual(['agent-1']);
    expect(store.listFrameworkVersions('planner')).toEqual([1, 2]);
    expect(store.getFramework('planner', 1)?.body).toBe('body for planner@1');
    store.close();
  });

  it('persists human acceptance across close and reopen', async () => {
    const dataDir = await temporaryDirectory('conductor-accept-');
    const plan: TypedActionPlan = {
      id: 'run-accept', command: 'ship it', createdAt: new Date().toISOString(),
      steps: [{ id: 's1-executor-1', targetAgentId: 'agent-1', message: 'go', dependsOn: [], requiredApprovals: [] }],
    };
    let store = new ConductorStore(dataDir);
    store.upsertAgent(agent('agent-1'));
    const progress = markAccepted(transition(transition(beginRun(plan), 'awaiting-approval'), 'running'), '2026-09-06T12:00:00.000Z');
    store.runs.save(progress);
    store.close();

    store = new ConductorStore(dataDir);
    const reloaded = store.runs.load(plan.id);
    expect(reloaded?.run.acceptedAt).toBe('2026-09-06T12:00:00.000Z');
    // Acceptance is a statement about the operator, not a lifecycle move.
    expect(reloaded?.run.state).toBe('running');
    store.close();
  });
});
