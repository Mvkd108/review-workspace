import type { AgentEntry, ApprovalKind, RunRecord, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { ControllerResult, RunProgress } from '@review-workspace/conductor-core';
import type { WorkUnitView, WorkspaceSnapshot } from '@review-workspace/schema';
import type {
  AcceptanceResult, ApiLike, ConductorCancelResult, ConductorEvent, ConductorStartResult,
  CorrectionInput, ProviderView, WorktreeLinkage,
} from '../api';
import { ConductorUnavailableError } from '../api';
import type { Fixture } from '../fixtures/workspaces';
import type { ConductorFixture } from '../fixtures/conductor';

/** An in-memory ApiLike that serves a fixture snapshot and mutates on archive. */
export function stubApi(fixture: Fixture, options?: { failWorkspace?: boolean }): ApiLike {
  const makeSnapshot = (views: WorkUnitView[]): WorkspaceSnapshot => ({ ...fixture.snapshot, workUnits: [...views] });
  const activeUnits = fixture.snapshot.workUnits.filter((view) => view.workUnit.visibility !== 'archived');
  const archivedUnits = fixture.snapshot.workUnits.filter((view) => view.workUnit.visibility === 'archived');

  function move(ids: string[], target: WorkUnitView['workUnit']['visibility']) {
    const source = target === 'archived' ? activeUnits : archivedUnits;
    const destination = target === 'archived' ? archivedUnits : activeUnits;
    for (const id of ids) {
      const index = source.findIndex((view) => view.workUnit.id === id);
      if (index >= 0) {
        const [view] = source.splice(index, 1);
        if (view) destination.push({ ...view, workUnit: { ...view.workUnit, visibility: target } });
      }
    }
  }

  /**
   * The conductor fixture is module-level, so every stub starts from its own
   * deep copy: a run answered, cancelled, or started in one test must never
   * leak into the next one through the shared fixture object.
   */
  function cloneProgress(progress: RunProgress): RunProgress {
    return {
      run: {
        ...progress.run,
        plan: { ...progress.run.plan, steps: progress.run.plan.steps.map((step) => ({ ...step })) },
        events: progress.run.events.map((event) => ({ ...event })),
      },
      steps: progress.steps.map((step) => ({ ...step })),
    };
  }

  const conductor = fixture.conductor;
  const runs: RunProgress[] = (conductor?.runs ?? []).map(cloneProgress);
  const available = conductor !== undefined;

  function requireConductor<T>(value: () => T): T {
    if (!available) throw new ConductorUnavailableError();
    return value();
  }

  return {
    workspace: async () => {
      if (options?.failWorkspace) throw new Error('Simulated workspace failure.');
      return makeSnapshot(activeUnits);
    },
    archived: async () => makeSnapshot(archivedUnits),
    register: async () => { throw new Error('The fixture harness is read-only.'); },
    unregister: async (id) => {
      const remove = (list: WorkUnitView[]) => list.filter((view) => view.workUnit.id !== id);
      activeUnits.splice(0, activeUnits.length, ...remove(activeUnits));
      archivedUnits.splice(0, archivedUnits.length, ...remove(archivedUnits));
    },
    archive: async (id) => { move([id], 'archived'); return {}; },
    unarchive: async (id) => { move([id], 'active'); return {}; },
    archiveMany: async (ids) => { move(ids, 'archived'); return { archived: ids }; },
    diff: async () => fixture.diff ?? '',
    fileDiff: async (_id, filePath) => {
      const full = fixture.diff ?? '';
      const section = full.split(/\n(?=diff --git )/).find((candidate) => candidate.includes(filePath));
      return section ?? `diff --git a/${filePath} b/${filePath}\n@@ -1,1 +1,1 @@\n+change to ${filePath}\n`;
    },
    addGate: async () => ({}),
    runGate: async (id, gateId) => ({ id: 'fixture-run', gateId, workUnitId: id, status: 'running', definitionHash: 'fixture', worktreeFingerprint: 'fixture', startedAt: new Date().toISOString(), output: '' }),
    removeGate: async () => undefined,
    setReviewed: async () => ({}),
    events: (_onEvent, onState) => { onState(true); return () => {}; },
    conductorAgents: async () => requireConductor<AgentEntry[]>(() => conductor!.agents),
    conductorDiagnostics: async () => requireConductor(() => conductor!.diagnostics),
    conductorFrameworks: async () => requireConductor(() => conductor!.frameworks),
    conductorPreview: async (frameworkId: string, command: string) => requireConductor(() => {
      const preview = conductor!.preview;
      return { plan: { ...preview.plan, frameworkId, command }, decision: preview.decision };
    }),
    conductorStart: async (plan: TypedActionPlan, approvals: readonly ApprovalKind[]): Promise<ConductorStartResult> => requireConductor(() => {
      const decision = conductor!.preview.decision;
      const missing = decision.outstanding.filter((kind) => !approvals.includes(kind));
      if (missing.length > 0) {
        return { accepted: false, decision, reason: `Missing approval: ${missing.join(', ')}.` };
      }
      const progress: RunProgress = {
        run: { id: plan.id, plan, state: 'awaiting-approval', approvals: [], events: [], startedAt: new Date().toISOString() },
        steps: plan.steps.map((step) => ({ stepId: step.id, phase: 'pending' })),
      };
      runs.unshift(progress);
      return { accepted: true, runId: plan.id, decision };
    }),
    conductorRuns: async () => requireConductor<RunRecord[]>(() => runs.map((progress) => progress.run)),
    conductorRun: async (runId: string) => (available ? runs.find((progress) => progress.run.id === runId) : undefined),
    conductorAnswer: async (runId: string, stepId: string, text: string, approvals: readonly ApprovalKind[] = []): Promise<ConductorStartResult> => requireConductor(() => {
      const progress = runs.find((candidate) => candidate.run.id === runId);
      if (progress === undefined) return { accepted: false, reason: `No run ${runId}.` };
      if (progress.run.state !== 'blocked') return { accepted: false, reason: `Run ${runId} is ${progress.run.state}, not blocked.` };
      const decision = conductor!.preview.decision;
      const missing = decision.outstanding.filter((kind) => !approvals.includes(kind));
      if (missing.length > 0) return { accepted: false, decision, reason: `Missing approval: ${missing.join(', ')}.` };
      // The answer continues the same session the step already holds, so the
      // run finishes rather than dispatching the original message again.
      progress.run.events.push({ id: 'answer-e1', runId, stepId, at: new Date().toISOString(), kind: 'output', text: 'Operator answered.' });
      progress.run.events.push({ id: 'answer-e2', runId, stepId, at: new Date().toISOString(), kind: 'finished' });
      progress.steps = progress.steps.map((step) => (step.stepId === stepId ? { ...step, phase: 'finished', finishedAt: new Date().toISOString() } : step));
      progress.run = { ...progress.run, state: 'complete', finishedAt: new Date().toISOString() };
      return { accepted: true, runId };
    }),
    conductorCancel: async (runId: string): Promise<ConductorCancelResult> => requireConductor(() => {
      const progress = runs.find((candidate) => candidate.run.id === runId);
      if (progress === undefined) return { cancelled: false, reason: `No run ${runId}.` };
      if (progress.run.state !== 'running') return { cancelled: false, reason: 'That run is not currently executing.' };
      progress.run = { ...progress.run, state: 'cancelled', finishedAt: new Date().toISOString() };
      return { cancelled: true };
    }),
    conductorRecovery: async () => requireConductor(() => conductor!.recovery),
    conductorPlan: async (request: string, worktrees: readonly string[]): Promise<ControllerResult> => requireConductor(() => {
      if (conductor!.plan !== undefined) return { ...conductor!.plan, ...(conductor!.plan.outcome === 'plan' ? { plan: { ...conductor!.plan.plan, command: request } } : {}) };
      const preview = conductor!.preview;
      return { outcome: 'plan', plan: { ...preview.plan, command: request }, decision: preview.decision };
    }),
    conductorStartFromRequest: async (request: string, worktrees: readonly string[], approvals: readonly ApprovalKind[]): Promise<ConductorStartResult & { controller?: ControllerResult }> => requireConductor(() => {
      const controller = conductor!.plan ?? { outcome: 'plan' as const, plan: { ...conductor!.preview.plan, command: request }, decision: conductor!.preview.decision };
      if (controller.outcome !== 'plan') return { accepted: false, controller, reason: 'The controller needs a decision before this can run.' };
      const decision = controller.decision;
      const missing = decision.outstanding.filter((kind) => !approvals.includes(kind));
      if (missing.length > 0) return { accepted: false, controller, decision, reason: `Missing approval: ${missing.join(', ')}.` };
      const progress: RunProgress = {
        run: { id: controller.plan.id, plan: controller.plan, state: 'awaiting-approval', approvals: [], events: [], startedAt: new Date().toISOString() },
        steps: controller.plan.steps.map((step) => ({ stepId: step.id, phase: 'pending' })),
      };
      runs.unshift(progress);
      return { accepted: true, runId: controller.plan.id, decision, controller };
    }),
    conductorAccept: async (runId: string): Promise<AcceptanceResult> => requireConductor(() => {
      const progress = runs.find((candidate) => candidate.run.id === runId);
      if (progress === undefined) return { accepted: false, reason: `No run ${runId}.` };
      if (progress.run.state !== 'complete') return { accepted: false, reason: `Run ${runId} is ${progress.run.state}; only a technically complete run can be accepted.` };
      if (progress.run.acceptedAt !== undefined) return { accepted: false, reason: `Run ${runId} was already accepted.` };
      progress.run = { ...progress.run, acceptedAt: new Date().toISOString() };
      return { accepted: true };
    }),
    conductorCorrection: async (input: CorrectionInput): Promise<ConductorStartResult> => requireConductor(() => {
      const plan: TypedActionPlan = {
        id: `correction-${Date.now()}`,
        command: `Correction: ${input.summary}`,
        parentRunId: input.parentRunId,
        createdAt: new Date().toISOString(),
        steps: [{ id: 's1-correction-1', targetAgentId: input.targetAgentId ?? conductor!.agents[0]?.id ?? 'sol', message: `Correct the review finding: ${input.summary}`, dependsOn: [], requiredApprovals: ['write', 'command'], worktreePath: input.worktreePath }],
      };
      const progress: RunProgress = {
        run: { id: plan.id, plan, state: 'awaiting-approval', approvals: [], events: [], startedAt: new Date().toISOString() },
        steps: plan.steps.map((step) => ({ stepId: step.id, phase: 'pending' })),
      };
      runs.unshift(progress);
      return { accepted: true, runId: plan.id };
    }),
    conductorLinkage: async (): Promise<WorktreeLinkage[]> => requireConductor(() => conductor!.linkages ?? []),
    conductorProviders: async (): Promise<ProviderView[]> => requireConductor(() => {
      if (conductor!.providers !== undefined) return conductor!.providers;
      const agents = conductor!.agents;
      const defaults = { planner: agents[0]?.id ?? '', implementer: agents[0]?.id ?? '', reviewer: agents[0]?.id ?? '' };
      return [{
        provider: agents[0]?.provider ?? 'openai',
        healthy: true,
        auth: agents[0]?.capabilities.auth ?? 'none',
        runtime: agents[0]?.capabilities.runtime ?? 'local',
        modelCount: agents.length,
        models: agents.map((agent) => ({ id: agent.model, displayName: agent.displayName, isDefault: agent.id === defaults.implementer, hidden: false, drivable: true })),
        defaults,
      }];
    }),
    conductorEvents: (onEvent: (event: ConductorEvent) => void, onState: (connected: boolean) => void) => {
      onState(true);
      if (!available) return () => {};
      const timers = (conductor!.simulateLive ?? []).map((simulation, index) => setTimeout(() => {
        const progress = runs.find((candidate) => candidate.run.id === simulation.runId);
        if (progress === undefined) return;
        const terminal = simulation.to === 'complete' || simulation.to === 'cancelled' || simulation.to === 'failed';
        progress.steps = progress.steps.map((step) => ({ ...step, phase: 'finished' }));
        progress.run = { ...progress.run, state: simulation.to, ...(terminal ? { finishedAt: new Date().toISOString() } : {}) };
        onEvent({ type: 'conductor.run', seq: index + 1, run: progress.run });
      }, 0));
      return () => timers.forEach((timer) => clearTimeout(timer));
    },
  };
}
