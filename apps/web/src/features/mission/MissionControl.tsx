import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type {
  Actor,
  BoardEntry,
  BoardEvent,
  NeedsYouItem,
  ProjectOverview,
  ProjectSummary,
  ProviderKind,
  RuntimeMode,
  Task,
  TaskStatus,
  Thread,
  ThreadDetail,
  ThreadEvent,
} from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FieldError } from '../../components/ErrorBanner';
import { Icon } from '../../components/Icon';
import { relativeTime } from '../../components/RelativeTime';
import { PROVIDERS, RUNTIME_MODES, TranscriptRow, modeLabel, providerLabel, toRows } from '../threads/ThreadPanel';
import { BriefView } from './BriefView';
import { CodeMap } from './CodeMap';
import '../threads/threads.css';
import '../registration/registration.css';
import './mission.css';

const COLUMNS: readonly { status: TaskStatus; label: string }[] = [
  { status: 'todo', label: 'To do' },
  { status: 'in-progress', label: 'In progress' },
  { status: 'blocked', label: 'Blocked' },
  { status: 'review', label: 'Review' },
  { status: 'done', label: 'Done' },
];

const ENTRY_LABEL: Record<BoardEntry['kind'], string> = {
  created: 'created', status: 'status', note: 'note', decision: 'decision', blocker: 'blocker', handoff: 'handoff', claim: 'claim', agent: 'agent',
};

/** The rail entry for the cross-product brief. */
const BRIEF = 'brief';

/** Orchestrator transcripts can run long; keep the DOM bounded like the Thread tab. */
const VISIBLE_ORCHESTRATOR_ROWS = 200;

function actorLabel(actor: Actor): string {
  return actor.name;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface MissionControlProps {
  /** Subscribe to board changes from the workspace event stream. */
  subscribe: (listener: (event: BoardEvent) => void) => () => void;
  /** Open a work unit in the review queue. */
  onOpenWorkUnit: (workUnitId: string) => void;
}

/**
 * Mission control: every product at a glance, then one project's board — what
 * needs you, the orchestrator, tasks by status with their agents, and the
 * shared activity feed agents and people write to. Reviewing an agent's diff
 * and checks still happens in the review queue, one click away.
 */
export function MissionControl({ subscribe, onOpenWorkUnit }: MissionControlProps) {
  const api = useApi();
  const [summaries, setSummaries] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [overview, setOverview] = useState<ProjectOverview | null>(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const loadSummaries = useCallback(async () => {
    try {
      const next = await api.projects();
      setSummaries(next);
      // Anyone with projects starts on the brief: what happened, and what needs them.
      setSelectedId((current) => current || (next.length ? BRIEF : ''));
    } catch (cause) {
      setError(message(cause));
    }
  }, [api]);

  const loadOverview = useCallback(async (projectId: string) => {
    if (!projectId || projectId === BRIEF) return setOverview(null);
    try {
      setOverview(await api.project(projectId));
    } catch (cause) {
      setError(message(cause));
    }
  }, [api]);

  useEffect(() => { void loadSummaries(); }, [loadSummaries]);
  useEffect(() => { void loadOverview(selectedId); }, [selectedId, loadOverview]);
  useEffect(() => subscribe((event) => {
    void loadSummaries();
    if (selectedRef.current === BRIEF) setTick((value) => value + 1);
    if (event.type === 'board.changed' && event.projectId === selectedRef.current) void loadOverview(event.projectId);
  }), [subscribe, loadSummaries, loadOverview]);

  const refresh = async () => {
    await Promise.all([loadSummaries(), loadOverview(selectedRef.current)]);
  };

  return <div className="mission-layout">
    <aside className="mission-projects" aria-label="Projects">
      <div className="mission-projects-head">
        <h2>Projects</h2>
        <Button variant="secondary" size="small" onClick={() => setShowNewProject(true)}><Icon name="plus" />New project</Button>
      </div>
      {summaries.length > 0 && <button className={`mission-rail-brief ${selectedId === BRIEF ? 'active' : ''}`} aria-current={selectedId === BRIEF ? 'true' : undefined} onClick={() => setSelectedId(BRIEF)}>
        <strong><Icon name="check" />Brief</strong>
        <span>Every product · what needs you</span>
      </button>}
      {summaries.length === 0
        ? <p className="mission-empty">No projects yet. A project groups the repositories of one product so its agents share a board.</p>
        : <ul>
          {summaries.map(({ project, counts, topNeedsYou }) => (
            <li key={project.id}>
              <button className={project.id === selectedId ? 'active' : ''} aria-current={project.id === selectedId ? 'true' : undefined} onClick={() => setSelectedId(project.id)}>
                <span className="project-name">{project.name}</span>
                <span className="project-counts">
                  {counts.needsYou > 0 && <span className="count-needs" title="Needs you">{counts.needsYou} need you</span>}
                  <span>{counts.runningAgents} running</span>
                  <span>{counts.openTasks} open</span>
                </span>
                {topNeedsYou && <span className="project-top">{topNeedsYou.title}</span>}
              </button>
            </li>
          ))}
        </ul>}
    </aside>
    <main className="mission-main">
      {error && <div className="mission-error"><FieldError>{error}</FieldError></div>}
      {selectedId === BRIEF
        ? <BriefView onOpenWorkUnit={onOpenWorkUnit} refreshKey={tick} />
        : overview
        ? <ProjectBoard overview={overview} onChanged={refresh} onOpenWorkUnit={onOpenWorkUnit} onError={setError} subscribe={subscribe} />
        : <div className="mission-placeholder">
          <h1>Run many agents. Know where everything stands.</h1>
          <p>Create a project for each product, give it a goal, and let the orchestrator split it into tasks for Claude Code and Codex agents, each in its own branch and worktree. Everything they do lands on the project board, and anything that needs you shows up here first.</p>
          <Button variant="primary" onClick={() => setShowNewProject(true)}><Icon name="plus" />New project</Button>
        </div>}
    </main>
    {showNewProject && <ProjectForm onClose={() => setShowNewProject(false)} onCreated={async (id) => { setSelectedId(id); await loadSummaries(); }} />}
  </div>;
}

function ProjectForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => Promise<void> }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const project = await api.createProject({
        name: String(data.get('name') ?? ''),
        description: String(data.get('description') ?? ''),
        repositories: String(data.get('repositories') ?? '').split('\n').map((line) => line.trim()).filter(Boolean),
      });
      await onCreated(project.id);
      onClose();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }
  return <Dialog onClose={onClose} labelledBy="project-title">
    <p className="eyebrow">Project</p>
    <h2 id="project-title">New project</h2>
    <p className="dialog-copy">A project is one product. Its agents share a board: who works on what, which paths are claimed, decisions, and blockers.</p>
    <form className="stack-form" onSubmit={submit}>
      <label>Name <input name="name" required autoFocus placeholder="Billing" /></label>
      <label>What it is <textarea name="description" rows={2} placeholder="Invoices, payments, and the customer portal." /><small>The orchestrator reads this.</small></label>
      <label>Repositories <textarea name="repositories" rows={3} required placeholder={'/home/me/code/billing-api\n/home/me/code/billing-web'} /><small>One Git repository path per line. Task worktrees are created from these.</small></label>
      {error && <FieldError>{error}</FieldError>}
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={busy}>Create project</Button>
      </div>
    </form>
  </Dialog>;
}

/** Whether a task moving to review starts an adversary on its own, and how many times per change. */
function AutoAttackSwitch({ projectId, settings, onChanged, onError }: { projectId: string; settings: ProjectOverview['project']['settings']; onChanged: () => Promise<void>; onError: (text: string) => void }) {
  const api = useApi();
  const on = settings?.autoAttack !== false;
  const rounds = settings?.maxAutoRounds ?? 3;
  const save = async (patch: { autoAttack?: boolean; maxAutoRounds?: number }) => {
    try {
      await api.updateProject(projectId, { settings: patch });
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  return <div className="auto-attack">
    <label className="auto-attack-switch">
      <input type="checkbox" role="switch" checked={on} onChange={(event) => void save({ autoAttack: event.target.checked })} />
      <span>Attack changes in review automatically</span>
    </label>
    {on && <label className="auto-attack-rounds">
      <span>up to</span>
      <select aria-label="Automatic rounds per change" value={rounds} onChange={(event) => void save({ maxAutoRounds: Number(event.target.value) })}>
        {[1, 2, 3, 5, 10].map((count) => <option key={count} value={count}>{count}</option>)}
      </select>
      <span>round{rounds === 1 ? '' : 's'} per change</span>
    </label>}
  </div>;
}

function ProjectBoard({ overview, onChanged, onOpenWorkUnit, onError, subscribe }: { overview: ProjectOverview; onChanged: () => Promise<void>; onOpenWorkUnit: (id: string) => void; onError: (text: string) => void; subscribe: MissionControlProps['subscribe'] }) {
  const { project, counts } = overview;
  const [view, setView] = useState<'board' | 'map'>('board');
  const threadsById = useMemo(() => new Map(overview.threads.map((thread) => [thread.id, thread])), [overview.threads]);
  return <div className="project-board">
    <header className="project-header">
      <div>
        <p className="eyebrow">Project</p>
        <h1>{project.name}</h1>
        {project.description && <p className="project-description">{project.description}</p>}
        <p className="project-repos">{project.repositories.join(' · ')}</p>
        <div className="project-controls">
          <div className="board-toggle" role="group" aria-label="Project view">
            <button aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button>
            <button aria-pressed={view === 'map'} onClick={() => setView('map')}>Map</button>
          </div>
          <AutoAttackSwitch projectId={project.id} settings={project.settings} onChanged={onChanged} onError={onError} />
        </div>
      </div>
      <dl className="project-stats">
        <div><dt>Need you</dt><dd className={counts.needsYou ? 'hot' : ''}>{counts.needsYou}</dd></div>
        <div><dt>Agents running</dt><dd>{counts.runningAgents}</dd></div>
        <div><dt>Open tasks</dt><dd>{counts.openTasks}</dd></div>
      </dl>
    </header>
    {view === 'map' && <CodeMap projectId={project.id} subscribe={subscribe} onOpenWorkUnit={onOpenWorkUnit} />}
    {view === 'board' && <div className="project-grid">
      <div className="project-column">
        <NeedsYou items={overview.needsYou} onOpenWorkUnit={onOpenWorkUnit} onChanged={onChanged} onError={onError} />
        <TaskBoard overview={overview} threadsById={threadsById} onChanged={onChanged} onOpenWorkUnit={onOpenWorkUnit} onError={onError} />
        <Agents threads={overview.threads} tasks={overview.tasks} />
      </div>
      <div className="project-column side">
        <OrchestratorPanel projectId={project.id} orchestrator={overview.threads.find((thread) => thread.role === 'orchestrator')} onChanged={onChanged} />
        <Activity projectId={project.id} entries={overview.entries} tasks={overview.tasks} onChanged={onChanged} />
      </div>
    </div>}
  </div>;
}

function NeedsYou({ items, onOpenWorkUnit, onChanged, onError }: { items: NeedsYouItem[]; onOpenWorkUnit: (id: string) => void; onChanged: () => Promise<void>; onError: (text: string) => void }) {
  const api = useApi();
  const decide = async (approvalId: string, decision: 'allow' | 'deny') => {
    try {
      await api.resolveApproval(approvalId, decision);
      await onChanged();
    } catch (cause) {
      onError(message(cause));
    }
  };
  return <section className="panel mission-panel" aria-labelledby="needs-you-title">
    <div className="panel-title"><span id="needs-you-title"><Icon name="warning" />Needs you</span><span className="panel-count">{items.length}</span></div>
    {items.length === 0
      ? <p className="mission-quiet">Nothing needs you right now.</p>
      : <ul className="needs-list">
        {items.map((item, index) => (
          <li key={`${item.kind}-${item.approvalId ?? item.taskId ?? item.threadId ?? item.workUnitId ?? index}`} className={`needs-${item.kind}`}>
            <div>
              <strong>{item.title}</strong>
              <span>{item.detail}</span>
            </div>
            <div className="needs-actions">
              {item.approvalId && <>
                <Button variant="primary" size="small" onClick={() => void decide(item.approvalId!, 'allow')}>Allow</Button>
                <Button variant="secondary" size="small" onClick={() => void decide(item.approvalId!, 'deny')}>Deny</Button>
              </>}
              {item.workUnitId && <Button variant="secondary" size="small" onClick={() => onOpenWorkUnit(item.workUnitId!)}>Review</Button>}
            </div>
          </li>
        ))}
      </ul>}
  </section>;
}

function StartAgent({ task, onStarted, onError }: { task: Task; onStarted: () => Promise<void>; onError: (text: string) => void }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<ProviderKind>('claude-code');
  const [mode, setMode] = useState<RuntimeMode>('auto-accept-edits');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return <Button variant="secondary" size="small" onClick={() => setOpen(true)} aria-label={`Start an agent on ${task.title}`}><Icon name="play" />Start agent</Button>;
  const start = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.startTask(task.id, { provider, runtimeMode: mode, ...(prompt.trim() ? { prompt } : {}) });
      setOpen(false);
      await onStarted();
    } catch (cause) {
      onError(message(cause));
    } finally {
      setBusy(false);
    }
  };
  return <form className="start-agent" onSubmit={start} aria-label={`Start an agent on ${task.title}`}>
    <label>Agent<select value={provider} onChange={(event) => setProvider(event.target.value as ProviderKind)}>{PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
    <label>Permissions<select value={mode} onChange={(event) => setMode(event.target.value as RuntimeMode)}>{RUNTIME_MODES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
    <label className="wide">Extra instructions<input value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Optional" /></label>
    <div className="start-actions">
      <Button variant="secondary" size="small" onClick={() => setOpen(false)}>Cancel</Button>
      <Button variant="primary" size="small" type="submit" disabled={busy}>Start</Button>
    </div>
  </form>;
}

function TaskCard({ task, agent, onChanged, onOpenWorkUnit, onError }: { task: Task; agent: Thread | undefined; onChanged: () => Promise<void>; onOpenWorkUnit: (id: string) => void; onError: (text: string) => void }) {
  const api = useApi();
  const setStatus = async (status: TaskStatus) => {
    try {
      await api.updateTask(task.id, { status });
      await onChanged();
    } catch (cause) {
      onError(message(cause));
    }
  };
  const running = agent?.status === 'running';
  return <article className="task-card" aria-label={task.title}>
    <header>
      <h4>{task.title}</h4>
      <label className="visually-hidden" htmlFor={`status-${task.id}`}>Status of {task.title}</label>
      <select id={`status-${task.id}`} value={task.status} onChange={(event) => void setStatus(event.target.value as TaskStatus)}>
        {[...COLUMNS, { status: 'cancelled' as const, label: 'Cancelled' }].map((column) => <option key={column.status} value={column.status}>{column.label}</option>)}
      </select>
    </header>
    {task.description && <p className="task-description">{task.description}</p>}
    {task.contract && <p className={`contract-badge contract-${task.contract.status}`} title={task.contract.intent}>
      {task.contract.status === 'approved' ? 'Contract approved' : 'Contract awaiting approval'}
      {task.contract.status === 'draft' && <button className="link-like" onClick={() => void api.approveContract(task.id).then(onChanged).catch((cause: unknown) => onError(message(cause)))}>Approve</button>}
    </p>}
    {agent && <p className={`task-agent ${running ? 'running' : agent.lastTurnOutcome ?? ''}`}>
      <span className="thread-dot" aria-hidden="true" />
      {providerLabel(agent.provider)} · {running ? 'working' : agent.lastTurnOutcome ?? 'idle'} · {modeLabel(agent.runtimeMode)}
    </p>}
    {task.claims.length > 0 && <p className="task-claims" title="Claimed paths">{task.claims.join(', ')}</p>}
    <p className="task-by">by {actorLabel(task.createdBy)}</p>
    <div className="task-actions">
      {!running && task.status !== 'done' && task.status !== 'cancelled' && <StartAgent task={task} onStarted={onChanged} onError={onError} />}
      {task.workUnitId && <Button variant="secondary" size="small" onClick={() => onOpenWorkUnit(task.workUnitId!)}>Review</Button>}
    </div>
  </article>;
}

function TaskBoard({ overview, threadsById, onChanged, onOpenWorkUnit, onError }: { overview: ProjectOverview; threadsById: Map<string, Thread>; onChanged: () => Promise<void>; onOpenWorkUnit: (id: string) => void; onError: (text: string) => void }) {
  const api = useApi();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [claims, setClaims] = useState('');
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    try {
      await api.createTask(overview.project.id, { title, description, claims: claims.split(',').map((item) => item.trim()).filter(Boolean) });
      setTitle('');
      setDescription('');
      setClaims('');
      await onChanged();
    } catch (cause) {
      onError(message(cause));
    }
  };
  return <section className="panel mission-panel" aria-labelledby="tasks-title">
    <div className="panel-title"><span id="tasks-title"><Icon name="check" />Tasks</span><span className="panel-count">{overview.tasks.length}</span></div>
    <div className="task-columns">
      {COLUMNS.map((column) => {
        const tasks = overview.tasks.filter((task) => task.status === column.status);
        return <div key={column.status} className="task-column" aria-label={`${column.label} tasks`} role="group">
          <h3>{column.label} <span>{tasks.length}</span></h3>
          {tasks.map((task) => <TaskCard key={task.id} task={task} agent={task.assigneeThreadId ? threadsById.get(task.assigneeThreadId) : undefined} onChanged={onChanged} onOpenWorkUnit={onOpenWorkUnit} onError={onError} />)}
        </div>;
      })}
    </div>
    <form className="add-task" onSubmit={add}>
      <label className="visually-hidden" htmlFor="new-task-title">New task</label>
      <input id="new-task-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="New task title" />
      <label className="visually-hidden" htmlFor="new-task-description">Task details</label>
      <input id="new-task-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Details (optional)" />
      <label className="visually-hidden" htmlFor="new-task-claims">Claimed paths</label>
      <input id="new-task-claims" value={claims} onChange={(event) => setClaims(event.target.value)} placeholder="Claims, e.g. src/api/** (optional)" />
      <Button variant="primary" size="small" type="submit" disabled={!title.trim()}><Icon name="plus" />Add task</Button>
    </form>
  </section>;
}

function Agents({ threads, tasks }: { threads: Thread[]; tasks: Task[] }) {
  const api = useApi();
  const workers = threads.filter((thread) => thread.role === 'worker');
  if (workers.length === 0) return null;
  const taskTitle = (id?: string) => tasks.find((task) => task.id === id)?.title;
  const parent = (id?: string) => threads.find((thread) => thread.id === id);
  return <section className="panel mission-panel" aria-labelledby="agents-title">
    <div className="panel-title"><span id="agents-title"><Icon name="agent" />Agents</span><span className="panel-count">{workers.filter((thread) => thread.status === 'running').length} running</span></div>
    <ul className="agent-list">
      {workers.map((thread) => (
        <li key={thread.id}>
          <span className={`thread-dot status-${thread.status === 'running' ? 'running' : thread.lastTurnOutcome ?? 'idle'}`} aria-hidden="true" />
          <span className="agent-main">
            <strong>{taskTitle(thread.taskId) ?? thread.title}</strong>
            <span>{providerLabel(thread.provider)} · {modeLabel(thread.runtimeMode)}{thread.parentThreadId ? ` · started by ${parent(thread.parentThreadId)?.role === 'orchestrator' ? 'the orchestrator' : 'another agent'}` : thread.createdBy ? ` · started by ${thread.createdBy.name}` : ''}</span>
          </span>
          <span className="agent-state">{thread.status === 'running' ? 'working' : thread.lastTurnOutcome ?? 'idle'}</span>
          {thread.status === 'running' && <Button variant="secondary" size="small" onClick={() => void api.stopThread(thread.id)} aria-label={`Stop ${taskTitle(thread.taskId) ?? thread.title}`}>Stop</Button>}
        </li>
      ))}
    </ul>
  </section>;
}

export function OrchestratorPanel({ projectId, orchestrator, onChanged }: { projectId: string; orchestrator: Thread | undefined; onChanged: () => Promise<void> }) {
  const api = useApi();
  const [events, setEvents] = useState<ThreadEvent[]>([]);
  const [thread, setThread] = useState<Thread | undefined>(orchestrator);
  const [prompt, setPrompt] = useState('');
  const [provider, setProvider] = useState<ProviderKind>('claude-code');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const orchestratorId = orchestrator?.id;

  useEffect(() => {
    setEvents([]);
    setThread(orchestrator);
    if (!orchestratorId) return;
    return api.threadEvents(orchestratorId, 0, (event) => {
      if (event.type === 'thread.updated') setThread(event.thread);
      else setEvents((current) => current.length > 0 && current[current.length - 1]!.seq >= event.event.seq ? current : [...current, event.event]);
    });
  }, [api, orchestratorId]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => toRows(events).slice(-VISIBLE_ORCHESTRATOR_ROWS), [events]);
  const running = thread?.status === 'running';

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!prompt.trim()) return;
    setBusy(true);
    setError('');
    try {
      const detail: ThreadDetail = await api.messageOrchestrator(projectId, { provider, prompt });
      if (!orchestratorId) setEvents(detail.events);
      setPrompt('');
      await onChanged();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  return <section className="panel mission-panel orchestrator" aria-labelledby="orchestrator-title">
    <div className="panel-title">
      <span id="orchestrator-title"><Icon name="agent" />Orchestrator</span>
      {thread && <span className="panel-count">{providerLabel(thread.provider)} · {running ? 'working' : 'idle'}</span>}
    </div>
    <div className="orchestrator-transcript" aria-live="polite">
      {rows.length === 0
        ? <p className="mission-quiet">Give the orchestrator a goal. It splits the work into tasks, starts agents on them, follows their results, and asks you when a decision is yours.</p>
        : rows.map((row) => <TranscriptRow key={row.key} row={row} />)}
      {running && <div className="thread-working" role="status">Orchestrator is working…</div>}
    </div>
    <form className="orchestrator-composer" onSubmit={send}>
      <label className="visually-hidden" htmlFor="orchestrator-prompt">Message the orchestrator</label>
      <textarea id="orchestrator-prompt" rows={3} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder={thread ? 'Steer the orchestrator…' : 'What should get done? e.g. “Ship CSV export: API endpoint, UI button, tests.”'} />
      <div className="composer-controls">
        {!thread && <label>Orchestrator<select value={provider} onChange={(event) => setProvider(event.target.value as ProviderKind)}>{PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
        <span className="composer-hint">Runs read-only and drives other agents.</span>
        <Button variant="primary" size="small" type="submit" disabled={busy || running || !prompt.trim()}><Icon name="play" />{thread ? 'Send' : 'Start orchestrator'}</Button>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </form>
  </section>;
}

export function Activity({ projectId, entries, tasks, onChanged }: { projectId: string; entries: BoardEntry[]; tasks: Task[]; onChanged: () => Promise<void> }) {
  const api = useApi();
  const [text, setText] = useState('');
  const [kind, setKind] = useState<BoardEntry['kind']>('note');
  const title = (id?: string) => tasks.find((task) => task.id === id)?.title;
  const post = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    await api.postUpdate(projectId, { kind, text });
    setText('');
    await onChanged();
  };
  return <section className="panel mission-panel" aria-labelledby="activity-title">
    <div className="panel-title"><span id="activity-title"><Icon name="refresh" />Activity</span></div>
    <form className="post-update" onSubmit={post}>
      <label className="visually-hidden" htmlFor="update-kind">Update kind</label>
      <select id="update-kind" value={kind} onChange={(event) => setKind(event.target.value as BoardEntry['kind'])}>
        <option value="note">Note</option><option value="decision">Decision</option><option value="blocker">Blocker</option><option value="handoff">Handoff</option>
      </select>
      <label className="visually-hidden" htmlFor="update-text">Post to the board</label>
      <input id="update-text" value={text} onChange={(event) => setText(event.target.value)} placeholder="Post to the board (agents read this)" />
      <Button variant="secondary" size="small" type="submit" disabled={!text.trim()}>Post</Button>
    </form>
    <ol className="activity-feed">
      {entries.map((entry) => (
        <li key={entry.id} className={`entry-${entry.kind}`}>
          <span className="entry-kind">{ENTRY_LABEL[entry.kind]}</span>
          <div>
            <p>{entry.text}</p>
            <span className="entry-meta">{actorLabel(entry.actor)}{entry.taskId && title(entry.taskId) ? ` · ${title(entry.taskId)}` : ''} · {relativeTime(entry.at)}</span>
          </div>
        </li>
      ))}
    </ol>
  </section>;
}
