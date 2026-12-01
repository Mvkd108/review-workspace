import type { Thread, ThreadDetail, ThreadEvent, ThreadItem, ThreadStreamEvent, WorkUnitView, WorkspaceSnapshot } from '@review-workspace/schema';
import type { ApiLike } from '../api';
import type { Fixture } from '../fixtures/workspaces';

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

  return {
    threads: async (workUnitId) => [...threads.values()].map((detail) => detail.thread).filter((thread) => thread.workUnitId === workUnitId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    thread: async (threadId) => structuredClone(requireThread(threadId)),
    createThread: async (workUnitId, input) => {
      const now = new Date().toISOString();
      const thread: Thread = { id: `thread-${threads.size + 1}`, workUnitId, provider: input.provider, runtimeMode: input.runtimeMode ?? 'auto-accept-edits', title: input.title ?? input.prompt.split('\n')[0]!.slice(0, 120), status: 'running', createdAt: now, updatedAt: now };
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
    events: (_onEvent, onState) => { onState(true); return () => {}; },
  };
}
