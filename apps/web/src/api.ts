import type {
  ComposeEditResult,
  ComposeInput,
  Preferences,
  HousekeepingReport,
  HousekeepingStatus,
  ViewInput,
  ViewSpec,
  ViewTemplate,
  WidgetCatalogEntry,
  AttentionQueue,
  Brief,
  ContractInput,
  LensFlagCode,
  Policy,
  PolicyInput,
  Proof,
  TrackRecord,
  Lens,
  MapTree,
  ProjectMap,
  ReviewCommentInput,
  ReviewCommentResult,
  Timeline,
  Approval,
  BoardEntry,
  BoardEvent,
  OrchestratorInput,
  Project,
  ProjectInput,
  ProjectOverview,
  ProjectSummary,
  Session,
  StartTaskInput,
  Task,
  TaskInput,
  TaskPatch,
  User,
  UserRole,
  GateDefinitionInput,
  GateRun,
  Thread,
  ThreadCreateInput,
  ThreadDetail,
  ThreadStreamEvent,
  TurnInput,
  WorkUnit,
  WorkUnitRegistration,
  WorkspaceEvent,
  WorkspaceSnapshot,
} from '@review-workspace/schema';

/** Thrown when the host needs a sign-in; the app shows the sign-in screen. */
export class SignInRequired extends Error {}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...options?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: response.statusText })) as { error?: string };
    if (response.status === 401) throw new SignInRequired(body.error || 'Sign in required.');
    throw new Error(body.error || response.statusText);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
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
  events(onEvent: (event: WorkspaceEvent) => void, onState: (connected: boolean) => void, onBoard?: (event: BoardEvent) => void): () => void;
  session(): Promise<Session>;
  signIn(token: string): Promise<Session>;
  signOut(): Promise<void>;
  projects(): Promise<ProjectSummary[]>;
  createProject(input: ProjectInput): Promise<Project>;
  updateProject(id: string, patch: Partial<ProjectInput>): Promise<Project>;
  housekeeping(): Promise<HousekeepingStatus>;
  runHousekeeping(): Promise<HousekeepingReport>;
  project(id: string): Promise<ProjectOverview>;
  createTask(projectId: string, input: TaskInput): Promise<Task>;
  updateTask(taskId: string, patch: TaskPatch): Promise<Task>;
  startTask(taskId: string, input: StartTaskInput): Promise<ThreadDetail>;
  postUpdate(projectId: string, input: { kind: BoardEntry['kind']; text: string; taskId?: string }): Promise<BoardEntry>;
  orchestrator(projectId: string): Promise<ThreadDetail | null>;
  messageOrchestrator(projectId: string, input: OrchestratorInput): Promise<ThreadDetail>;
  resolveApproval(approvalId: string, decision: 'allow' | 'deny', message?: string): Promise<Approval>;
  users(): Promise<User[]>;
  createUser(name: string, role: UserRole): Promise<{ user: User; token: string }>;
  rotateUserToken(userId: string): Promise<{ token: string }>;
  removeUser(userId: string): Promise<void>;
  lens(workUnitId: string, from?: string, to?: string): Promise<Lens>;
  timeline(workUnitId: string): Promise<Timeline>;
  comment(workUnitId: string, input: ReviewCommentInput): Promise<ReviewCommentResult>;
  projectMap(projectId: string): Promise<ProjectMap>;
  mapTree(projectId: string, repositoryRoot: string, dir: string): Promise<MapTree>;
  proof(workUnitId: string): Promise<Proof>;
  runProof(workUnitId: string, action: 'checks' | 'mutation' | 'behaviour' | 'attack'): Promise<Proof | { threadId: string }>;
  setContract(taskId: string, input: ContractInput): Promise<Task>;
  approveContract(taskId: string): Promise<Task>;
  dismissFinding(workUnitId: string, findingId: string): Promise<unknown>;
  acceptFlag(workUnitId: string, input: { path: string; flagCode: LensFlagCode; reason?: string }): Promise<Policy>;
  audit(workUnitId: string, result: 'clean' | 'defect'): Promise<AttentionQueue['audit']>;
  policies(): Promise<Policy[]>;
  createPolicy(input: PolicyInput): Promise<Policy>;
  deletePolicy(id: string): Promise<void>;
  trackRecords(): Promise<TrackRecord[]>;
  attention(): Promise<AttentionQueue>;
  brief(): Promise<Brief>;
  briefSeen(): Promise<void>;
  views(): Promise<ViewSpec[]>;
  view(id: string): Promise<ViewSpec>;
  createView(input: ViewInput): Promise<ViewSpec>;
  updateView(id: string, patch: Partial<ViewInput>): Promise<ViewSpec>;
  deleteView(id: string): Promise<void>;
  duplicateView(id: string): Promise<ViewSpec>;
  composeView(input: ComposeInput): Promise<ComposeEditResult>;
  viewTemplates(): Promise<ViewTemplate[]>;
  viewCatalog(): Promise<WidgetCatalogEntry[]>;
  fromTemplate(templateId: string, projectId?: string): Promise<ViewSpec>;
  preferences(): Promise<Preferences>;
  setPreferences(patch: Partial<Preferences>): Promise<Preferences>;
  threads(workUnitId: string): Promise<Thread[]>;
  thread(threadId: string): Promise<ThreadDetail>;
  createThread(workUnitId: string, input: ThreadCreateInput): Promise<ThreadDetail>;
  sendTurn(threadId: string, input: TurnInput): Promise<Thread>;
  stopThread(threadId: string): Promise<Thread>;
  /** Follow a thread; replays events after `afterSeq`, then streams new ones. */
  threadEvents(threadId: string, afterSeq: number, onEvent: (event: ThreadStreamEvent) => void): () => void;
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
  events: (onEvent: (event: WorkspaceEvent) => void, onState: (connected: boolean) => void, onBoard?: (event: BoardEvent) => void) => {
    const source = new EventSource('/api/v1/events');
    source.addEventListener('workspace.snapshot', (message) => onEvent(JSON.parse((message as MessageEvent<string>).data) as WorkspaceEvent));
    if (onBoard) {
      const board = (message: Event) => onBoard(JSON.parse((message as MessageEvent<string>).data) as BoardEvent);
      source.addEventListener('board.changed', board);
      source.addEventListener('views.changed', board);
    }
    source.onopen = () => onState(true);
    source.onerror = () => onState(false);
    return () => source.close();
  },
  session: () => request<Session>('/session'),
  signIn: (token) => request<Session>('/session', { method: 'POST', body: JSON.stringify({ token }) }),
  signOut: () => request<void>('/session', { method: 'DELETE' }),
  projects: () => request<ProjectSummary[]>('/projects'),
  createProject: (input) => request<Project>('/projects', { method: 'POST', body: JSON.stringify(input) }),
  updateProject: (id, patch) => request<Project>(`/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  housekeeping: () => request<HousekeepingStatus>('/housekeeping'),
  runHousekeeping: () => request<HousekeepingReport>('/housekeeping', { method: 'POST' }),
  project: (id) => request<ProjectOverview>(`/projects/${encodeURIComponent(id)}`),
  createTask: (projectId, input) => request<Task>(`/projects/${encodeURIComponent(projectId)}/tasks`, { method: 'POST', body: JSON.stringify(input) }),
  updateTask: (taskId, patch) => request<Task>(`/tasks/${encodeURIComponent(taskId)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  startTask: (taskId, input) => request<ThreadDetail>(`/tasks/${encodeURIComponent(taskId)}/start`, { method: 'POST', body: JSON.stringify(input) }),
  postUpdate: (projectId, input) => request<BoardEntry>(`/projects/${encodeURIComponent(projectId)}/updates`, { method: 'POST', body: JSON.stringify(input) }),
  orchestrator: async (projectId) => {
    try {
      return await request<ThreadDetail>(`/projects/${encodeURIComponent(projectId)}/orchestrator`);
    } catch (error) {
      if (error instanceof Error && /No orchestrator/.test(error.message)) return null;
      throw error;
    }
  },
  messageOrchestrator: (projectId, input) => request<ThreadDetail>(`/projects/${encodeURIComponent(projectId)}/orchestrator`, { method: 'POST', body: JSON.stringify(input) }),
  resolveApproval: (approvalId, decision, message) => request<Approval>(`/approvals/${encodeURIComponent(approvalId)}`, { method: 'POST', body: JSON.stringify({ decision, ...(message ? { message } : {}) }) }),
  users: () => request<User[]>('/users'),
  createUser: (name, role) => request<{ user: User; token: string }>('/users', { method: 'POST', body: JSON.stringify({ name, role }) }),
  rotateUserToken: (userId) => request<{ token: string }>(`/users/${encodeURIComponent(userId)}/token`, { method: 'POST' }),
  removeUser: (userId) => request<void>(`/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  lens: (workUnitId, from, to) => {
    const query = new URLSearchParams();
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    const suffix = query.size ? `?${query.toString()}` : '';
    return request<Lens>(`/work-units/${encodeURIComponent(workUnitId)}/lens${suffix}`);
  },
  timeline: (workUnitId) => request<Timeline>(`/work-units/${encodeURIComponent(workUnitId)}/timeline`),
  comment: (workUnitId, input) => request<ReviewCommentResult>(`/work-units/${encodeURIComponent(workUnitId)}/comments`, { method: 'POST', body: JSON.stringify(input) }),
  projectMap: (projectId) => request<ProjectMap>(`/projects/${encodeURIComponent(projectId)}/map`),
  mapTree: (projectId, repositoryRoot, dir) => request<MapTree>(`/projects/${encodeURIComponent(projectId)}/map/tree?repo=${encodeURIComponent(repositoryRoot)}&dir=${encodeURIComponent(dir)}`),
  proof: (workUnitId) => request<Proof>(`/work-units/${encodeURIComponent(workUnitId)}/proof`),
  runProof: (workUnitId, action) => request<Proof | { threadId: string }>(`/work-units/${encodeURIComponent(workUnitId)}/proof/${action}`, { method: 'POST', body: '{}' }),
  setContract: (taskId, input) => request<Task>(`/tasks/${encodeURIComponent(taskId)}/contract`, { method: 'PUT', body: JSON.stringify(input) }),
  approveContract: (taskId) => request<Task>(`/tasks/${encodeURIComponent(taskId)}/contract/approve`, { method: 'POST' }),
  dismissFinding: (workUnitId, findingId) => request(`/work-units/${encodeURIComponent(workUnitId)}/findings/${encodeURIComponent(findingId)}/dismiss`, { method: 'POST' }),
  acceptFlag: (workUnitId, input) => request<Policy>(`/work-units/${encodeURIComponent(workUnitId)}/dismiss`, { method: 'POST', body: JSON.stringify(input) }),
  audit: (workUnitId, result) => request<AttentionQueue['audit']>(`/work-units/${encodeURIComponent(workUnitId)}/audit`, { method: 'POST', body: JSON.stringify({ result }) }),
  policies: () => request<Policy[]>('/policies'),
  createPolicy: (input) => request<Policy>('/policies', { method: 'POST', body: JSON.stringify(input) }),
  deletePolicy: (id) => request<void>(`/policies/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  trackRecords: () => request<TrackRecord[]>('/track-records'),
  attention: () => request<AttentionQueue>('/attention'),
  brief: () => request<Brief>('/brief'),
  briefSeen: () => request<void>('/brief/seen', { method: 'POST' }),
  views: () => request<ViewSpec[]>('/views'),
  view: (id) => request<ViewSpec>(`/views/${encodeURIComponent(id)}`),
  createView: (input) => request<ViewSpec>('/views', { method: 'POST', body: JSON.stringify(input) }),
  updateView: (id, patch) => request<ViewSpec>(`/views/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteView: (id) => request<void>(`/views/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  duplicateView: (id) => request<ViewSpec>(`/views/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  composeView: (input) => request<ComposeEditResult>('/views/compose', { method: 'POST', body: JSON.stringify(input) }),
  viewTemplates: () => request<ViewTemplate[]>('/views/templates'),
  viewCatalog: () => request<WidgetCatalogEntry[]>('/views/catalog'),
  fromTemplate: (templateId, projectId) => request<ViewSpec>('/views/from-template', { method: 'POST', body: JSON.stringify({ templateId, ...(projectId ? { projectId } : {}) }) }),
  preferences: () => request<Preferences>('/preferences'),
  setPreferences: (patch) => request<Preferences>('/preferences', { method: 'PATCH', body: JSON.stringify(patch) }),
  threads: (workUnitId) => request<Thread[]>(`/work-units/${encodeURIComponent(workUnitId)}/threads`),
  thread: (threadId) => request<ThreadDetail>(`/threads/${encodeURIComponent(threadId)}`),
  createThread: (workUnitId, input) => request<ThreadDetail>(`/work-units/${encodeURIComponent(workUnitId)}/threads`, { method: 'POST', body: JSON.stringify(input) }),
  sendTurn: (threadId, input) => request<Thread>(`/threads/${encodeURIComponent(threadId)}/turns`, { method: 'POST', body: JSON.stringify(input) }),
  stopThread: (threadId) => request<Thread>(`/threads/${encodeURIComponent(threadId)}/stop`, { method: 'POST' }),
  threadEvents: (threadId, afterSeq, onEvent) => {
    const source = new EventSource(`/api/v1/threads/${encodeURIComponent(threadId)}/events?after=${afterSeq}`);
    const handle = (message: Event) => onEvent(JSON.parse((message as MessageEvent<string>).data) as ThreadStreamEvent);
    source.addEventListener('thread.event', handle);
    source.addEventListener('thread.updated', handle);
    return () => source.close();
  },
};
