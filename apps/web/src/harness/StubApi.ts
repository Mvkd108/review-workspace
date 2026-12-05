import type { HousekeepingReport, HousekeepingStatus, Preferences, ViewSpec, Widget, AttentionQueue, Brief, Policy, Proof, Lens, ReviewCommentInput, Actor, Approval, BoardEntry, BoardEvent, Project, ProjectOverview, Task, Thread, ThreadDetail, ThreadEvent, ThreadItem, ThreadStreamEvent, User, WorkUnitView, WorkspaceSnapshot } from '@review-workspace/schema';
import type { ApiLike } from '../api';
import type { Fixture } from '../fixtures/workspaces';
import { DEMO_CATALOG, DEMO_PREFERENCES, DEMO_TEMPLATES, demoCompose } from '../fixtures/views';

/** An in-memory ApiLike that serves a fixture snapshot and mutates on archive. */
export type StubApi = ApiLike & { sentComments: { workUnitId: string; input: ReviewCommentInput }[] };

export function stubApi(fixture: Fixture, options?: { failWorkspace?: boolean }): StubApi {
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

  // Threads are simulated in memory: each turn echoes the message and finishes at once.
  const threads = new Map<string, ThreadDetail>(Object.entries(fixture.threads ?? {}).flatMap(([, details]) => details.map((item) => [item.thread.id, structuredClone(item)] as const)));
  const listeners = new Map<string, Set<(event: ThreadStreamEvent) => void>>();
  const emit = (threadId: string, event: ThreadStreamEvent) => { for (const listener of listeners.get(threadId) ?? []) listener(event); };
  const append = (detail: ThreadDetail, turnId: string, item: ThreadItem) => {
    const event: ThreadEvent = { threadId: detail.thread.id, seq: detail.events.length + 1, turnId, at: new Date().toISOString(), item };
    detail.events.push(event);
    emit(detail.thread.id, { type: 'thread.event', event });
  };
  const runTurn = (detail: ThreadDetail, prompt: string) => {
    const turnId = `turn-${detail.events.length + 1}`;
    append(detail, turnId, { kind: 'user-message', text: prompt });
    append(detail, turnId, { kind: 'turn-started', runtimeMode: detail.thread.runtimeMode });
    append(detail, turnId, { kind: 'assistant-message', text: `Simulated reply to: ${prompt}` });
    append(detail, turnId, { kind: 'turn-finished', outcome: 'completed', durationMs: 1 });
    detail.thread = { ...detail.thread, status: 'idle', lastTurnOutcome: 'completed', updatedAt: new Date().toISOString() };
    emit(detail.thread.id, { type: 'thread.updated', thread: detail.thread });
  };
  const requireThread = (threadId: string): ThreadDetail => {
    const detail = threads.get(threadId);
    if (!detail) throw new Error('Thread not found.');
    return detail;
  };

  // The board is simulated in memory too: projects, tasks, updates, an orchestrator, approvals, and users.
  const me: Actor = { kind: 'human', userId: 'local', name: 'You' };
  const projects = new Map<string, Project>((fixture.projects ?? []).map((project) => [project.id, structuredClone(project)]));
  const tasks: Task[] = structuredClone(fixture.tasks ?? []);
  const entries: BoardEntry[] = structuredClone(fixture.entries ?? []);
  const approvals: Approval[] = structuredClone(fixture.approvals ?? []);
  const users: User[] = [];
  const boardListeners = new Set<(event: BoardEvent) => void>();
  let boardSeq = 0;
  const changed = (projectId: string) => { boardSeq += 1; for (const listener of boardListeners) listener({ type: 'board.changed', seq: boardSeq, projectId }); };
  const now = () => new Date().toISOString();
  const addEntry = (projectId: string, kind: BoardEntry['kind'], text: string, taskId?: string, actor: Actor = me) => {
    entries.unshift({ id: `entry-${entries.length + 1}`, projectId, kind, text, at: now(), actor, ...(taskId ? { taskId } : {}) });
  };
  const requireProject = (id: string) => {
    const project = projects.get(id);
    if (!project) throw new Error('Project not found.');
    return project;
  };
  const projectThreads = (projectId: string) => [...threads.values()].map((detail) => detail.thread).filter((thread) => thread.projectId === projectId);
  const overview = (id: string): ProjectOverview => {
    const project = requireProject(id);
    const projectTasks = tasks.filter((task) => task.projectId === id);
    const projectThreadList = projectThreads(id);
    const pending = approvals.filter((approval) => approval.status === 'pending' && (approval.projectId === id || projectThreadList.some((thread) => thread.id === approval.threadId)));
    const needsYou: ProjectOverview['needsYou'] = [
      ...pending.map((approval) => ({ kind: 'approval' as const, title: `An agent asks to run ${approval.toolName}`, detail: approval.summary, threadId: approval.threadId, approvalId: approval.id })),
      ...projectTasks.filter((task) => task.status === 'blocked').map((task) => ({ kind: 'task-blocked' as const, title: `Blocked: ${task.title}`, detail: 'Marked blocked.', taskId: task.id })),
      ...projectTasks.filter((task) => task.status === 'review').map((task) => ({ kind: 'task-review' as const, title: `Review: ${task.title}`, detail: 'Ready for review.', taskId: task.id, ...(task.workUnitId ? { workUnitId: task.workUnitId } : {}) })),
    ];
    return {
      project,
      tasks: projectTasks,
      threads: projectThreadList,
      entries: entries.filter((entry) => entry.projectId === id),
      approvals: pending,
      workUnits: [],
      needsYou,
      counts: {
        runningAgents: projectThreadList.filter((thread) => thread.status === 'running').length,
        openTasks: projectTasks.filter((task) => ['todo', 'in-progress', 'blocked', 'review'].includes(task.status)).length,
        needsYou: needsYou.length,
      },
    };
  };
  const newThread = (input: Partial<Thread> & Pick<Thread, 'provider' | 'title'>): ThreadDetail => {
    const thread: Thread = { id: `thread-${threads.size + 1}`, role: 'worker', runtimeMode: 'auto-accept-edits', status: 'running', createdAt: now(), updatedAt: now(), ...input };
    const detail: ThreadDetail = { thread, events: [] };
    threads.set(thread.id, detail);
    return detail;
  };

  const comments: { workUnitId: string; input: ReviewCommentInput }[] = [];
  const emptyLens = (workUnitId: string): Lens => ({
    workUnitId,
    range: { from: 'base', to: 'current', label: 'Whole change' },
    fingerprint: 'fixture',
    summary: { files: 0, hunks: 0, changedLines: 0, readFirstLines: 0, sourceLines: 0, skippableLines: 0, flags: { high: 0, medium: 0, info: 0 }, provenance: { traced: 0, touched: 0, unexplained: 0, unknown: 0 }, verdict: 'No changes against the base.' },
    files: [],
    agents: [],
  });

  const policies: Policy[] = structuredClone(fixture.policies ?? []);
  const audits: { workUnitId: string; result: 'clean' | 'defect' }[] = [];
  const proofFor = (workUnitId: string): Proof => structuredClone(fixture.proofs?.[workUnitId] ?? {
    workUnitId,
    contract: { status: 'no-contract', clauses: [], fingerprint: 'fixture', evaluatedAt: now() },
    rounds: [], findings: [],
    reversibility: { level: 'reversible', reasons: ['Code-only change: a revert restores the previous behaviour'], undo: ['Revert the merge commit: git revert -m 1 <merge>'] },
    policyHits: [],
  });
  const emptyQueue = (): AttentionQueue => ({ entries: [], audit: { sampled: 0, clean: 0, defects: 0, rate: 0.2, statement: 'No audits yet. Audit the sampled changes to learn how far cleared work can be trusted.' }, generatedAt: now() });
  const queue = (): AttentionQueue => {
    const base = structuredClone(fixture.queue ?? emptyQueue());
    const defects = audits.filter((audit) => audit.result === 'defect').length;
    const sampled = base.audit.sampled + audits.length;
    return {
      ...base,
      entries: base.entries.map((entry) => (entry.disposition === 'audit' && audits.some((audit) => audit.workUnitId === entry.workUnitId) ? { ...entry, disposition: 'cleared' as const, reasons: ['Audited by you'] } : entry)),
      audit: audits.length === 0 ? base.audit : { ...base.audit, sampled, clean: sampled - base.audit.defects - defects, defects: base.audit.defects + defects, statement: `${sampled} audits, ${base.audit.defects + defects} defects.` },
    };
  };
  let seen = false;

  // Views and preferences, in memory.
  const views: ViewSpec[] = structuredClone(fixture.views ?? []);
  let preferences: Preferences = { ...DEMO_PREFERENCES };
  // Housekeeping: a little to clean up until someone runs it.
  const HOUSEKEEPING_POLICY: HousekeepingStatus['policy'] = { scratchIdleDays: 7, archivedRetentionDays: 30, maxCheckpointsPerUnit: 300, keepAdversaryCheckouts: 2, intervalHours: 6 };
  let housekeepingPending: HousekeepingReport['actions'] = [
    { kind: 'scratch', description: 'Scratch checkout 3f2a91c0/adversary-1: an older adversary round', bytes: 48_200_000 },
    { kind: 'scratch', description: 'Scratch checkout 3f2a91c0/mutation-sum: unused for over 7 days', bytes: 12_600_000 },
    { kind: 'run-file', description: 'Orphaned run file turn-8c1e.json', bytes: 2_048 },
  ];
  let housekeepingLast: HousekeepingReport | undefined;
  const housekeepingReport = (dryRun: boolean, actions: HousekeepingReport['actions']): HousekeepingReport => ({ at: now(), dryRun, actions, bytesFreed: actions.reduce((sum, action) => sum + (action.bytes ?? 0), 0), errors: [] });
  const viewsChanged = (viewId: string) => { boardSeq += 1; for (const listener of boardListeners) listener({ type: 'views.changed', seq: boardSeq, viewId }); };
  const withIds = (widgets: (Omit<Widget, 'id'> | Widget)[]): Widget[] => widgets.map((widget, index) => ({ ...widget, id: 'id' in widget && widget.id ? widget.id : `w-${Date.now().toString(36)}-${index}` }));
  const requireView = (id: string) => {
    const view = views.find((item) => item.id === id);
    if (!view) throw new Error('That view no longer exists.');
    return view;
  };
  const putView = (view: ViewSpec) => {
    const index = views.findIndex((item) => item.id === view.id);
    if (index >= 0) views[index] = view; else views.push(view);
    return structuredClone(view);
  };
  const newView = (name: string, widgets: (Omit<Widget, 'id'> | Widget)[], prompt?: string): ViewSpec => putView({ id: `view-${views.length + 1}-${Date.now().toString(36)}`, name, ownerId: 'local', ownerName: 'You', shared: false, widgets: withIds(widgets), createdAt: now(), updatedAt: now(), ...(prompt ? { prompt } : {}) });

  return {
    views: async () => structuredClone(views),
    view: async (id) => structuredClone(requireView(id)),
    createView: async (input) => newView(input.name, input.widgets, input.prompt),
    updateView: async (id, patch) => putView({ ...requireView(id), ...patch, widgets: patch.widgets ? withIds(patch.widgets) : requireView(id).widgets, updatedAt: now() }),
    deleteView: async (id) => { views.splice(views.indexOf(requireView(id)), 1); },
    duplicateView: async (id) => { const view = requireView(id); return newView(`${view.name} (copy)`, view.widgets.map(({ id: _id, ...rest }) => rest)); },
    composeView: async (input) => {
      const dark = /dark mode/i.test(input.prompt);
      if (dark) { preferences = { ...preferences, theme: 'dark' }; viewsChanged('preferences'); }
      const current = input.viewId ? requireView(input.viewId) : undefined;
      const result = demoCompose(input.prompt, current);
      const view = current ? putView({ ...current, widgets: withIds(result.widgets), updatedAt: now() }) : newView(input.prompt.split(/[,.]/)[0]!.slice(0, 40), result.widgets, input.prompt);
      return { view, understood: [...result.understood, ...(dark ? ['Dark theme'] : [])], edited: result.edited, ...(input.refineWith ? { threadId: 'thread-designer' } : {}) };
    },
    viewTemplates: async () => structuredClone(DEMO_TEMPLATES),
    viewCatalog: async () => structuredClone(DEMO_CATALOG),
    fromTemplate: async (templateId, projectId) => {
      const template = DEMO_TEMPLATES.find((item) => item.id === templateId);
      if (!template) throw new Error('Template not found.');
      const project = projectId ? requireProject(projectId) : undefined;
      return newView(project ? `${template.name} — ${project.name}` : template.name, template.widgets.map((widget) => ({ ...widget, filter: project && widget.type !== 'note' && widget.type !== 'track-records' ? { ...widget.filter, projectId: project.id } : widget.filter })));
    },
    preferences: async () => ({ ...preferences }),
    setPreferences: async (patch) => { preferences = { ...preferences, ...patch }; viewsChanged('preferences'); return { ...preferences }; },
    proof: async (workUnitId) => proofFor(workUnitId),
    runProof: async (workUnitId, action) => (action === 'attack' ? { threadId: 'thread-adversary' } : proofFor(workUnitId)),
    setContract: async (taskId, input) => {
      const index = tasks.findIndex((task) => task.id === taskId);
      if (index < 0) throw new Error('Task not found.');
      tasks[index] = { ...tasks[index]!, contract: { intent: input.intent, invariants: input.invariants ?? [], checks: (input.checks ?? []).map((check) => ({ name: check.name, program: check.command.split(' ')[0]!, args: check.command.split(' ').slice(1) })), blastRadius: input.blastRadius ?? [], status: 'draft', proposedBy: me }, updatedAt: now() };
      changed(tasks[index]!.projectId);
      return tasks[index]!;
    },
    approveContract: async (taskId) => {
      const index = tasks.findIndex((task) => task.id === taskId);
      const task = tasks[index];
      if (!task?.contract) throw new Error('That task has no contract to approve.');
      tasks[index] = { ...task, contract: { ...task.contract, status: 'approved', hash: 'stub', approvedBy: 'You', approvedAt: now() } };
      changed(task.projectId);
      return tasks[index]!;
    },
    dismissFinding: async () => ({}),
    acceptFlag: async (_workUnitId, input) => {
      const policy: Policy = { id: `rule-${policies.length + 1}`, kind: 'suppression', text: input.reason ?? `Accepted “${input.flagCode}” in ${input.path}`, paths: [input.path], flagCode: input.flagCode, source: 'dismissal', createdBy: 'You', createdAt: now(), hits: 0 };
      policies.push(policy);
      return policy;
    },
    audit: async (workUnitId, result) => { audits.push({ workUnitId, result }); return queue().audit; },
    policies: async () => structuredClone(policies),
    createPolicy: async (input) => {
      const policy: Policy = { id: `rule-${policies.length + 1}`, kind: input.kind, text: input.text, paths: input.paths ?? [], source: input.source ?? 'manual', createdBy: 'You', createdAt: now(), hits: 0, ...(input.pattern ? { pattern: input.pattern } : {}) };
      policies.push(policy);
      return policy;
    },
    deletePolicy: async (id) => { policies.splice(policies.findIndex((policy) => policy.id === id), 1); },
    trackRecords: async () => structuredClone(fixture.trackRecords ?? []),
    attention: async () => queue(),
    brief: async (): Promise<Brief> => {
      const base = fixture.brief ?? { since: now(), generatedAt: now(), turns: 0, tasksReady: 0, contractsAwaitingApproval: 0, contractsViolated: 0, adversaryBreaks: 0, rulesLearned: 0, needsYou: [], headline: 'While you were away: nothing happened.' };
      return structuredClone(seen ? { ...base, turns: 0, rulesLearned: 0, adversaryBreaks: 0, headline: 'Nothing new since you last looked.' } : base);
    },
    briefSeen: async () => { seen = true; },
    /** Comments sent through this stub, for tests. */
    sentComments: comments,
    lens: async (workUnitId, from, to) => {
      const lens = fixture.lenses?.[workUnitId] ?? emptyLens(workUnitId);
      if (!from && !to) return structuredClone(lens);
      // A replay slice: the harness keeps only hunks written in the selected turn.
      const timeline = fixture.timelines?.[workUnitId];
      const checkpoint = timeline?.checkpoints.find((item) => item.id === to);
      const files = lens.files
        .map((file) => ({ ...file, hunks: file.hunks.filter((hunk) => !checkpoint || hunk.provenance?.turnId === checkpoint.turnId || (hunk.provenance?.kind === 'unexplained' && checkpoint === timeline?.checkpoints.at(-1))) }))
        .filter((file) => file.hunks.length > 0);
      return structuredClone({ ...lens, files, range: { from: from ?? 'base', to: to ?? 'current', label: checkpoint ? `From ${from === 'base' ? 'base (main)' : 'the previous turn'} to after turn ${timeline!.checkpoints.indexOf(checkpoint) + 1}` : 'Whole change' } });
    },
    timeline: async (workUnitId) => structuredClone(fixture.timelines?.[workUnitId] ?? { workUnitId, base: { commit: '0'.repeat(40), label: 'Base' }, checkpoints: [] }),
    comment: async (workUnitId, input) => {
      comments.push({ workUnitId, input });
      return { threadId: 'thread-7c1e2a', delivered: 'sent' };
    },
    projectMap: async (projectId) => structuredClone(fixture.maps?.[projectId] ?? { projectId, repositories: (projects.get(projectId)?.repositories ?? []).map((root) => ({ root, name: root.split('/').at(-1) ?? root })), changes: [], claims: [], presence: [], collisions: [], generatedAt: now() }),
    mapTree: async (_projectId, repositoryRoot, dir) => structuredClone(fixture.trees?.[dir] ?? { repositoryRoot, dir, entries: [] }),
    session: async () => ({ user: { id: 'local', name: 'You', role: 'owner', createdAt: new Date(0).toISOString() }, local: true }),
    signIn: async () => ({ user: { id: 'local', name: 'You', role: 'owner', createdAt: new Date(0).toISOString() }, local: false }),
    signOut: async () => undefined,
    projects: async () => [...projects.values()].map((project) => {
      const view = overview(project.id);
      return { project, counts: view.counts, ...(view.needsYou[0] ? { topNeedsYou: view.needsYou[0] } : {}) };
    }),
    createProject: async (input) => {
      if (!input.name.trim()) throw new Error('A project name is required.');
      if (input.repositories.length === 0) throw new Error('A project needs at least one repository path.');
      const project: Project = { id: `project-${projects.size + 1}`, name: input.name.trim(), description: input.description ?? '', repositories: input.repositories, createdAt: now(), updatedAt: now() };
      projects.set(project.id, project);
      addEntry(project.id, 'created', `Created project ${project.name}.`);
      return project;
    },
    updateProject: async (id, patch) => {
      const project = requireProject(id);
      const next: Project = { ...project, ...(patch.name ? { name: patch.name } : {}), ...(patch.description !== undefined ? { description: patch.description } : {}), ...(patch.settings ? { settings: { ...project.settings, ...patch.settings } } : {}), updatedAt: now() };
      projects.set(id, next);
      changed(id);
      return next;
    },
    housekeeping: async () => ({ ...(housekeepingLast ? { last: housekeepingLast } : {}), pending: housekeepingReport(true, housekeepingPending), policy: HOUSEKEEPING_POLICY }),
    runHousekeeping: async () => {
      housekeepingLast = housekeepingReport(false, housekeepingPending);
      housekeepingPending = [];
      return housekeepingLast;
    },
    project: async (id) => structuredClone(overview(id)),
    createTask: async (projectId, input) => {
      const project = requireProject(projectId);
      const task: Task = { id: `task-${tasks.length + 1}`, projectId, title: input.title, description: input.description ?? '', status: 'todo', claims: input.claims ?? [], createdBy: me, createdAt: now(), updatedAt: now(), ...(project.repositories[0] ? { repositoryRoot: project.repositories[0] } : {}) };
      tasks.push(task);
      addEntry(projectId, 'created', `Created task “${task.title}”.`, task.id);
      changed(projectId);
      return task;
    },
    updateTask: async (taskId, patch) => {
      const index = tasks.findIndex((task) => task.id === taskId);
      if (index < 0) throw new Error('Task not found.');
      const previous = tasks[index]!;
      const next = { ...previous, ...patch, updatedAt: now() } as Task;
      tasks[index] = next;
      if (patch.status && patch.status !== previous.status) addEntry(previous.projectId, 'status', `“${previous.title}”: ${previous.status} → ${patch.status}.`, taskId);
      changed(previous.projectId);
      return next;
    },
    startTask: async (taskId, input) => {
      const index = tasks.findIndex((task) => task.id === taskId);
      const task = tasks[index];
      if (!task) throw new Error('Task not found.');
      const detail = newThread({ provider: input.provider === 'auto' ? 'claude-code' : input.provider, title: task.title, projectId: task.projectId, taskId, runtimeMode: input.runtimeMode ?? 'auto-accept-edits', createdBy: me });
      tasks[index] = { ...task, status: 'in-progress', assigneeThreadId: detail.thread.id, updatedAt: now() };
      addEntry(task.projectId, 'agent', `Started ${input.provider} on “${task.title}”.`, taskId);
      changed(task.projectId);
      return structuredClone(detail);
    },
    postUpdate: async (projectId, input) => {
      requireProject(projectId);
      addEntry(projectId, input.kind, input.text, input.taskId);
      changed(projectId);
      return entries[0]!;
    },
    orchestrator: async (projectId) => {
      const thread = projectThreads(projectId).find((item) => item.role === 'orchestrator');
      return thread ? structuredClone(threads.get(thread.id)!) : null;
    },
    messageOrchestrator: async (projectId, input) => {
      const project = requireProject(projectId);
      let thread = projectThreads(projectId).find((item) => item.role === 'orchestrator');
      if (!thread) thread = newThread({ provider: input.provider, title: `Orchestrator — ${project.name}`, role: 'orchestrator', runtimeMode: 'plan', projectId }).thread;
      runTurn(threads.get(thread.id)!, input.prompt);
      changed(projectId);
      return structuredClone(threads.get(thread.id)!);
    },
    resolveApproval: async (approvalId, decision) => {
      const index = approvals.findIndex((approval) => approval.id === approvalId);
      if (index < 0) throw new Error('Approval not found.');
      approvals[index] = { ...approvals[index]!, status: decision === 'allow' ? 'allowed' : 'denied', resolvedAt: now(), resolvedBy: 'You' };
      if (approvals[index]!.projectId) changed(approvals[index]!.projectId!);
      return approvals[index]!;
    },
    users: async () => [...users],
    createUser: async (name, role) => {
      const user: User = { id: `user-${users.length + 1}`, name, role, createdAt: now() };
      users.push(user);
      return { user, token: `rw_${'0'.repeat(47)}${users.length}` };
    },
    rotateUserToken: async () => ({ token: `rw_${'1'.repeat(48)}` }),
    removeUser: async (userId) => { users.splice(users.findIndex((user) => user.id === userId), 1); },
    threads: async (workUnitId) => [...threads.values()].map((detail) => detail.thread).filter((thread) => thread.workUnitId === workUnitId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    thread: async (threadId) => structuredClone(requireThread(threadId)),
    createThread: async (workUnitId, input) => {
      const now = new Date().toISOString();
      const thread: Thread = { id: `thread-${threads.size + 1}`, workUnitId, role: 'worker', provider: input.provider, runtimeMode: input.runtimeMode ?? 'auto-accept-edits', title: input.title ?? input.prompt.split('\n')[0]!.slice(0, 120), status: 'running', createdAt: now, updatedAt: now };
      const detail: ThreadDetail = { thread, events: [] };
      threads.set(thread.id, detail);
      runTurn(detail, input.prompt);
      return structuredClone(detail);
    },
    sendTurn: async (threadId, input) => {
      const detail = requireThread(threadId);
      if (input.runtimeMode) detail.thread = { ...detail.thread, runtimeMode: input.runtimeMode };
      runTurn(detail, input.prompt);
      return detail.thread;
    },
    stopThread: async (threadId) => requireThread(threadId).thread,
    threadEvents: (threadId, afterSeq, onEvent) => {
      const detail = threads.get(threadId);
      let set = listeners.get(threadId);
      if (!set) { set = new Set(); listeners.set(threadId, set); }
      set.add(onEvent);
      if (detail) {
        onEvent({ type: 'thread.updated', thread: detail.thread });
        for (const event of detail.events) if (event.seq > afterSeq) onEvent({ type: 'thread.event', event });
      }
      return () => { set.delete(onEvent); };
    },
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
    events: (_onEvent, onState, onBoard) => {
      onState(true);
      if (onBoard) boardListeners.add(onBoard);
      return () => { if (onBoard) boardListeners.delete(onBoard); };
    },
  };
}
