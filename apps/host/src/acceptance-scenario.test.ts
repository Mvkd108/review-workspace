import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentCapabilities, AgentEntry, ApprovalKind, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { AgentAdapter } from '@review-workspace/conductor-core';
import { ConductorService } from './conductor-service.js';
import { startServer, type ReviewServer } from './server.js';
import { WorkspaceService } from './workspace-service.js';
import { WorkspaceStore } from './store.js';
import { cleanupTemporary, dataDirectory, jsonRequest, repository } from './test-helpers.js';

/**
 * The manual acceptance scenario, as a test: enter a request, name a specific
 * model, review and approve the plan, dispatch dependent steps, observe the
 * run, produce a real Git change in an isolated worktree, inspect it in Verify,
 * run a trusted check, record a failing finding, complete a correction pass,
 * present final evidence, and wait for explicit human acceptance.
 *
 * The implementer adapter writes to the real worktree, so Verify observes a
 * genuine Git change rather than a fixture.
 */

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

const sessions = new Map<string, string>();

/** Writes a real file into the worktree when asked to implement or correct. */
function writerAdapter(id: string): AgentAdapter {
  return {
    id,
    capabilities: () => capabilities,
    createSession: async ({ cwd }) => { sessions.set(id, cwd); return { sessionId: `${id}-session` }; },
    resumeSession: async () => {},
    async *send(sessionId, message) {
      const cwd = sessions.get(id);
      if (cwd !== undefined && (message.startsWith('Implement') || message.startsWith('Correct'))) {
        await writeFile(path.join(cwd, message.startsWith('Correct') ? 'fix.txt' : 'work.txt'), 'done\n');
      }
      yield { id: `${id}-finished`, runId: '', stepId: '', at: new Date().toISOString(), kind: 'finished' };
    },
    cancel: async () => {},
  };
}

function agent(id: string, roles: AgentEntry['roles']): AgentEntry {
  return { id, displayName: id, provider: 'test', model: id, capabilities, roles };
}

async function scenario() {
  const dataDir = await dataDirectory();
  const worktree = await repository();
  const service = new WorkspaceService(new WorkspaceStore(dataDir));
  services.push(service);
  await service.start();
  const conductor = new ConductorService(dataDir);
  conductors.push(conductor);
  for (const [id, roles] of [['astra', ['controller', 'prompter']], ['terra', ['executor']], ['opus', ['reviewer']]] as const) {
    conductor.store.upsertAgent(agent(id, [...roles]));
    conductor.registerAdapter(id, writerAdapter(id));
  }
  conductor.setWorktreeRegistrar(async (input) => {
    const unit = await service.register({ task: input.task, worktreePath: input.worktreePath, baseRef: input.baseRef });
    return { workUnitId: unit.id };
  });
  const server = await startServer(service, '127.0.0.1', 0, conductor);
  servers.push(server);
  return { service, conductor, server, worktree };
}

async function waitForRun(server: ReviewServer, runId: string, state: string, attempts = 60): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const record = await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${runId}`);
    const current = (JSON.parse(record.text) as { run: { state: string } }).run.state;
    if (current === state) return;
  }
  throw new Error(`run ${runId} did not reach ${state}`);
}

describe('the manual acceptance scenario', () => {
  it('walks request → plan → approve → dispatch → verify → check → finding → correction → acceptance', async () => {
    const { server, worktree } = await scenario();
    const request = 'Use astra to plan, terra to implement, and opus to review: add retry handling';

    // 1. Enter a project request; 2. name a specific model; 3. review the plan.
    const planned = await jsonRequest(server, 'POST', '/api/v1/conductor/plan', { request, worktrees: [worktree] });
    const controller = JSON.parse(planned.text) as { outcome: string; plan?: TypedActionPlan };
    expect(controller.outcome).toBe('plan');
    const plan = controller.plan!;
    expect(plan.steps.map((step) => step.targetAgentId)).toEqual(['astra', 'terra', 'opus']);

    // 4. Approve and dispatch two dependent steps.
    const approvals: ApprovalKind[] = ['planning', 'write', 'command', 'fan-out'];
    const started = await jsonRequest(server, 'POST', '/api/v1/conductor/runs', { plan, approvals });
    expect(started.status).toBe(202);
    const runId = (JSON.parse(started.text) as { runId: string }).runId;
    await waitForRun(server, runId, 'complete');

    // 5. Produce a real Git change in an isolated worktree and 6. inspect it in Verify.
    let views: Array<{ workUnit: { worktreePath: string; id: string }; change: { files: unknown[] } | null }> = [];
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const snapshot = await jsonRequest(server, 'GET', '/api/v1/workspace');
      views = (JSON.parse(snapshot.text) as { workUnits: typeof views }).workUnits;
      const view = views.find((entry) => entry.workUnit.worktreePath === worktree);
      if (view?.change && view.change.files.length > 0) break;
    }
    const view = views.find((entry) => entry.workUnit.worktreePath === worktree);
    expect(view).toBeDefined();
    expect(view!.change?.files.length).toBeGreaterThan(0);
    const unitId = view!.workUnit.id;
    const check = `const fs=require('fs');process.exit(fs.existsSync(process.cwd()+require('path').sep+'fix.txt')?0:1);`;
    const added = await jsonRequest(server, 'POST', `/api/v1/work-units/${unitId}/gates`, {
      name: 'fix check', program: process.execPath, args: ['-e', check], cwd: '.', timeoutMs: 60_000, required: true,
    });
    expect(added.status).toBe(201);
    const gateId = (JSON.parse(added.text) as { id: string }).id;
    const failedRun = await jsonRequest(server, 'POST', `/api/v1/work-units/${unitId}/gates/${gateId}/run`, { force: true });
    expect(JSON.parse(failedRun.text) as { status: string }).toMatchObject({ status: 'failed' });

    // 8. Record a failing review finding as an explicit correction run.
    const correction = await jsonRequest(server, 'POST', '/api/v1/conductor/runs/correct', {
      parentRunId: runId, worktreePath: worktree, summary: 'The fix file is missing.',
    });
    expect(correction.status).toBe(202);
    const correctionRunId = (JSON.parse(correction.text) as { runId: string }).runId;
    await waitForRun(server, correctionRunId, 'complete');

    // 9. The check now passes; 10. present the final evidence and 11. accept.
    const passedRun = await jsonRequest(server, 'POST', `/api/v1/work-units/${unitId}/gates/${gateId}/run`, { force: true });
    expect(JSON.parse(passedRun.text) as { status: string }).toMatchObject({ status: 'passed' });

    const accepted = await jsonRequest(server, 'POST', `/api/v1/conductor/runs/${runId}/accept`);
    expect(accepted.status).toBe(200);
    const record = await jsonRequest(server, 'GET', `/api/v1/conductor/runs/${runId}`);
    expect((JSON.parse(record.text) as { run: { acceptedAt: string; state: string } }).run).toMatchObject({ state: 'complete', acceptedAt: expect.any(String) });
  });
});
