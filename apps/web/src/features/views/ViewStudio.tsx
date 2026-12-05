import { useEffect, useState } from 'react';
import type { HousekeepingStatus, Preferences, ProjectSummary, ViewSpec, ViewTemplate } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { FieldError } from '../../components/ErrorBanner';
import { AskBar } from './ViewCanvas';
import './views.css';

const EXAMPLES = [
  'What needs me across every product, and which agents are working',
  'Codex agents, blocked tasks, and collisions in one place',
  'Track records and house rules, then everything the adversaries broke',
  'Just the orchestrator and the map for my main project, full width',
];

/** Make a new view: describe it, or start from a template for a way of working. */
export function ViewStudio({ onCreated }: { onCreated: (view: ViewSpec) => void }) {
  const api = useApi();
  const [templates, setTemplates] = useState<ViewTemplate[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectFor, setProjectFor] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    void Promise.all([api.viewTemplates(), api.projects()]).then(([nextTemplates, nextProjects]) => {
      setTemplates(nextTemplates);
      setProjects(nextProjects);
    }, (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [api]);

  const use = async (template: ViewTemplate) => {
    try {
      onCreated(await api.fromTemplate(template.id, projectFor[template.id] || undefined));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return <div className="studio">
    <header className="studio-head">
      <p className="eyebrow">New view</p>
      <h1>What do you want to see?</h1>
      <p>Say it in your words. The workspace builds the view at once from its widgets, on live data; pick an agent to refine it further. Change it later the same way: “make the map bigger”, “remove the feed”, “dark mode”.</p>
    </header>
    <AskBar onResult={onCreated} />
    <ul className="examples" aria-label="Examples">
      {EXAMPLES.map((text) => <li key={text}><button type="button" onClick={() => void api.composeView({ prompt: text }).then((result) => onCreated(result.view), (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))}>“{text}”</button></li>)}
    </ul>
    {error && <FieldError>{error}</FieldError>}

    <section aria-labelledby="templates-title" className="templates">
      <h2 id="templates-title">Or start from a way of working</h2>
      <ul className="template-grid">
        {templates.map((template) => (
          <li key={template.id} className="template-card">
            <div className="template-preview" aria-hidden="true">
              {template.widgets.map((widget, index) => <span key={index} className={`span-${widget.span ?? 1} type-${widget.type}`}>{widget.title}</span>)}
            </div>
            <h3>{template.name}</h3>
            <p className="template-for">For {template.forWhom}</p>
            <p>{template.description}</p>
            <div className="template-actions">
              {projects.length > 0 && <>
                <label className="visually-hidden" htmlFor={`tpl-${template.id}`}>Project for {template.name}</label>
                <select id={`tpl-${template.id}`} value={projectFor[template.id] ?? ''} onChange={(event) => setProjectFor((current) => ({ ...current, [template.id]: event.target.value }))}>
                  <option value="">Every project</option>
                  {projects.map((summary) => <option key={summary.project.id} value={summary.project.id}>{summary.project.name}</option>)}
                </select>
              </>}
              <Button variant="secondary" size="small" onClick={() => void use(template)} aria-label={`Use template ${template.name}`}>Use</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  </div>;
}

const THEMES: { value: Preferences['theme']; label: string }[] = [{ value: 'system', label: 'Follow the system' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }];
const ACCENTS: Preferences['accent'][] = ['forest', 'ocean', 'plum', 'amber', 'graphite'];

/** Appearance and home, by hand; the same settings an agent or a sentence can change. */
export function AppearanceForm({ preferences, views, onSaved }: { preferences: Preferences; views: ViewSpec[]; onSaved: (preferences: Preferences) => void }) {
  const api = useApi();
  const [error, setError] = useState('');
  const set = async (patch: Partial<Preferences>) => {
    try { onSaved(await api.setPreferences(patch)); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  return <div className="appearance stack-form">
    <label>Theme<select value={preferences.theme} onChange={(event) => void set({ theme: event.target.value as Preferences['theme'] })}>{THEMES.map((theme) => <option key={theme.value} value={theme.value}>{theme.label}</option>)}</select></label>
    <label>Density<select value={preferences.density} onChange={(event) => void set({ density: event.target.value as Preferences['density'] })}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
    <fieldset className="accent-picker">
      <legend>Accent</legend>
      {ACCENTS.map((accent) => <label key={accent} className={`swatch swatch-${accent}`}><input type="radio" name="accent" value={accent} checked={preferences.accent === accent} onChange={() => void set({ accent })} /><span>{accent[0]!.toUpperCase() + accent.slice(1)}</span></label>)}
    </fieldset>
    <label>Opens on<select value={preferences.home} onChange={(event) => void set({ home: event.target.value })}>
      <option value="mission">Mission control</option>
      <option value="review">Review queue</option>
      {views.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
    </select></label>
    <p className="appearance-hint">You can also say it: type “dark mode, compact, ocean accent” into any view’s bar, or ask a designer agent.</p>
    {error && <FieldError>{error}</FieldError>}
  </div>;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

const KIND_LABEL: Record<string, string> = { scratch: 'Scratch checkouts', checkpoints: 'Checkpoints', 'run-file': 'Run files' };

/**
 * Housekeeping: what the host would remove now, and what it removed last.
 * It only ever touches what it made: scratch checkouts, old checkpoints, and
 * orphaned run files. Registered worktrees are never removed.
 */
export function HousekeepingPanel() {
  const api = useApi();
  const [status, setStatus] = useState<HousekeepingStatus | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => api.housekeeping().then(setStatus, (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  useEffect(() => { void load(); }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async () => {
    setBusy(true);
    try { await api.runHousekeeping(); await load(); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setBusy(false); }
  };
  const pending = status?.pending.actions ?? [];
  const groups = Object.entries(pending.reduce<Record<string, number>>((counts, action) => ({ ...counts, [action.kind]: (counts[action.kind] ?? 0) + 1 }), {}));
  return <section aria-labelledby="housekeeping-title" className="settings-section housekeeping">
    <h3 id="housekeeping-title">Housekeeping</h3>
    <p className="appearance-hint">The host removes only what it made: scratch checkouts for adversaries and mutation tests, checkpoints past the newest {status?.policy.maxCheckpointsPerUnit ?? 300} per change, and run files left by a crash. Your worktrees are never touched. It runs every {status?.policy.intervalHours ?? 6} hours.</p>
    {!status ? <p className="appearance-hint">Loading…</p> : <>
      {pending.length === 0
        ? <p className="housekeeping-clean">Nothing to clean up.</p>
        : <div className="housekeeping-pending">
          <p><strong>{formatBytes(status.pending.bytesFreed)}</strong> can be freed: {groups.map(([kind, count]) => `${count} ${(KIND_LABEL[kind] ?? kind).toLowerCase()}`).join(', ')}.</p>
          <details>
            <summary>What would be removed</summary>
            <ul>{pending.map((action, index) => <li key={index}>{action.description}{action.bytes ? ` (${formatBytes(action.bytes)})` : ''}</li>)}</ul>
          </details>
        </div>}
      {status.last && <p className="appearance-hint" aria-label="Last clean-up">Last cleaned {new Date(status.last.at).toLocaleString()}: {status.last.actions.length} item{status.last.actions.length === 1 ? '' : 's'}, {formatBytes(status.last.bytesFreed)} freed{status.last.errors.length ? `, ${status.last.errors.length} failed` : ''}.</p>}
      <div><Button variant="secondary" size="small" onClick={() => void run()} disabled={busy || pending.length === 0}>{busy ? 'Cleaning up…' : 'Clean up now'}</Button></div>
    </>}
    {error && <FieldError>{error}</FieldError>}
  </section>;
}
