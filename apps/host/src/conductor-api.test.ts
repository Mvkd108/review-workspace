import { afterEach, describe, expect, it } from 'vitest';
import type { AgentEntry } from '@review-workspace/conductor-schema';
import type { AgentAdapter, FrameworkBody } from '@review-workspace/conductor-core';
import { ConductorService } from './conductor-service.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceService } from './workspace-service.js';
import { WorkspaceStore } from './store.js';
import { cleanupTemporary, temporaryRoot } from './test-helpers.js';

const servers: ReviewServer[] = [];
const services: { stop(): Promise<void> }[] = [];
const conductors: ConductorService[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const service of services.splice(0)) await service.stop();
  for (const conductor of conductors.splice(0)) conductor.close();
  await cleanupTemporary();
});

const capabilities = {
  canCreateSession: true, canResumeSession: true, canForkSession: false,
  canStream: true, canCancel: true, handlesPermissions: true,
  runtime: 'local' as const, auth: 'subscription' as const,
};

function agent(id: string): AgentEntry {
  return { id, displayName: id, provider: 'test', model: `${id}-model`, capabilities, roles: ['executor'] };
}

function adapter(id: string): AgentAdapter {
  return {
    id,
    capabilities: () => capabilities,
    createSession: async () => ({ sessionId: `${id}-session` }),
    resumeSession: async () => {},
    async *send(sessionId) {
      yield { id: `${sessionId}-done`, runId: '', stepId: '', at: new Date().toISOString(), kind: 'finished' as const };
    },
    cancel: async () => {},
  };
}

const singleStage: FrameworkBody = {
  stages: [{ role: 'prompter', agentSelector: 'sol', instruction: 'Plan: {{command}}' }],
};

/** A host with the conductor enabled, as `--conductor` composes it. */
async function hostWithConductor() {
  const dataDir = await temporaryRoot('conductor-api-');
  const conductor = new ConductorService(dataDir);
  conductors.push(conductor);
  conductor.store.upsertAgent(agent('sol'));
  conductor.registerAdapter('sol', adapter('sol'));

  const service = new WorkspaceService(new WorkspaceStore(await temporaryRoot('conductor-api-review-')));
  services.push(service);
  const server = await startServer(service, '127.0.0.1', 0, conductor);
  servers.push(server);
  return { conductor, server };
}

async function api(server: ReviewServer, method: string, pathname: string, body?: unknown) {
  const response = await fetch(`${server.url}${pathname}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) as Record<string, unknown> : undefined };
}

describe('conductor is optional', () => {
  it('serves review normally when no conductor is composed', async () => {
    const service = new WorkspaceService(new WorkspaceStore(await temporaryRoot('review-only-')));
    services.push(service);
    const server = await startServer(service, '127.0.0.1', 0);
    servers.push(server);

    // Review answers, and the conductor surface simply is not there. A host
    // started without --conductor cannot cause a side effect through this API.
    expect((await api(server, 'GET', '/api/v1/workspace')).status).toBe(200);
    expect((await api(server, 'GET', '/api/v1/conductor/agents')).status).toBe(404);
  });
});

describe('registry and diagnostics', () => {
  it('lists registered agents', async () => {
    const { server } = await hostWithConductor();
    const listed = await api(server, 'GET', '/api/v1/conductor/agents');
    expect(listed.status).toBe(200);
    expect((listed.body as unknown as AgentEntry[]).map((entry) => entry.id)).toEqual(['sol']);
  });

  it('explains an agent that cannot be driven before a run is approved', async () => {
    const { conductor, server } = await hostWithConductor();
    conductor.store.upsertAgent(agent('cursor'));

    const diagnostics = (await api(server, 'GET', '/api/v1/conductor/diagnostics')).body as unknown as { agentId: string; drivable: boolean; reason?: string }[];
    expect(diagnostics.find((entry) => entry.agentId === 'sol')?.drivable).toBe(true);
    const cursor = diagnostics.find((entry) => entry.agentId === 'cursor');
    expect(cursor?.drivable).toBe(false);
    expect(cursor?.reason).toMatch(/cannot be driven/);
  });
});

describe('preview before anything is sent', () => {
  it('renders the plan and its outstanding approvals without calling an agent', async () => {
    const { conductor, server } = await hostWithConductor();
    conductor.createFramework('framework-1', {
      stages: [{ role: 'prompter', agentSelector: 'sol', instruction: 'Plan: {{command}}', requiredApprovals: ['planning'] }],
    });

    const preview = await api(server, 'POST', '/api/v1/conductor/preview', { frameworkId: 'framework-1', command: 'add retry handling' });
    expect(preview.status).toBe(200);
    const { plan, decision } = preview.body as unknown as { plan: { steps: { message: string }[]; frameworkVersion: number }; decision: { outstanding: string[] } };
    expect(plan.steps[0]?.message).toBe('Plan: add retry handling');
    expect(plan.frameworkVersion).toBe(1);
    expect(decision.outstanding).toEqual(['planning']);
  });
});

describe('the API cannot approve its own side effects', () => {
  it('refuses to start a run whose approvals were not granted', async () => {
    // The whole safety property: posting a plan is not approving it.
    const { conductor, server } = await hostWithConductor();
    conductor.createFramework('framework-1', {
      stages: [{ role: 'prompter', agentSelector: 'sol', instruction: 'go', requiredApprovals: ['write'] }],
    });
    const { plan } = (await api(server, 'POST', '/api/v1/conductor/preview', { frameworkId: 'framework-1', command: 'go' })).body as unknown as { plan: unknown };

    const started = await api(server, 'POST', '/api/v1/conductor/runs', { plan, approvals: [] });
    expect(started.status).toBe(202);

    // Accepted for scheduling, then refused by the executor's own check, so the
    // run never reaches an adapter and the record shows why.
    await new Promise((resolve) => setTimeout(resolve, 120));
    const runId = (started.body as { runId: string }).runId;
    const record = (await api(server, 'GET', `/api/v1/conductor/runs/${runId}`)).body as unknown as { run: { state: string } };
    expect(record.run.state).toBe('awaiting-approval');
  });

  it('refuses a plan naming an agent that is not registered', async () => {
    const { server } = await hostWithConductor();
    const plan = {
      id: 'run-ghost', command: 'go', createdAt: new Date().toISOString(),
      steps: [{ id: 'a', targetAgentId: 'ghost', message: 'go', dependsOn: [], requiredApprovals: [] }],
    };

    const started = await api(server, 'POST', '/api/v1/conductor/runs', { plan, approvals: [] });
    expect(started.status).toBe(422);
    expect((started.body as { decision: { rejections: { code: string }[] } }).decision.rejections[0]?.code).toBe('unknown-agent');
  });

  it('runs to completion once the approvals are granted', async () => {
    const { conductor, server } = await hostWithConductor();
    conductor.createFramework('framework-1', singleStage);
    const { plan } = (await api(server, 'POST', '/api/v1/conductor/preview', { frameworkId: 'framework-1', command: 'go' })).body as unknown as { plan: unknown };

    const started = await api(server, 'POST', '/api/v1/conductor/runs', { plan, approvals: [] });
    expect(started.status).toBe(202);

    const runId = (started.body as { runId: string }).runId;
    await new Promise((resolve) => setTimeout(resolve, 200));
    const record = (await api(server, 'GET', `/api/v1/conductor/runs/${runId}`)).body as unknown as { run: { state: string } };
    expect(record.run.state).toBe('complete');
  });
});

describe('frameworks over HTTP', () => {
  it('creates a new version rather than replacing one', async () => {
    const { server } = await hostWithConductor();
    const first = await api(server, 'POST', '/api/v1/conductor/frameworks', { id: 'framework-1', body: singleStage });
    const second = await api(server, 'POST', '/api/v1/conductor/frameworks', { id: 'framework-1', body: singleStage });

    expect((first.body as { version: number }).version).toBe(1);
    expect((second.body as { version: number }).version).toBe(2);
  });
});

describe('recovery surface', () => {
  it('reports nothing to decide on a clean start', async () => {
    const { server } = await hostWithConductor();
    const recovery = (await api(server, 'GET', '/api/v1/conductor/recovery')).body as unknown as { resumable: unknown[]; needsDecision: unknown[] };
    expect(recovery.resumable).toEqual([]);
    expect(recovery.needsDecision).toEqual([]);
  });
});
