import { WORKSPACE_SCHEMA_VERSION } from '@review-workspace/schema';
import type { AgentCapabilities, AgentEntry, ApprovalKind, RunRecord, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { ControllerResult, FrameworkDefinition, Lease, PlanDecision, RunProgress } from '@review-workspace/conductor-core';
import type { ConductorDiagnosticsEntry, ProviderView, WorktreeLinkage } from '../api';

/**
 * Conductor fixtures for the harness and the command-center tests.
 *
 * The review fixtures describe observable worktree state; these describe the
 * control half's states. The workspace snapshot behind them is empty because
 * the command center replaces the review layout while it is open, and the
 * harness still needs a well-formed snapshot to render.
 */

const CONDUCTOR_SNAPSHOT = { schemaVersion: WORKSPACE_SCHEMA_VERSION, seq: 1, generatedAt: new Date().toISOString(), workUnits: [] };

const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

export interface ConductorSimulation {
  /** After subscribe, transition the named run and publish a `conductor.run` event. */
  runId: string;
  to: RunRecord['state'];
}

export interface ConductorFixture {
  agents: AgentEntry[];
  diagnostics: ConductorDiagnosticsEntry[];
  frameworks: FrameworkDefinition[];
  preview: { plan: TypedActionPlan; decision: PlanDecision };
  runs: RunProgress[];
  recovery: { resumable: RunRecord[]; needsDecision: { run: RunRecord; ambiguousStepIds: string[] }[]; reapedLeases: Lease[] };
  /** Canned controller interpretation for the cockpit composer. */
  plan?: ControllerResult;
  /** Connected providers and models for the providers panel. */
  providers?: ProviderView[];
  /** Drive-to-Verify linkage shown on review details. */
  linkages?: WorktreeLinkage[];
  /** Live-event script, pushed over the fake SSE after the command center subscribes. */
  simulateLive?: ConductorSimulation[];
}

export const CONDUCTOR_CAPABILITIES: AgentCapabilities = {
  canCreateSession: true,
  canResumeSession: true,
  canForkSession: false,
  canStream: true,
  canCancel: true,
  handlesPermissions: true,
  runtime: 'local',
  auth: 'subscription',
};

const SOL: AgentEntry = {
  id: 'sol',
  displayName: 'Sol',
  provider: 'OpenAI',
  model: 'GPT-5.6 Sol',
  capabilities: CONDUCTOR_CAPABILITIES,
  roles: ['prompter', 'reviewer', 'executor', 'controller'],
};

/** Framework-1 pins Sol in every role; see LAUNCH_CONTRACT's pivot test. */
const FRAMEWORK_1: FrameworkDefinition = {
  id: 'framework-1',
  version: 1,
  name: 'Framework-1',
  body: JSON.stringify({
    stages: [
      { role: 'prompter', agentSelector: 'sol', instruction: 'Plan: {{command}}', requiredApprovals: ['planning'] },
      { role: 'executor', agentSelector: 'sol', instruction: 'Implement: {{command}}', requiredApprovals: ['write', 'command'] },
      { role: 'reviewer', agentSelector: 'sol', instruction: 'Review the change for {{command}}' },
    ],
    worktreePaths: ['C:\\projects\\repo\\worktrees\\impl-1'],
  }),
  createdAt: '2026-09-04T00:00:00.000Z',
};

const WORKTREE = 'C:\\projects\\repo\\worktrees\\impl-1';

function previewPlan(command: string): TypedActionPlan {
  return {
    id: 'plan-1',
    command,
    frameworkId: 'framework-1',
    frameworkVersion: 1,
    createdAt: '2026-09-04T00:00:00.000Z',
    steps: [
      { id: 's1-prompter', targetAgentId: 'sol', message: `Plan: ${command}`, dependsOn: [], requiredApprovals: ['planning'] },
      { id: 's2-executor-1', targetAgentId: 'sol', message: `Implement: ${command}`, dependsOn: ['s1-prompter'], requiredApprovals: ['write', 'command'], worktreePath: WORKTREE },
      { id: 's3-reviewer', targetAgentId: 'sol', message: `Review the change for ${command}`, dependsOn: ['s2-executor-1'], requiredApprovals: [] },
    ],
  };
}

const APPROVAL_PREVIEW_DECISION: PlanDecision = {
  admissible: true,
  rejections: [],
  outstanding: ['planning', 'write', 'command'],
  preApproved: [],
};

function controllerPlan(): ControllerResult {
  return { outcome: 'plan', plan: previewPlan('add retry handling'), decision: APPROVAL_PREVIEW_DECISION };
}

const SOL_PROVIDER: ProviderView = {
  provider: 'openai',
  healthy: true,
  auth: 'subscription',
  runtime: 'cloud',
  modelCount: 1,
  models: [{ id: 'gpt-5.6-sol', displayName: 'Sol (Codex)', isDefault: true, hidden: false, drivable: true }],
  defaults: { planner: 'sol', implementer: 'sol', reviewer: 'sol' },
};

/** The structural refusal a plan with an unregistered target produces. */
const REJECTION_PREVIEW_DECISION: PlanDecision = {
  admissible: false,
  rejections: [{ code: 'unknown-agent', stepId: 's1-prompter', detail: 'No registered agent ghost. Register it or choose a substitute; the controller must not pick one silently.' }],
  outstanding: [],
  preApproved: [],
};

function plan(command: string, stepApprovals: Record<string, ApprovalKind[]>, id: string): TypedActionPlan {
  return {
    id, command, frameworkId: 'framework-1', frameworkVersion: 1, createdAt: minutesAgo(30),
    steps: [
      { id: 's1-prompter', targetAgentId: 'sol', message: `Plan: ${command}`, dependsOn: [], requiredApprovals: stepApprovals['s1-prompter'] ?? ['planning'] },
      { id: 's2-executor-1', targetAgentId: 'sol', message: `Implement: ${command}`, dependsOn: ['s1-prompter'], requiredApprovals: stepApprovals['s2-executor-1'] ?? ['write', 'command'], worktreePath: WORKTREE },
    ],
  };
}

function blockedRun(): RunProgress {
  const runPlan = plan('add retry handling', { 's1-prompter': ['planning'], 's2-executor-1': ['write', 'command'] }, 'run-blocked');
  return {
    run: {
      id: 'run-blocked', plan: runPlan, state: 'blocked', approvals: [], startedAt: minutesAgo(9),
      events: [
        { id: 'blocked-e1', runId: 'run-blocked', stepId: 's1-prompter', at: minutesAgo(8), kind: 'started' },
        { id: 'blocked-e2', runId: 'run-blocked', stepId: 's1-prompter', at: minutesAgo(8), kind: 'finished' },
        { id: 'blocked-e3', runId: 'run-blocked', stepId: 's2-executor-1', at: minutesAgo(7), kind: 'started' },
        { id: 'blocked-e4', runId: 'run-blocked', stepId: 's2-executor-1', at: minutesAgo(6), kind: 'output', text: 'Before writing the retry, one question from the executor:' },
        { id: 'blocked-e5', runId: 'run-blocked', stepId: 's2-executor-1', at: minutesAgo(6), kind: 'question', text: 'Should the retry also cover WebSocket reconnects?' },
      ],
    },
    steps: [
      { stepId: 's1-prompter', phase: 'finished', dispatchedAt: minutesAgo(8), finishedAt: minutesAgo(8), sessionId: 'sess-prompter-1' },
      { stepId: 's2-executor-1', phase: 'dispatched', dispatchedAt: minutesAgo(7), sessionId: 'sess-impl-1' },
    ],
  };
}

function runningRun(): RunProgress {
  const runPlan = plan('add retry handling', { 's1-prompter': ['planning'], 's2-executor-1': ['write', 'command'] }, 'run-running');
  return {
    run: {
      id: 'run-running', plan: runPlan, state: 'running', approvals: [], startedAt: minutesAgo(4),
      events: [
        { id: 'run-e1', runId: 'run-running', stepId: 's1-prompter', at: minutesAgo(4), kind: 'started' },
        { id: 'run-e2', runId: 'run-running', stepId: 's1-prompter', at: minutesAgo(3), kind: 'output', text: 'Plan: add retry handling, three steps.' },
        { id: 'run-e3', runId: 'run-running', stepId: 's1-prompter', at: minutesAgo(3), kind: 'finished' },
        { id: 'run-e4', runId: 'run-running', stepId: 's2-executor-1', at: minutesAgo(2), kind: 'started' },
      ],
    },
    steps: [
      { stepId: 's1-prompter', phase: 'finished', dispatchedAt: minutesAgo(4), finishedAt: minutesAgo(3), sessionId: 'sess-prompter-1' },
      { stepId: 's2-executor-1', phase: 'dispatched', dispatchedAt: minutesAgo(2), sessionId: 'sess-impl-1' },
    ],
  };
}

function completedRun(): RunProgress {
  const runPlan = plan('harden the health endpoint', { 's1-prompter': ['planning'], 's2-executor-1': ['write', 'command'] }, 'run-complete');
  return {
    run: {
      id: 'run-complete', plan: runPlan, state: 'complete', approvals: [], startedAt: minutesAgo(18), finishedAt: minutesAgo(2),
      events: [
        { id: 'done-e1', runId: 'run-complete', stepId: 's1-prompter', at: minutesAgo(17), kind: 'started' },
        { id: 'done-e2', runId: 'run-complete', stepId: 's1-prompter', at: minutesAgo(17), kind: 'finished' },
        { id: 'done-e3', runId: 'run-complete', stepId: 's2-executor-1', at: minutesAgo(16), kind: 'started' },
        { id: 'done-e4', runId: 'run-complete', stepId: 's2-executor-1', at: minutesAgo(3), kind: 'finished' },
      ],
    },
    steps: [
      { stepId: 's1-prompter', phase: 'finished', dispatchedAt: minutesAgo(17), finishedAt: minutesAgo(17), sessionId: 'sess-prompter-1' },
      { stepId: 's2-executor-1', phase: 'finished', dispatchedAt: minutesAgo(16), finishedAt: minutesAgo(3), sessionId: 'sess-impl-1' },
    ],
  };
}

function failedRun(): RunProgress {
  const runPlan = plan('migrate the session store', { 's1-prompter': ['planning'], 's2-executor-1': ['write', 'command'] }, 'run-failed');
  return {
    run: {
      id: 'run-failed', plan: runPlan, state: 'failed', approvals: [], startedAt: minutesAgo(25), finishedAt: minutesAgo(2),
      events: [
        { id: 'fail-e1', runId: 'run-failed', stepId: 's1-prompter', at: minutesAgo(24), kind: 'started' },
        { id: 'fail-e2', runId: 'run-failed', stepId: 's1-prompter', at: minutesAgo(24), kind: 'finished' },
        { id: 'fail-e3', runId: 'run-failed', stepId: 's2-executor-1', at: minutesAgo(20), kind: 'started' },
        { id: 'fail-e4', runId: 'run-failed', stepId: 's2-executor-1', at: minutesAgo(2), kind: 'failed', text: 'The adapter could not create a session for the worktree.' },
      ],
    },
    steps: [
      { stepId: 's1-prompter', phase: 'finished', dispatchedAt: minutesAgo(24), finishedAt: minutesAgo(24), sessionId: 'sess-prompter-1' },
      { stepId: 's2-executor-1', phase: 'failed', dispatchedAt: minutesAgo(20), finishedAt: minutesAgo(2), sessionId: 'sess-impl-1' },
    ],
  };
}

function ambiguousRun(): RunRecord {
  const runPlan = plan('migrate the session store', { 's1-prompter': ['planning'], 's2-executor-1': ['write', 'command'] }, 'run-ambiguous');
  return { id: 'run-ambiguous', plan: runPlan, state: 'running', approvals: [], startedAt: minutesAgo(45), events: [] };
}

export const conductorFixtures: { name: string; description: string; conductor: ConductorFixture }[] = [
  {
    name: 'Command center · failed run',
    description: 'An implementer step failed terminally. The failure and its next action are shown distinctly from blocked or waiting runs.',
    conductor: {
      agents: [SOL],
      diagnostics: [{ agentId: 'sol', registered: true, drivable: true }],
      frameworks: [FRAMEWORK_1],
      preview: { plan: previewPlan('add retry handling'), decision: APPROVAL_PREVIEW_DECISION },
      plan: controllerPlan(),
      providers: [SOL_PROVIDER],
      linkages: [],
      runs: [failedRun()],
      recovery: { resumable: [], needsDecision: [], reapedLeases: [] },
    },
  },
  {
    name: 'Command center · awaiting approval',
    description: 'A previewed plan needs planning, write, and command approval. Granting all three starts the run; a missing one is refused.',
    conductor: {
      agents: [SOL],
      diagnostics: [{ agentId: 'sol', registered: true, drivable: true }],
      frameworks: [FRAMEWORK_1],
      preview: { plan: previewPlan('add retry handling'), decision: APPROVAL_PREVIEW_DECISION },
      plan: controllerPlan(),
      providers: [SOL_PROVIDER],
      linkages: [],
      runs: [completedRun()],
      recovery: { resumable: [], needsDecision: [], reapedLeases: [] },
    },
  },
  {
    name: 'Command center · blocked question',
    description: 'The implementer asked whether the retry covers WebSocket reconnects and the run blocked on the operator. Answering continues it.',
    conductor: {
      agents: [SOL],
      diagnostics: [{ agentId: 'sol', registered: true, drivable: true }],
      frameworks: [FRAMEWORK_1],
      preview: { plan: previewPlan('add retry handling'), decision: APPROVAL_PREVIEW_DECISION },
      runs: [blockedRun(), completedRun()],
      recovery: { resumable: [], needsDecision: [], reapedLeases: [] },
    },
  },
  {
    name: 'Command center · running',
    description: 'A run is dispatching to the implementer. Cancel stops it at the next step boundary; a simulated event advances it live.',
    conductor: {
      agents: [SOL],
      diagnostics: [{ agentId: 'sol', registered: true, drivable: true }],
      frameworks: [FRAMEWORK_1],
      preview: { plan: previewPlan('add retry handling'), decision: APPROVAL_PREVIEW_DECISION },
      runs: [runningRun(), completedRun()],
      recovery: { resumable: [], needsDecision: [], reapedLeases: [] },
      simulateLive: [{ runId: 'run-running', to: 'complete' }],
    },
  },
  {
    name: 'Command center · recovery decision',
    description: 'A restart found a dispatched step with no recorded outcome. It is surfaced, not resent: nothing on disk says whether the message arrived.',
    conductor: {
      agents: [SOL],
      diagnostics: [{ agentId: 'sol', registered: true, drivable: true }],
      frameworks: [FRAMEWORK_1],
      preview: { plan: previewPlan('add retry handling'), decision: APPROVAL_PREVIEW_DECISION },
      runs: [completedRun()],
      recovery: {
        resumable: [],
        needsDecision: [{ run: ambiguousRun(), ambiguousStepIds: ['s2-executor-1'] }],
        reapedLeases: [],
      },
    },
  },
  {
    name: 'Command center · refusal and diagnostics',
    description: 'A plan naming an unregistered target is refused before anything is sent, and a registered agent without an adapter is explained.',
    conductor: {
      agents: [SOL],
      diagnostics: [
        { agentId: 'sol', registered: true, drivable: true },
        { agentId: 'cursor', registered: true, drivable: false, reason: 'No adapter is installed for this agent, so it cannot be driven. It can still be observed through the review half.' },
      ],
      frameworks: [FRAMEWORK_1],
      preview: { plan: previewPlan('add retry handling'), decision: APPROVAL_PREVIEW_DECISION },
      plan: { outcome: 'plan', plan: previewPlan('add retry handling'), decision: REJECTION_PREVIEW_DECISION },
      runs: [],
      recovery: { resumable: [], needsDecision: [], reapedLeases: [] },
    },
  },
];

export function conductorFixtureByName(name: string): ConductorFixture | undefined {
  return conductorFixtures.find((fixture) => fixture.name === name)?.conductor;
}

export { CONDUCTOR_SNAPSHOT };
