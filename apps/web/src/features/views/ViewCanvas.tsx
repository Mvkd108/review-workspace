import { useEffect, useState, type FormEvent } from 'react';
import type { BoardEvent, ProviderKind, Session, ViewSpec, Widget, WidgetCatalogEntry, WorkUnitView } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { FieldError } from '../../components/ErrorBanner';
import { Icon } from '../../components/Icon';
import { PROVIDERS } from '../threads/ThreadPanel';
import { useViewData } from './useViewData';
import { SELF_FRAMED, WidgetBody } from './widgets';
import './views.css';

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

const SPANS = [{ value: 1, label: 'One third' }, { value: 2, label: 'Two thirds' }, { value: 3, label: 'Full width' }] as const;

export interface ViewCanvasProps {
  view: ViewSpec;
  session: Session | null;
  workUnits: readonly WorkUnitView[];
  refreshKey: number;
  subscribe: (listener: (event: BoardEvent) => void) => () => void;
  onOpenWorkUnit: (id: string) => void;
  onChanged: (view: ViewSpec | null) => void;
}

/**
 * One view: the widgets a person asked for, on live data. Ask for a change in
 * words, or customize by hand. Only the owner can change a view; anyone can
 * duplicate a shared one and make it theirs.
 */
export function ViewCanvas({ view, session, workUnits, refreshKey, subscribe, onOpenWorkUnit, onChanged }: ViewCanvasProps) {
  const api = useApi();
  const mine = !session || session.local || session.user.id === view.ownerId;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Widget[]>(view.widgets);
  const [name, setName] = useState(view.name);
  const widgets = editing ? draft : view.widgets;
  const { data, error: loadError, reload } = useViewData(widgets, refreshKey);

  useEffect(() => { if (!editing) { setDraft(view.widgets); setName(view.name); } }, [view, editing]);

  const [error, setError] = useState('');
  const save = async (patch: Parameters<typeof api.updateView>[1]) => {
    try {
      onChanged(await api.updateView(view.id, patch));
      setError('');
      return true;
    } catch (cause) {
      setError(message(cause));
      return false;
    }
  };
  const finish = async () => {
    if (await save({ name: name.trim() || view.name, widgets: draft })) setEditing(false);
  };
  const duplicate = async () => {
    try { onChanged(await api.duplicateView(view.id)); } catch (cause) { setError(message(cause)); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete the view “${view.name}”? This cannot be undone.`)) return;
    try { await api.deleteView(view.id); onChanged(null); } catch (cause) { setError(message(cause)); }
  };

  return <div className="view-page">
    <header className="view-head">
      <div className="view-title">
        <p className="eyebrow">{mine ? (view.shared ? 'Your view · shared with the team' : 'Your view') : `Shared by ${view.ownerName}`}</p>
        {editing
          ? <><label className="visually-hidden" htmlFor="view-name">View name</label><input id="view-name" className="view-name-input" value={name} onChange={(event) => setName(event.target.value)} /></>
          : <h1>{view.name}</h1>}
      </div>
      <div className="view-actions">
        {mine && !editing && <Button variant="secondary" size="small" onClick={() => setEditing(true)}>Customize</Button>}
        {editing && <>
          <Button variant="secondary" size="small" onClick={() => { setEditing(false); setDraft(view.widgets); setName(view.name); }}>Cancel</Button>
          <Button variant="primary" size="small" onClick={() => void finish()}><Icon name="check" />Done</Button>
        </>}
        {mine && !editing && <label className="share-toggle"><input type="checkbox" checked={view.shared} onChange={(event) => void save({ shared: event.target.checked })} />Share with team</label>}
        {!editing && <Button variant="secondary" size="small" onClick={() => void duplicate()}>{mine ? 'Duplicate' : 'Make a copy'}</Button>}
        {mine && !editing && <Button variant="secondary" size="small" onClick={() => void remove()} aria-label={`Delete view ${view.name}`}>Delete</Button>}
      </div>
    </header>

    {mine && !editing && <AskBar viewId={view.id} onResult={onChanged} />}
    {editing && <Customizer draft={draft} setDraft={setDraft} projects={data.summaries.map((summary) => summary.project)} />}
    {(error || loadError) && <div className="view-errors"><FieldError>{error || loadError}</FieldError></div>}

    <div className={`view-grid ${editing ? 'editing' : ''}`}>
      {widgets.map((widget, index) => (
        <section key={widget.id} className={`widget span-${widget.span} type-${widget.type} ${SELF_FRAMED.has(widget.type) ? 'self-framed' : ''}`} aria-labelledby={`w-${widget.id}`}>
          <header className="widget-head">
            <h2 id={`w-${widget.id}`}>{widget.title}</h2>
            {editing && <WidgetTools index={index} draft={draft} setDraft={setDraft} />}
          </header>
          {editing && <WidgetSettings widget={widget} index={index} setDraft={setDraft} projects={data.summaries.map((summary) => summary.project)} />}
          <div className="widget-body">
            <WidgetBody widget={widget} context={{ data, workUnits, onOpenWorkUnit, subscribe, reload }} />
          </div>
        </section>
      ))}
    </div>
  </div>;
}

/** Say what to change: an instant edit, optionally refined by a designer agent. */
export function AskBar({ viewId, onResult }: { viewId?: string; onResult: (view: ViewSpec) => void }) {
  const api = useApi();
  const [prompt, setPrompt] = useState('');
  const [refine, setRefine] = useState<'' | ProviderKind>('');
  const [busy, setBusy] = useState(false);
  const [understood, setUnderstood] = useState<string[]>([]);
  const [designer, setDesigner] = useState<{ threadId: string; done: boolean } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!designer || designer.done) return;
    return api.threadEvents(designer.threadId, 0, (event) => {
      if (event.type === 'thread.updated' && event.thread.status !== 'running') {
        setDesigner({ threadId: designer.threadId, done: true });
        if (viewId) void api.view(viewId).then(onResult, () => undefined);
      }
    });
  }, [api, designer, viewId]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!prompt.trim()) return;
    setBusy(true);
    try {
      const result = await api.composeView({ prompt, ...(viewId ? { viewId } : {}), ...(refine ? { refineWith: refine } : {}) });
      setUnderstood(result.understood);
      setDesigner(result.threadId ? { threadId: result.threadId, done: false } : null);
      setPrompt('');
      setError('');
      onResult(result.view);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  return <form className="ask-bar" onSubmit={submit}>
    <div className="ask-row">
      <Icon name="search" />
      <label className="visually-hidden" htmlFor={`ask-${viewId ?? 'new'}`}>{viewId ? 'Describe a change to this view' : 'Describe the view you want'}</label>
      <input
        id={`ask-${viewId ?? 'new'}`}
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        placeholder={viewId ? 'Change it in words: “make the map full width, remove activity, add track records, dark mode”' : 'What do you want to see? e.g. “what needs me in Billing, codex agents, and collisions”'}
      />
      <label className="visually-hidden" htmlFor={`refine-${viewId ?? 'new'}`}>Who builds it</label>
      <select id={`refine-${viewId ?? 'new'}`} value={refine} onChange={(event) => setRefine(event.target.value as '' | ProviderKind)}>
        <option value="">Instant</option>
        {PROVIDERS.map((provider) => <option key={provider.id} value={provider.id}>Refine with {provider.label}</option>)}
      </select>
      <Button variant="primary" size="small" type="submit" disabled={busy || !prompt.trim()}>{viewId ? 'Apply' : 'Build view'}</Button>
    </div>
    {(understood.length > 0 || designer) && <ul className="understood" aria-live="polite">
      {understood.map((line) => <li key={line}><Icon name="check" />{line}</li>)}
      {designer && <li className={designer.done ? '' : 'working'}><Icon name="agent" />{designer.done ? 'Designer agent finished' : 'Designer agent is refining this view…'}</li>}
    </ul>}
    {error && <FieldError>{error}</FieldError>}
  </form>;
}

function Customizer({ draft, setDraft, projects }: { draft: Widget[]; setDraft: (update: (current: Widget[]) => Widget[]) => void; projects: { id: string; name: string }[] }) {
  const api = useApi();
  const [catalog, setCatalog] = useState<WidgetCatalogEntry[]>([]);
  const [type, setType] = useState('');
  useEffect(() => { void api.viewCatalog().then(setCatalog, () => undefined); }, [api]);
  const add = () => {
    const entry = catalog.find((item) => item.type === type);
    if (!entry) return;
    setDraft((current) => [...current, { id: `new-${Date.now().toString(36)}`, type: entry.type, title: entry.title, span: entry.defaultSpan, filter: {} }]);
    setType('');
  };
  const chosen = catalog.find((item) => item.type === type);
  return <div className="customizer">
    <label htmlFor="add-widget">Add a widget</label>
    <select id="add-widget" value={type} onChange={(event) => setType(event.target.value)}>
      <option value="">Choose…</option>
      {catalog.map((entry) => <option key={entry.type} value={entry.type}>{entry.title}</option>)}
    </select>
    <Button variant="secondary" size="small" onClick={add} disabled={!type || draft.length >= 24}><Icon name="plus" />Add</Button>
    <span className="customizer-hint">{chosen ? chosen.description : `${draft.length} widget${draft.length === 1 ? '' : 's'}${projects.length ? '' : ' · create a project to scope widgets'}`}</span>
  </div>;
}

function WidgetTools({ index, draft, setDraft }: { index: number; draft: Widget[]; setDraft: (update: (current: Widget[]) => Widget[]) => void }) {
  const widget = draft[index]!;
  const move = (delta: number) => setDraft((current) => {
    const next = [...current];
    const [item] = next.splice(index, 1);
    next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, item!);
    return next;
  });
  return <div className="widget-tools">
    <button type="button" onClick={() => move(-1)} disabled={index === 0} aria-label={`Move ${widget.title} earlier`}>↑</button>
    <button type="button" onClick={() => move(1)} disabled={index === draft.length - 1} aria-label={`Move ${widget.title} later`}>↓</button>
    <button type="button" onClick={() => setDraft((current) => current.filter((_, position) => position !== index))} disabled={draft.length === 1} aria-label={`Remove ${widget.title}`}><Icon name="close" /></button>
  </div>;
}

function WidgetSettings({ widget, index, setDraft, projects }: { widget: Widget; index: number; setDraft: (update: (current: Widget[]) => Widget[]) => void; projects: { id: string; name: string }[] }) {
  const patch = (change: Partial<Widget>) => setDraft((current) => current.map((item, position) => (position === index ? { ...item, ...change } : item)));
  const scoped = !['track-records', 'note'].includes(widget.type);
  const id = (field: string) => `${field}-${widget.id}`;
  return <div className="widget-settings">
    <label htmlFor={id('title')}>Title<input id={id('title')} value={widget.title} onChange={(event) => patch({ title: event.target.value })} /></label>
    <label htmlFor={id('span')}>Width<select id={id('span')} value={widget.span} onChange={(event) => patch({ span: Number(event.target.value) as Widget['span'] })}>
      {SPANS.map((span) => <option key={span.value} value={span.value}>{span.label}</option>)}
    </select></label>
    {scoped && <label htmlFor={id('project')}>Project<select id={id('project')} value={widget.filter.projectId ?? ''} onChange={(event) => {
      const { projectId: _drop, ...rest } = widget.filter;
      patch({ filter: event.target.value ? { ...rest, projectId: event.target.value } : rest });
    }}>
      <option value="">Every project</option>
      {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
    </select></label>}
    {widget.type === 'note' && <label htmlFor={id('text')} className="wide">Text<textarea id={id('text')} rows={3} value={widget.filter.text ?? ''} onChange={(event) => patch({ filter: { ...widget.filter, text: event.target.value } })} /></label>}
  </div>;
}
