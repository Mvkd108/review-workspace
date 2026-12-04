import { useEffect, useState } from 'react';
import type { Preferences, ProjectSummary, ViewSpec, ViewTemplate } from '@review-workspace/schema';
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
