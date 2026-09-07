import type {
  AgentEntry,
  ApprovalKind,
  NormalizedEvent,
  RunRecord,
  TypedActionPlan,
} from '@review-workspace/conductor-schema';
import type { FrameworkDefinition, Lease, PlanDecision, RunProgress, ControllerResult } from '@review-workspace/conductor-core';
import type {
  GateDefinitionInput,
  GateRun,
  WorkUnit,
  WorkUnitRegistration,
  WorkspaceEvent,
  WorkspaceSnapshot,
} from '@review-workspace/schema';

/**
 * A host started without `--conductor` owns none of the conductor surface. The
 * first probe answers a JSON 404 in the test environment, but a built host
 * serves the SPA shell (200 with HTML) for unknown routes. The command center
 * treats both as "conductor not enabled" rather than as an error.
 */
export class ConductorUnavailableError extends Error {
  constructor() {
    super('The conductor is not enabled on this host.');
    this.name = 'ConductorUnavailableError';
  }
}

export interface ConductorDiagnosticsEntry {
  agentId: string;
  registered: true;
  drivable: boolean;
  reason?: string;
}

export interface ConductorStartResult {
  accepted: boolean;
  runId?: string;
  /** Present when the policy engine refused; the operator sees exactly what is missing. */
  decision?: PlanDecision;
  reason?: string;
}

export interface ConductorCancelResult {
  cancelled: boolean;
  reason?: string;
}

export interface ConductorRecovery {
  resumable: RunRecord[];
  needsDecision: { run: RunRecord; ambiguousStepIds: string[] }[];
  reapedLeases: Lease[];
}

/** The sequenced conductor events a reconnecting client can miss and refetch. */
export type ConductorEvent =
  | { type: 'conductor.run'; seq: number; run: RunRecord }
  | { type: 'conductor.event'; seq: number; runId: string; event: NormalizedEvent };

/** Drive-to-Verify: which run and session produced each Verify work unit. */
export interface WorktreeLinkage {
  runId: string;
  worktreePath: string;
  workUnitId: string | null;
  sessionId: string | null;
}

/** A connected provider and its dynamically discovered models. */
export interface ProviderView {
  provider: string;
  healthy: boolean;
  auth: string;
  runtime: string;
  modelCount: number;
  models: Array<{ id: string; displayName: string; isDefault: boolean; hidden: boolean; drivable: boolean; reason?: string }>;
  defaults: { planner: string; implementer: string; reviewer: string };
}

export interface CorrectionInput {
  parentRunId: string;
  worktreePath: string;
  summary: string;
  targetAgentId?: string;
  approvals?: readonly ApprovalKind[];
}

export interface AcceptanceResult {
  accepted: boolean;
  reason?: string;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...options?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: response.statusText })) as { error?: string };
    throw new Error(body.error || response.statusText);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/**
 * The conductor surface returns structured bodies on 4xx/5xx (a refused plan,
 * a run that cannot cancel) that the UI must read rather than turn into a bare
 * throw. This keeps status and body together.
 *
 * Two absences look different: a host composed without `--conductor` answers
 * 404 in the test environment, but the built host serves the SPA shell (200
 * with HTML) for unknown routes. Both mean "conductor not enabled", so a body
 * that is not JSON is treated exactly like a 404.
 */
async function conductorRequest<T>(path: string, options?: RequestInit): Promise<{ status: number; body: T | undefined }> {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...options?.headers },
  });
  const text = await response.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  return { status: response.status, body: body as T | undefined };
}

async function requireConductor<T>(path: string, options?: RequestInit): Promise<T> {
  const result = await conductorRequest<T>(path, options);
  if (result.status === 404 || result.body === undefined) throw new ConductorUnavailableError();
  return result.body;
}

export interface ApiLike {
  workspace(): Promise<WorkspaceSnapshot>;
  archived(): Promise<WorkspaceSnapshot>;
  register(input: WorkUnitRegistration): Promise<WorkUnit>;
  unregister(id: string): Promise<void>;
  archive(id: string): Promise<unknown>;
  unarchive(id: string): Promise<unknown>;
  archiveMany(ids: string[]): Promise<{ archived: string[] }>;
  diff(id: string): Promise<string>;
  fileDiff(id: string, filePath: string): Promise<string>;
  addGate(id: string, input: GateDefinitionInput): Promise<unknown>;
  runGate(id: string, gateId: string): Promise<GateRun>;
  removeGate(id: string, gateId: string): Promise<void>;
  setReviewed(id: string, files: string[], reviewed: boolean): Promise<unknown>;
  events(onEvent: (event: WorkspaceEvent) => void, onState: (connected: boolean) => void): () => void;
  conductorAgents(): Promise<AgentEntry[]>;
  conductorDiagnostics(): Promise<ConductorDiagnosticsEntry[]>;
  conductorFrameworks(): Promise<FrameworkDefinition[]>;
  conductorPreview(frameworkId: string, command: string): Promise<{ plan: TypedActionPlan; decision: PlanDecision }>;
  conductorStart(plan: TypedActionPlan, approvals: readonly ApprovalKind[]): Promise<ConductorStartResult>;
  conductorRuns(): Promise<RunRecord[]>;
  conductorRun(runId: string): Promise<RunProgress | undefined>;
  conductorAnswer(runId: string, stepId: string, text: string, approvals?: readonly ApprovalKind[]): Promise<ConductorStartResult>;
  conductorCancel(runId: string): Promise<ConductorCancelResult>;
  conductorRecovery(): Promise<ConductorRecovery>;
  conductorPlan(request: string, worktrees: readonly string[]): Promise<ControllerResult>;
  conductorStartFromRequest(request: string, worktrees: readonly string[], approvals: readonly ApprovalKind[]): Promise<ConductorStartResult & { controller?: ControllerResult }>;
  conductorAccept(runId: string): Promise<AcceptanceResult>;
  conductorCorrection(input: CorrectionInput): Promise<ConductorStartResult>;
  conductorLinkage(): Promise<WorktreeLinkage[]>;
  conductorProviders(): Promise<ProviderView[]>;
  conductorEvents(onEvent: (event: ConductorEvent) => void, onState: (connected: boolean) => void): () => void;
}

export const api: ApiLike = {
  workspace: () => request<WorkspaceSnapshot>('/workspace'),
  archived: () => request<WorkspaceSnapshot>('/work-units/archived'),
  register: (input: WorkUnitRegistration) => request<WorkUnit>('/work-units', { method: 'POST', body: JSON.stringify(input) }),
  unregister: (id: string) => request<void>(`/work-units/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  archive: (id: string) => request(`/work-units/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
  unarchive: (id: string) => request(`/work-units/${encodeURIComponent(id)}/unarchive`, { method: 'POST' }),
  archiveMany: (ids: string[]) => request<{ archived: string[] }>('/work-units/archive', { method: 'POST', body: JSON.stringify({ ids }) }),
  diff: async (id: string) => {
    const response = await fetch(`/api/v1/work-units/${encodeURIComponent(id)}/diff`);
    if (!response.ok) throw new Error((await response.json() as { error: string }).error);
    return response.text();
  },
  fileDiff: async (id: string, filePath: string) => {
    const response = await fetch(`/api/v1/work-units/${encodeURIComponent(id)}/diff?file=${encodeURIComponent(filePath)}`);
    if (!response.ok) throw new Error((await response.json() as { error: string }).error);
    return response.text();
  },
  addGate: (id: string, input: GateDefinitionInput) => request(`/work-units/${encodeURIComponent(id)}/gates`, { method: 'POST', body: JSON.stringify(input) }),
  runGate: (id: string, gateId: string) => request<GateRun>(`/work-units/${encodeURIComponent(id)}/gates/${encodeURIComponent(gateId)}/run`, { method: 'POST', body: JSON.stringify({ force: true }) }),
  removeGate: (id: string, gateId: string) => request<void>(`/work-units/${encodeURIComponent(id)}/gates/${encodeURIComponent(gateId)}`, { method: 'DELETE' }),
  setReviewed: (id: string, files: string[], reviewed: boolean) => request<WorkspaceSnapshot>(`/work-units/${encodeURIComponent(id)}/reviewed`, { method: 'POST', body: JSON.stringify({ files, reviewed }) }),
  events: (onEvent: (event: WorkspaceEvent) => void, onState: (connected: boolean) => void) => {
    const source = new EventSource('/api/v1/events');
    source.addEventListener('workspace.snapshot', (message) => onEvent(JSON.parse((message as MessageEvent<string>).data) as WorkspaceEvent));
    source.onopen = () => onState(true);
    source.onerror = () => onState(false);
    return () => source.close();
  },
  conductorAgents: () => requireConductor<AgentEntry[]>('/conductor/agents'),
  conductorDiagnostics: () => requireConductor<ConductorDiagnosticsEntry[]>('/conductor/diagnostics'),
  conductorFrameworks: () => requireConductor<FrameworkDefinition[]>('/conductor/frameworks'),
  conductorPreview: (frameworkId: string, command: string) =>
    requireConductor<{ plan: TypedActionPlan; decision: PlanDecision }>('/conductor/preview', { method: 'POST', body: JSON.stringify({ frameworkId, command }) }),
  conductorStart: (plan: TypedActionPlan, approvals: readonly ApprovalKind[]) =>
    requireConductor<ConductorStartResult>('/conductor/runs', { method: 'POST', body: JSON.stringify({ plan, approvals }) }),
  conductorRuns: () => requireConductor<RunRecord[]>('/conductor/runs'),
  conductorRun: async (runId: string) => {
    const result = await conductorRequest<RunProgress>('/conductor/runs/' + encodeURIComponent(runId));
    return result.status === 404 || result.body === undefined ? undefined : result.body;
  },
  conductorAnswer: (runId: string, stepId: string, text: string, approvals: readonly ApprovalKind[] = []) =>
    requireConductor<ConductorStartResult>(`/conductor/runs/${encodeURIComponent(runId)}/answer`, { method: 'POST', body: JSON.stringify({ stepId, text, approvals }) }),
  conductorCancel: (runId: string) =>
    requireConductor<ConductorCancelResult>(`/conductor/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' }),
  conductorRecovery: () => requireConductor<ConductorRecovery>('/conductor/recovery'),
  conductorPlan: (request: string, worktrees: readonly string[]) =>
    requireConductor<ControllerResult>('/conductor/plan', { method: 'POST', body: JSON.stringify({ request, worktrees }) }),
  conductorStartFromRequest: (request: string, worktrees: readonly string[], approvals: readonly ApprovalKind[]) =>
    requireConductor<ConductorStartResult & { controller?: ControllerResult }>('/conductor/runs/from-request', { method: 'POST', body: JSON.stringify({ request, worktrees, approvals }) }),
  conductorAccept: (runId: string) =>
    requireConductor<AcceptanceResult>(`/conductor/runs/${encodeURIComponent(runId)}/accept`, { method: 'POST' }),
  conductorCorrection: (input: CorrectionInput) =>
    requireConductor<ConductorStartResult>('/conductor/runs/correct', { method: 'POST', body: JSON.stringify(input) }),
  conductorLinkage: () => requireConductor<WorktreeLinkage[]>('/conductor/linkage'),
  conductorProviders: () => requireConductor<ProviderView[]>('/conductor/providers'),
  conductorEvents: (onEvent: (event: ConductorEvent) => void, onState: (connected: boolean) => void) => {
    const source = new EventSource('/api/v1/conductor/events');
    source.addEventListener('conductor.run', (message) => onEvent(JSON.parse((message as MessageEvent<string>).data) as ConductorEvent));
    source.addEventListener('conductor.event', (message) => onEvent(JSON.parse((message as MessageEvent<string>).data) as ConductorEvent));
    source.onopen = () => onState(true);
    source.onerror = () => onState(false);
    return () => source.close();
  },
};
