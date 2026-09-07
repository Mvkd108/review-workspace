import { afterEach, describe, expect, it } from 'vitest';
import type { AgentCapabilities, AgentEntry, ApprovalKind, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { AgentAdapter } from '@review-workspace/conductor-core';
import { ConductorService } from './conductor-service.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceService } from './workspace-service.js';
import { WorkspaceStore } from './store.js';
import { cleanupTemporary, dataDirectory, jsonRequest, repository, temporaryRoot } from './test-helpers.js';

const servers: ReviewServer[] = [];
const services: Array<{ stop(): Promise<void> }> = [];
const conductors: ConductorService[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const service of services.splice(0)) await service.stop();
  for (const conductor of conductors.splice(0)) conductor.close();
  await cleanupTemporary();
});

const capabilities: AgentCapabilities = {
  canCreateSession: true, canResumeSession: true, canForkSession: false,
  canStream: true, canCancel: true, handlesPermissions: true,
  runtime: 'local', auth: 'subscription',
};

function agent(id: string, roles: AgentEntry['roles']): AgentEntry {
  return { id, displayName: id, provider: 'test', model: id, capabilities, roles };
}

function finishingAdapter(id: string): AgentAdapter {
  return {
    id,
    capabilities: () => capabilities,
    createSession: async () => ({ sessionId: `${id}-session` }),
    resumeSession: async () => {},
    async *send() {
      yield { id: `${id}-finished`, runId: '', stepId: '', at: new Date().toISOString(), kind: 'finished' };
    },
    cancel: async () => {},
  };
}

function neverFinishingAdapter(id: string): AgentAdapter {
  return {
    id,
    capabilities: () => capabilities,
    createSession: async () => ({ sessionId: `${id}-session` }),
    resumeSession: async () => {},
    async *send() {
      // The turn stays in flight until cancelled, leaving a dispatched step.
      await new Promise((resolve) => setTimeout(resolve, 30_000));
    },
    cancel: async () => {},
  };
}

async function hostWithCockpit() {
  const dataDir = await dataDirectory();
  const service = new WorkspaceService(new WorkspaceStore(dataDir));
  services.push(service);
  await service.start();
  const conductor = new ConductorService(dataDir);
  conductors.push(conductor);
  for (const [id, roles] of [['astra', ['controller', 'prompter']], ['terra', ['executor']], ['opus', ['reviewer']]] as const) {
    conductor.store.upsertAgent(agent(id, [...roles]));
    conductor.registerAdapter(id, finishingAdapter(id));
  }
  conductor.setWorktreeRegistrar(async (input) => {
    const unit = await service.register({ task: input.task, worktreePath: input.worktreePath, baseRef: input.baseRef });
    return { workUnitId: unit.id };
  });
  const server = await startServer(service, '127.0.0.1', 0, conductor);
  servers.push(server);
  return { service, conductor, server };
}

async function planRequest(server: ReviewServer, request: string, worktrees: string[]) {
  const response = await jsonRequest(server, 'POST', '/api/v1/conductor/plan', { request, worktrees });
  return { status: response.status, body: JSON.parse(response.text) as Record<string, unknown> };
}

describe('the operator cockpit loop', () => {
  it('interprets a request into a validated plan with the exact named models', async () => {
    const { server } = await hostWithCockpit();
    const worktree = await repository();
    const result = await planRequest(server, 'Use astra to plan, terra to implement, and opus to review: add retry handling', [worktree]);
    expect(result.status).toBe(200);
    const plan = result.body.plan as TypedActionPlan;
    expect(plan.steps.map((step) => step.targetAgentId)).toEqual(['astra', 'terra', 'opus']);
    expect(result.body.decision).toMatchObject({ admissible: true });
  });

  it('stops with a question or rejection instead of guessing a model', async () => {
    const { server } = await hostWithCockpit();
    const worktree = await repository();
    const question = await planRequest(server, 'Use astra to plan, ghost to implement, and opus to review: add retry handling', [worktree]);
    expect(question.body.outcome).toBe('rejected');
    const unknownReviewer = await planRequest(server, 'Use astra to plan, terra to implement, and unknown to review: add retry handling', [worktree]);
    expect(unknownReviewer.body.outcome).toBe('rejected');
  });

  it('requires approval before anything dispatches', async () => {
    const { server } = await hostWithCockpit();
    const worktree = await repository();
    const plan = (await planRequest(server, 'Use astra to plan, terra to implement, and opus to review: add retry handling', [worktree])).body.plan as TypedActionPlan;

    const started = await jsonRequest(server, 'POST', '/api/v1/conductor/runs', { plan, approvals: [] });
    expect(started.status).toBe(202);
    const runId = (JSON.parse(started.text) as { runId: string }).runId;
    await new Promise((resolve) => setTimeout(resolve, 150));
    const record = await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${runId}`);
    const progress = JSON.parse(record.text) as { run: { state: string }; steps: Array<{ phase: string }> };
    // Never approved, never dispatched: the step is still pending.
    expect(progress.run.state).toBe('awaiting-approval');
    expect(progress.steps.every((step) => step.phase === 'pending')).toBe(true);
  });

  it('runs two dependent steps, registers the worktree with Verify, and accepts the run', async () => {
    const { server, service } = await hostWithCockpit();
    const worktree = await repository();
    const plan = (await planRequest(server, 'Use astra to plan, terra to implement, and opus to review: add retry handling', [worktree])).body.plan as TypedActionPlan;

    const started = await jsonRequest(server, 'POST', '/api/v1/conductor/runs', { plan, approvals: ['planning', 'write', 'command', 'fan-out'] });
    const runId = (JSON.parse(started.text) as { runId: string }).runId;

    // Wait for completion.
    let state = '';
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const record = await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${runId}`);
      state = (JSON.parse(record.text) as { run: { state: string } }).run.state;
      if (state === 'complete') break;
    }
    expect(state).toBe('complete');

    // Drive-to-Verify: the worktree became a Verify work unit and the linkage
    // names the run.
    const snapshot = await jsonRequest(server, 'GET', '/api/v1/workspace');
    const views = (JSON.parse(snapshot.text) as { workUnits: Array<{ workUnit: { worktreePath: string; id: string } }> }).workUnits;
    const view = views.find((entry) => entry.workUnit.worktreePath === worktree);
    expect(view).toBeDefined();

    const linkage = await jsonRequest(server, 'GET', '/api/v1/conductor/linkage');
    const links = JSON.parse(linkage.text) as Array<{ runId: string; workUnitId: string; sessionId: string | null }>;
    expect(links.some((link) => link.runId === runId && link.workUnitId === view?.workUnit.id)).toBe(true);

    // Technically complete is not human accepted.
    const before = JSON.parse((await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${runId}`)).text) as { run: { acceptedAt?: string } };
    expect(before.run.acceptedAt).toBeUndefined();

    const accepted = await jsonRequest(server, 'POST', `/api/v1/conductor/runs/${runId}/accept`);
    expect(accepted.status).toBe(200);
    const after = JSON.parse((await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${runId}`)).text) as { run: { acceptedAt: string } };
    expect(after.run.acceptedAt).toBeTruthy();

    // Accepting twice is refused.
    const again = await jsonRequest(server, 'POST', `/api/v1/conductor/runs/${runId}/accept`);
    expect(again.status).toBe(409);
  });

  it('creates a correction run from a failed review finding on the same worktree', async () => {
    const { server } = await hostWithCockpit();
    const worktree = await repository();
    const plan = (await planRequest(server, 'Use astra to plan, terra to implement, and opus to review: add retry handling', [worktree])).body.plan as TypedActionPlan;
    const started = await jsonRequest(server, 'POST', '/api/v1/conductor/runs', { plan, approvals: ['planning', 'write', 'command', 'fan-out'] });
    const parentRunId = (JSON.parse(started.text) as { runId: string }).runId;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const record = await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${parentRunId}`);
      if ((JSON.parse(record.text) as { run: { state: string } }).run.state === 'complete') break;
    }

    const correction = await jsonRequest(server, 'POST', '/api/v1/conductor/runs/correct', {
      parentRunId,
      worktreePath: worktree,
      summary: 'The retry still double-sends on timeout.',
    });
    expect(correction.status).toBe(202);
    const correctionRunId = (JSON.parse(correction.text) as { runId: string }).runId;
    const record = await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${correctionRunId}`);
    const progress = JSON.parse(record.text) as { run: { plan: TypedActionPlan } };
    expect(progress.run.plan.parentRunId).toBe(parentRunId);
    expect(progress.run.plan.steps[0]?.worktreePath).toBe(worktree);
  });

  it('surfaces unfinished runs after a restart and keeps their worktree linkage', async () => {
    const dataDir = await dataDirectory();
    const worktree = await repository();

    const build = async (slowTerra = false) => {
      const service = new WorkspaceService(new WorkspaceStore(dataDir));
      services.push(service);
      await service.start();
      const conductor = new ConductorService(dataDir);
      conductors.push(conductor);
      for (const [id, roles] of [['astra', ['controller', 'prompter']], ['terra', ['executor']], ['opus', ['reviewer']]] as const) {
        conductor.store.upsertAgent(agent(id, [...roles]));
        conductor.registerAdapter(id, slowTerra && id === 'terra' ? neverFinishingAdapter(id) : finishingAdapter(id));
      }
      conductor.setWorktreeRegistrar(async (input) => {
        const unit = await service.register({ task: input.task, worktreePath: input.worktreePath, baseRef: input.baseRef });
        return { workUnitId: unit.id };
      });
      const server = await startServer(service, '127.0.0.1', 0, conductor);
      servers.push(server);
      return { service, conductor, server };
    };

    const first = await build(true);
    const plan = (await planRequest(first.server, 'Use astra to plan, terra to implement, and opus to review: add retry handling', [worktree])).body.plan as TypedActionPlan;
    await jsonRequest(first.server, 'POST', '/api/v1/conductor/runs', { plan, approvals: ['planning', 'write', 'command', 'fan-out'] });
    // Let the planner finish and the implementer dispatch (and stay in flight).
    await new Promise((resolve) => setTimeout(resolve, 400));

    // Stop everything, then rebuild the host over the same data directory.
    await first.server.close();
    servers.pop();
    await first.service.stop();
    services.pop();
    first.conductor.close();
    conductors.pop();

    const second = await build();
    const recovery = await jsonRequest(second.server, 'GET', '/api/v1/conductor/recovery');
    const body = JSON.parse(recovery.text) as { resumable: unknown[]; needsDecision: unknown[] };
    // The dispatched implementer step has no recorded outcome, so a restart
    // surfaces it instead of resending it.
    expect(body.resumable.length + body.needsDecision.length).toBeGreaterThan(0);
    const linkage = await jsonRequest(second.server, 'GET', '/api/v1/conductor/linkage');
    const links = JSON.parse(linkage.text) as Array<{ workUnitId: string | null }>;
    expect(links.some((link) => link.workUnitId !== null)).toBe(true);
  });
});

