import type { ReactNode } from 'react';
import type { BoardEvent, Disposition, StatMetric, Task, TaskStatus, Thread, Widget, WorkUnitView } from '@review-workspace/schema';
import { Button } from '../../components/Button';
import { relativeTime } from '../../components/RelativeTime';
import { providerName } from '../../components/agentColor';
import { Activity, OrchestratorPanel } from '../mission/MissionControl';
import { HouseRules, TrackRecords } from '../mission/BriefView';
import { CodeMap } from '../mission/CodeMap';
import { scope, type ViewData } from './useViewData';

export interface WidgetContext {
  data: ViewData;
  workUnits: readonly WorkUnitView[];
  onOpenWorkUnit: (id: string) => void;
  subscribe: (listener: (event: BoardEvent) => void) => () => void;
  reload: () => Promise<void>;
}

const METRIC_LABEL: Record<StatMetric, string> = {
  'needs-you': 'need you',
  cleared: 'cleared',
  'running-agents': 'agents working',
  'open-tasks': 'open tasks',
  'adversary-breaks': 'adversary breaks',
  'contracts-violated': 'contracts violated',
  'rules-learned': 'rules learned',
  turns: 'agent turns',
};
const DEFAULT_METRICS: StatMetric[] = ['needs-you', 'cleared', 'running-agents', 'open-tasks'];
const STATUS_LABEL: Record<TaskStatus, string> = { todo: 'To do', 'in-progress': 'In progress', blocked: 'Blocked', review: 'In review', done: 'Done', cancelled: 'Cancelled' };
const DISPOSITION_LABEL: Record<Disposition, string> = { 'needs-you': 'Needs you', audit: 'Audit', cleared: 'Cleared' };

function Quiet({ children }: { children: ReactNode }) {
  return <p className="widget-quiet">{children}</p>;
}

function projectName(data: ViewData, id: string | undefined) {
  return data.summaries.find((summary) => summary.project.id === id)?.project.name;
}

/** Projects a widget covers, with a message when it needs exactly one. */
function singleProject(widget: Widget, data: ViewData): string | undefined {
  if (widget.filter.projectId) return widget.filter.projectId;
  return data.summaries.length === 1 ? data.summaries[0]!.project.id : undefined;
}

function queueEntries(widget: Widget, data: ViewData) {
  const projects = new Set(scope(widget, data.summaries));
  return (data.queue?.entries ?? []).filter((entry) => !widget.filter.projectId || (entry.projectId && projects.has(entry.projectId)));
}

function Stats({ widget, data }: { widget: Widget; data: ViewData }) {
  const projects = new Set(scope(widget, data.summaries));
  const summaries = data.summaries.filter((summary) => projects.has(summary.project.id));
  const entries = queueEntries(widget, data);
  const value = (metric: StatMetric): number => {
    switch (metric) {
      case 'needs-you': return entries.filter((entry) => entry.disposition === 'needs-you').length;
      case 'cleared': return entries.filter((entry) => entry.disposition === 'cleared').length;
      case 'running-agents': return summaries.reduce((sum, item) => sum + item.counts.runningAgents, 0);
      case 'open-tasks': return summaries.reduce((sum, item) => sum + item.counts.openTasks, 0);
      case 'adversary-breaks': return data.brief?.adversaryBreaks ?? 0;
      case 'contracts-violated': return data.brief?.contractsViolated ?? 0;
      case 'rules-learned': return data.brief?.rulesLearned ?? 0;
      case 'turns': return data.brief?.turns ?? 0;
    }
  };
  const metrics = widget.filter.metrics?.length ? widget.filter.metrics : DEFAULT_METRICS;
  return <ul className="widget-stats">
    {metrics.map((metric) => {
      const number = value(metric);
      const hot = number > 0 && (metric === 'needs-you' || metric === 'adversary-breaks' || metric === 'contracts-violated');
      return <li key={metric} className={`${hot ? 'hot' : ''} ${number ? '' : 'zero'}`}><strong>{number}</strong><span>{METRIC_LABEL[metric]}</span></li>;
    })}
  </ul>;
}

function AttentionList({ widget, data, onOpenWorkUnit }: { widget: Widget; data: ViewData; onOpenWorkUnit: (id: string) => void }) {
  const wanted = widget.filter.dispositions;
  const entries = queueEntries(widget, data).filter((entry) => !wanted?.length || wanted.includes(entry.disposition)).slice(0, widget.filter.limit ?? 20);
  if (!data.queue) return <Quiet>Loading the queue…</Quiet>;
  if (entries.length === 0) return <Quiet>{wanted?.length === 1 && wanted[0] === 'needs-you' ? 'Nothing needs you.' : 'Nothing here.'}</Quiet>;
  return <ul className="widget-list">
    {entries.map((entry) => (
      <li key={entry.workUnitId}>
        <span className={`widget-tag tag-${entry.disposition}`}>{DISPOSITION_LABEL[entry.disposition]}</span>
        <div className="widget-main">
          <strong>{entry.title}</strong>
          <span>{entry.projectName ? `${entry.projectName} · ` : ''}{entry.reasons.slice(0, 2).join(' · ')}</span>
        </div>
        <Button variant="secondary" size="small" onClick={() => onOpenWorkUnit(entry.workUnitId)} aria-label={`Review ${entry.title}`}>Review</Button>
      </li>
    ))}
  </ul>;
}

function Changes({ widget, data, workUnits, onOpenWorkUnit }: { widget: Widget; data: ViewData; workUnits: readonly WorkUnitView[]; onOpenWorkUnit: (id: string) => void }) {
  let ids: Set<string> | undefined;
  if (widget.filter.projectId) ids = new Set(data.overviews.get(widget.filter.projectId)?.workUnits.map((unit) => unit.workUnitId) ?? []);
  const needsYou = new Set((data.queue?.entries ?? []).filter((entry) => entry.disposition === 'needs-you').map((entry) => entry.workUnitId));
  const rows = workUnits
    .filter((view) => !ids || ids.has(view.workUnit.id))
    .filter((view) => !widget.filter.flaggedOnly || needsYou.has(view.workUnit.id) || view.risk.level === 'high')
    .slice(0, widget.filter.limit ?? 20);
  if (rows.length === 0) return <Quiet>{widget.filter.flaggedOnly ? 'No change has a problem.' : 'No active changes.'}</Quiet>;
  return <ul className="widget-list">
    {rows.map((view) => (
      <li key={view.workUnit.id}>
        <span className={`widget-tag tag-${view.mergeReadiness.status}`}>{view.mergeReadiness.status === 'ready' ? 'Ready' : view.mergeReadiness.status === 'blocked' ? 'Blocked' : 'Unknown'}</span>
        <div className="widget-main">
          <strong>{view.workUnit.task}</strong>
          <span><code>{view.workUnit.branch}</code>{view.change ? ` · ${view.change.files.length} file${view.change.files.length === 1 ? '' : 's'}` : ''}{view.risk.reasons[0] ? ` · ${view.risk.reasons[0].label}` : ''}</span>
        </div>
        <Button variant="secondary" size="small" onClick={() => onOpenWorkUnit(view.workUnit.id)} aria-label={`Open ${view.workUnit.task}`}>Open</Button>
      </li>
    ))}
  </ul>;
}

function overviewsFor(widget: Widget, data: ViewData) {
  return scope(widget, data.summaries).flatMap((id) => (data.overviews.get(id) ? [data.overviews.get(id)!] : []));
}

function Tasks({ widget, data, onOpenWorkUnit }: { widget: Widget; data: ViewData; onOpenWorkUnit: (id: string) => void }) {
  const overviews = overviewsFor(widget, data);
  const statuses = widget.filter.statuses;
  const tasks = overviews.flatMap((overview) => overview.tasks.map((task) => ({ task, overview })))
    .filter(({ task }) => (statuses?.length ? statuses.includes(task.status) : task.status !== 'done' && task.status !== 'cancelled'))
    .slice(0, widget.filter.limit ?? 30);
  if (tasks.length === 0) return <Quiet>No tasks match.</Quiet>;
  const agent = (task: Task, threads: Thread[]) => threads.find((thread) => thread.id === task.assigneeThreadId);
  return <ul className="widget-list">
    {tasks.map(({ task, overview }) => {
      const thread = agent(task, overview.threads);
      return <li key={task.id}>
        <span className={`widget-tag tag-task-${task.status}`}>{STATUS_LABEL[task.status]}</span>
        <div className="widget-main">
          <strong>{task.title}</strong>
          <span>{widget.filter.projectId ? '' : `${overview.project.name} · `}{thread ? `${providerName(thread.provider)} ${thread.status === 'running' ? 'working' : 'idle'}` : 'no agent'}{task.contract ? ` · contract ${task.contract.status}` : ''}</span>
        </div>
        {task.workUnitId && <Button variant="secondary" size="small" onClick={() => onOpenWorkUnit(task.workUnitId!)} aria-label={`Open ${task.title}`}>Open</Button>}
      </li>;
    })}
  </ul>;
}

function Agents({ widget, data }: { widget: Widget; data: ViewData }) {
  const overviews = overviewsFor(widget, data);
  const rows = overviews.flatMap((overview) => overview.threads
    .filter((thread) => thread.role !== 'designer' && (!widget.filter.provider || thread.provider === widget.filter.provider))
    .map((thread) => ({ thread, overview, task: overview.tasks.find((task) => task.id === thread.taskId) })))
    .sort((a, b) => Number(b.thread.status === 'running') - Number(a.thread.status === 'running') || b.thread.updatedAt.localeCompare(a.thread.updatedAt))
    .slice(0, widget.filter.limit ?? 20);
  if (rows.length === 0) return <Quiet>No agents{widget.filter.provider ? ` on ${providerName(widget.filter.provider)}` : ''} yet.</Quiet>;
  return <ul className="widget-list agents">
    {rows.map(({ thread, overview, task }) => (
      <li key={thread.id}>
        <span className={`thread-dot status-${thread.status === 'running' ? 'running' : thread.lastTurnOutcome ?? 'idle'}`} aria-hidden="true" />
        <div className="widget-main">
          <strong>{thread.role === 'orchestrator' ? 'Orchestrator' : task?.title ?? thread.title}</strong>
          <span>{providerName(thread.provider)}{widget.filter.projectId ? '' : ` · ${overview.project.name}`} · {thread.status === 'running' ? 'working' : thread.lastTurnOutcome ?? 'idle'} · {relativeTime(thread.updatedAt)}</span>
        </div>
      </li>
    ))}
  </ul>;
}

function MergedActivity({ widget, data, reload }: { widget: Widget; data: ViewData; reload: () => Promise<void> }) {
  const one = widget.filter.projectId ? data.overviews.get(widget.filter.projectId) : undefined;
  if (one) return <Activity projectId={one.project.id} entries={one.entries.slice(0, widget.filter.limit ?? 30)} tasks={one.tasks} onChanged={reload} />;
  const entries = overviewsFor(widget, data).flatMap((overview) => overview.entries.map((entry) => ({ entry, name: overview.project.name })))
    .sort((a, b) => b.entry.at.localeCompare(a.entry.at))
    .slice(0, widget.filter.limit ?? 30);
  if (entries.length === 0) return <Quiet>Nothing posted yet.</Quiet>;
  return <ol className="widget-feed">
    {entries.map(({ entry, name }) => (
      <li key={entry.id} className={`entry-${entry.kind}`}>
        <p>{entry.text}</p>
        <span>{name} · {entry.actor.name} · {relativeTime(entry.at)}</span>
      </li>
    ))}
  </ol>;
}

function Radar({ widget, data, onOpenWorkUnit }: { widget: Widget; data: ViewData; onOpenWorkUnit: (id: string) => void }) {
  const collisions = scope(widget, data.summaries).flatMap((id) => (data.maps.get(id)?.collisions ?? []).map((collision) => ({ collision, name: projectName(data, id) })));
  if (collisions.length === 0) return <Quiet>No branches collide.</Quiet>;
  const label = { conflict: 'Conflict', overlap: 'Overlap', predicted: 'Will collide' } as const;
  return <ul className="widget-list">
    {collisions.map(({ collision, name }) => (
      <li key={`${collision.a.branch}-${collision.b.branch}-${collision.paths[0]}`}>
        <span className={`widget-tag tag-${collision.kind}`}>{label[collision.kind]}</span>
        <div className="widget-main">
          <strong>{collision.a.taskTitle ?? collision.a.branch} × {collision.b.taskTitle ?? collision.b.branch}</strong>
          <span>{widget.filter.projectId ? '' : `${name} · `}{collision.paths.slice(0, 2).join(', ')}{collision.paths.length > 2 ? ` +${collision.paths.length - 2}` : ''}</span>
        </div>
        {collision.a.workUnitId && <Button variant="secondary" size="small" onClick={() => onOpenWorkUnit(collision.a.workUnitId)} aria-label={`Open ${collision.a.branch}`}>Open</Button>}
      </li>
    ))}
  </ul>;
}

function Note({ widget }: { widget: Widget }) {
  const text = widget.filter.text?.trim();
  if (!text) return <Quiet>An empty note. Customize the view to write in it.</Quiet>;
  return <div className="widget-note">{text.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>;
}

/** Widgets that bring their own panel: the frame hides their inner title so the view's title shows. */
export const SELF_FRAMED: ReadonlySet<Widget['type']> = new Set(['track-records', 'house-rules', 'orchestrator']);

export function WidgetBody({ widget, context }: { widget: Widget; context: WidgetContext }) {
  const { data, onOpenWorkUnit, subscribe, reload, workUnits } = context;
  switch (widget.type) {
    case 'stats': return <Stats widget={widget} data={data} />;
    case 'attention': return <AttentionList widget={widget} data={data} onOpenWorkUnit={onOpenWorkUnit} />;
    case 'changes': return <Changes widget={widget} data={data} workUnits={workUnits} onOpenWorkUnit={onOpenWorkUnit} />;
    case 'tasks': return <Tasks widget={widget} data={data} onOpenWorkUnit={onOpenWorkUnit} />;
    case 'agents': return <Agents widget={widget} data={data} />;
    case 'activity': return <MergedActivity widget={widget} data={data} reload={reload} />;
    case 'radar': return <Radar widget={widget} data={data} onOpenWorkUnit={onOpenWorkUnit} />;
    case 'note': return <Note widget={widget} />;
    case 'track-records': return <TrackRecords records={data.records.filter((record) => !widget.filter.provider || record.provider === widget.filter.provider)} />;
    case 'house-rules': return <HouseRules rules={data.rules} onChanged={reload} />;
    case 'map': {
      const projectId = singleProject(widget, data);
      return projectId
        ? <CodeMap projectId={projectId} subscribe={subscribe} onOpenWorkUnit={onOpenWorkUnit} />
        : <Quiet>{data.summaries.length ? 'A map shows one project. Customize the view to choose which.' : 'Create a project to see its map.'}</Quiet>;
    }
    case 'orchestrator': {
      const projectId = singleProject(widget, data);
      if (!projectId) return <Quiet>{data.summaries.length ? 'An orchestrator works on one project. Customize the view to choose which.' : 'Create a project to start an orchestrator.'}</Quiet>;
      const overview = data.overviews.get(projectId);
      return <OrchestratorPanel projectId={projectId} orchestrator={overview?.threads.find((thread) => thread.role === 'orchestrator')} onChanged={reload} />;
    }
  }
}
