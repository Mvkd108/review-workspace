import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type {
  ComposeEditResult,
  Preferences,
  ViewTemplate,
  ComposeInput,
  ComposeResult,
  Disposition,
  Project,
  ProviderKind,
  StatMetric,
  TaskStatus,
  Thread,
  User,
  ViewInput,
  ViewSpec,
  Widget,
  WidgetCatalogEntry,
  WidgetFilter,
  WidgetType,
} from '@review-workspace/schema';
import type { WorkspaceStore } from './store.js';
import { ThreadConflictError, ThreadNotFoundError, type ThreadService } from './thread-service.js';

export const WIDGET_CATALOG: readonly WidgetCatalogEntry[] = [
  { type: 'stats', title: 'At a glance', description: 'Headline numbers: what needs you, what is cleared, agents running, open tasks, adversary breaks, contracts violated, rules learned, agent turns.', filters: ['projectId', 'metrics'], defaultSpan: 3 },
  { type: 'attention', title: 'Needs you', description: 'Changes sorted into needs-you, audit sample, and cleared, with the reasons.', filters: ['projectId', 'dispositions', 'limit'], defaultSpan: 2 },
  { type: 'changes', title: 'Changes', description: 'Active changes with their Lens verdict and contract status.', filters: ['projectId', 'flaggedOnly', 'limit'], defaultSpan: 2 },
  { type: 'tasks', title: 'Tasks', description: 'Tasks by status with their agent and contract.', filters: ['projectId', 'statuses', 'limit'], defaultSpan: 2 },
  { type: 'agents', title: 'Agents', description: 'Agents and what they are working on.', filters: ['projectId', 'provider', 'limit'], defaultSpan: 1 },
  { type: 'activity', title: 'Activity', description: 'The shared board feed: decisions, blockers, handoffs, agent updates.', filters: ['projectId', 'limit'], defaultSpan: 1 },
  { type: 'map', title: 'Map', description: 'The code as territory with live agents, claims, and changes.', filters: ['projectId'], defaultSpan: 3 },
  { type: 'radar', title: 'Collision radar', description: 'Branches that conflict or overlap, and planned work that would collide.', filters: ['projectId'], defaultSpan: 1 },
  { type: 'track-records', title: 'Track records', description: 'How each provider performs by kind of work.', filters: ['provider'], defaultSpan: 2 },
  { type: 'house-rules', title: 'House rules', description: 'Rules learned from review.', filters: ['projectId'], defaultSpan: 1 },
  { type: 'orchestrator', title: 'Orchestrator', description: 'Talk to a project’s orchestrator.', filters: ['projectId'], defaultSpan: 1 },
  { type: 'note', title: 'Note', description: 'Your own text.', filters: ['text'], defaultSpan: 1 },
];

const TYPES = new Set(WIDGET_CATALOG.map((entry) => entry.type));
const DISPOSITIONS: readonly Disposition[] = ['needs-you', 'audit', 'cleared'];
const STATUSES: readonly TaskStatus[] = ['todo', 'in-progress', 'blocked', 'review', 'done', 'cancelled'];
const METRICS: readonly StatMetric[] = ['needs-you', 'cleared', 'running-agents', 'open-tasks', 'adversary-breaks', 'contracts-violated', 'rules-learned', 'turns'];
const PROVIDERS: readonly ProviderKind[] = ['claude-code', 'codex'];
const MAX_WIDGETS = 24;

function catalogEntry(type: WidgetType): WidgetCatalogEntry {
  return WIDGET_CATALOG.find((entry) => entry.type === type)!;
}

/** Keep only what the catalog allows; anything else is dropped, never executed. */
export function validateWidgets(input: unknown, projects: readonly Project[]): Widget[] {
  if (!Array.isArray(input)) throw new Error('A view needs a list of widgets.');
  if (input.length === 0) throw new Error('A view needs at least one widget.');
  if (input.length > MAX_WIDGETS) throw new Error(`A view holds at most ${MAX_WIDGETS} widgets.`);
  const projectIds = new Set(projects.map((project) => project.id));
  return input.map((raw, index) => {
    const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const type = item.type as WidgetType;
    if (!TYPES.has(type)) throw new Error(`Widget ${index + 1}: unknown type ${JSON.stringify(item.type)}. Use one of: ${[...TYPES].join(', ')}.`);
    const entry = catalogEntry(type);
    const source = item.filter && typeof item.filter === 'object' ? item.filter as Record<string, unknown> : {};
    const allowed = new Set(entry.filters);
    const filter: WidgetFilter = {};
    if (allowed.has('projectId') && typeof source.projectId === 'string' && projectIds.has(source.projectId)) filter.projectId = source.projectId;
    if (allowed.has('dispositions') && Array.isArray(source.dispositions)) {
      const values = source.dispositions.filter((value): value is Disposition => DISPOSITIONS.includes(value as Disposition));
      if (values.length) filter.dispositions = [...new Set(values)];
    }
    if (allowed.has('statuses') && Array.isArray(source.statuses)) {
      const values = source.statuses.filter((value): value is TaskStatus => STATUSES.includes(value as TaskStatus));
      if (values.length) filter.statuses = [...new Set(values)];
    }
    if (allowed.has('metrics') && Array.isArray(source.metrics)) {
      const values = source.metrics.filter((value): value is StatMetric => METRICS.includes(value as StatMetric));
      if (values.length) filter.metrics = [...new Set(values)];
    }
    if (allowed.has('provider') && PROVIDERS.includes(source.provider as ProviderKind)) filter.provider = source.provider as ProviderKind;
    if (allowed.has('flaggedOnly') && source.flaggedOnly === true) filter.flaggedOnly = true;
    if (allowed.has('limit') && typeof source.limit === 'number' && source.limit > 0) filter.limit = Math.min(Math.floor(source.limit), 100);
    if (allowed.has('text') && typeof source.text === 'string') filter.text = source.text.slice(0, 4_000);
    const span = item.span === 1 || item.span === 2 || item.span === 3 ? item.span : entry.defaultSpan;
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 80) : entry.title;
    return { id: typeof item.id === 'string' && /^[\w-]{1,64}$/.test(item.id) ? item.id : randomUUID(), type, title, span, filter };
  });
}

interface Intent {
  type: WidgetType;
  title: string;
  filter: WidgetFilter;
  span?: 1 | 2 | 3;
  because: string;
}

const has = (text: string, ...words: string[]) => words.some((word) => new RegExp(`\\b${word}`, 'i').test(text));

/**
 * Compose a view from plain words, instantly and without a model: recognise
 * what the person wants to see, which project and provider they mean, and
 * which states matter, then lay it out. An agent can refine the draft.
 */
export function composeFromPrompt(prompt: string, projects: readonly Project[]): { name: string; widgets: Omit<Widget, 'id'>[]; understood: string[] } {
  const text = prompt.toLowerCase();
  const project = [...projects].sort((a, b) => b.name.length - a.name.length).find((item) => text.includes(item.name.toLowerCase()));
  const provider: ProviderKind | undefined = has(text, 'codex') && !has(text, 'claude') ? 'codex' : has(text, 'claude') && !has(text, 'codex') ? 'claude-code' : undefined;
  const scope: WidgetFilter = project ? { projectId: project.id } : {};
  const where = project ? ` in ${project.name}` : '';
  const intents: Intent[] = [];

  if (has(text, 'number', 'stat', 'summary', 'overview', 'glance', 'kpi', 'count', 'dashboard', 'how many')) {
    intents.push({ type: 'stats', title: `At a glance${where}`, filter: { ...scope }, because: 'headline numbers' });
  }
  const dispositions: Disposition[] = [];
  if (has(text, 'need', 'attention', 'approve', 'decide', 'decision', 'urgent', 'blocking me', 'my turn')) dispositions.push('needs-you');
  if (has(text, 'audit', 'sample', 'spot.?check')) dispositions.push('audit');
  if (has(text, 'cleared', 'safe', 'ready to merge', 'mergeable')) dispositions.push('cleared');
  if (dispositions.length || has(text, 'queue', 'inbox', 'triage')) {
    intents.push({ type: 'attention', title: dispositions.length === 1 && dispositions[0] === 'needs-you' ? `Needs you${where}` : `Attention${where}`, filter: { ...scope, ...(dispositions.length ? { dispositions } : {}) }, because: dispositions.length ? `changes that are ${dispositions.join(' or ')}` : 'the attention queue' });
  }
  if (has(text, 'change', 'diff', 'lens', 'verdict', 'gam', 'cheat', 'flag', 'suspicious', 'proof', 'contract')) {
    const flaggedOnly = has(text, 'gam', 'cheat', 'flag', 'suspicious', 'problem', 'risky', 'violat', 'broken');
    intents.push({ type: 'changes', title: flaggedOnly ? `Changes with problems${where}` : `Changes${where}`, filter: { ...scope, ...(flaggedOnly ? { flaggedOnly } : {}) }, because: flaggedOnly ? 'changes with integrity flags or broken contracts' : 'active changes and their verdicts' });
  }
  const statuses: TaskStatus[] = [];
  if (has(text, 'todo', 'to do', 'backlog', 'planned')) statuses.push('todo');
  if (has(text, 'in progress', 'in-progress', 'working on', 'ongoing')) statuses.push('in-progress');
  if (has(text, 'blocked', 'stuck')) statuses.push('blocked');
  if (has(text, 'review', 'ready for review')) statuses.push('review');
  if (has(text, 'done', 'finished', 'shipped', 'complete')) statuses.push('done');
  if (statuses.length || has(text, 'task', 'board', 'kanban', 'work items')) {
    intents.push({ type: 'tasks', title: statuses.length === 1 ? `${statuses[0]![0]!.toUpperCase()}${statuses[0]!.slice(1).replace('-', ' ')} tasks${where}` : `Tasks${where}`, filter: { ...scope, ...(statuses.length ? { statuses } : {}) }, because: statuses.length ? `tasks that are ${statuses.join(' or ')}` : 'the task board' });
  }
  if (has(text, 'agent', 'running', 'who is', "who's", 'swarm', 'worker') || provider) {
    intents.push({ type: 'agents', title: `${provider === 'codex' ? 'Codex agents' : provider === 'claude-code' ? 'Claude Code agents' : 'Agents'}${where}`, filter: { ...scope, ...(provider ? { provider } : {}) }, because: provider ? `${provider} agents` : 'running agents' });
  }
  if (has(text, 'map', 'territory', 'codebase', 'where in the code', 'files')) {
    intents.push({ type: 'map', title: `Map${where}`, filter: { ...scope }, because: 'the living map' });
  }
  if (has(text, 'conflict', 'collision', 'collide', 'overlap', 'radar', 'clash')) {
    intents.push({ type: 'radar', title: `Collisions${where}`, filter: { ...scope }, because: 'conflicts between branches' });
  }
  if (has(text, 'activity', 'feed', 'update', 'log', 'timeline', 'what happened', 'decisions', 'blocker')) {
    intents.push({ type: 'activity', title: `Activity${where}`, filter: { ...scope }, because: 'the board feed' });
  }
  if (has(text, 'track record', 'reliab', 'trust', 'performance', 'leaderboard', 'which provider', 'compare')) {
    intents.push({ type: 'track-records', title: 'Track records', filter: { ...(provider ? { provider } : {}) }, because: 'provider track records' });
  }
  if (has(text, 'rule', 'polic', 'standard', 'taste', 'convention')) {
    intents.push({ type: 'house-rules', title: 'House rules', filter: { ...scope }, because: 'house rules' });
  }
  if (has(text, 'orchestrat', 'chat', 'talk to', 'goal', 'plan the')) {
    intents.push({ type: 'orchestrator', title: `Orchestrator${where}`, filter: { ...scope }, because: 'the orchestrator chat' });
  }

  if (intents.length === 0) {
    intents.push(
      { type: 'stats', title: `At a glance${where}`, filter: { ...scope }, because: 'a general overview (nothing specific recognised)' },
      { type: 'attention', title: `Needs you${where}`, filter: { ...scope, dispositions: ['needs-you'] }, because: 'what needs you' },
      { type: 'agents', title: `Agents${where}`, filter: { ...scope }, because: 'running agents' },
      { type: 'activity', title: `Activity${where}`, filter: { ...scope }, because: 'the board feed' },
    );
  }
  // Order for reading: numbers first, the big panels next, side panels last.
  const order: WidgetType[] = ['stats', 'attention', 'changes', 'tasks', 'map', 'agents', 'radar', 'activity', 'track-records', 'house-rules', 'orchestrator', 'note'];
  intents.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const widgets = intents.map((intent) => ({ type: intent.type, title: intent.title, span: intent.span ?? catalogEntry(intent.type).defaultSpan, filter: intent.filter }));
  const words = prompt.trim().replace(/^(show|give|make|build|i want|i need|let me see|display)( me)?( a| an| the)?\s+/i, '').split(/,|;|\s+(?:and|plus|then|also)\s+/i)[0]!.trim().split(/\s+/).slice(0, 6).join(' ');
  const name = words ? `${words[0]!.toUpperCase()}${words.slice(1)}`.replace(/[.,;:!?]+$/, '').slice(0, 48) : 'My view';
  return { name, widgets, understood: intents.map((intent) => `${catalogEntry(intent.type).title}: ${intent.because}`) };
}

export interface ViewDependencies {
  store: WorkspaceStore;
  threads: ThreadService;
  scratchDirectory: string;
  onChanged: (viewId: string) => void;
}

/**
 * Views a person composes by asking: stored per owner, optionally shared with
 * the team. Composition is instant and local; an agent may refine a draft by
 * calling `save_view`, which goes through the same validation as a person.
 */
export class ViewService {
  /** Designer thread → the one view it may write. */
  private readonly designers = new Map<string, string>();

  constructor(private readonly deps: ViewDependencies) {}

  private get store() { return this.deps.store; }

  list(user: User): ViewSpec[] {
    return this.store.listViews().filter((view) => view.ownerId === user.id || view.shared);
  }

  get(id: string, user: User): ViewSpec {
    const view = this.store.getView(id);
    if (!view || (view.ownerId !== user.id && !view.shared)) throw new ThreadNotFoundError('View not found.');
    return view;
  }

  private owned(id: string, user: User): ViewSpec {
    const view = this.get(id, user);
    if (view.ownerId !== user.id) throw new ThreadConflictError('Only the person who made this view can change it. Duplicate it to make your own.');
    return view;
  }

  create(input: ViewInput, user: User): ViewSpec {
    const name = input?.name?.trim();
    if (!name) throw new Error('A view needs a name.');
    const now = new Date().toISOString();
    const view: ViewSpec = {
      id: randomUUID(), name: name.slice(0, 60), ownerId: user.id, ownerName: user.name, shared: input.shared === true,
      ...(input.prompt?.trim() ? { prompt: input.prompt.trim().slice(0, 2_000) } : {}),
      widgets: validateWidgets(input.widgets, this.store.listProjects()), createdAt: now, updatedAt: now,
    };
    this.store.saveView(view);
    this.deps.onChanged(view.id);
    return view;
  }

  update(id: string, input: Partial<ViewInput>, user: User): ViewSpec {
    const view = this.owned(id, user);
    const next: ViewSpec = {
      ...view,
      ...(input.name?.trim() ? { name: input.name.trim().slice(0, 60) } : {}),
      ...(input.shared !== undefined ? { shared: input.shared === true } : {}),
      ...(input.widgets ? { widgets: validateWidgets(input.widgets, this.store.listProjects()) } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.store.saveView(next);
    this.deps.onChanged(id);
    return next;
  }

  remove(id: string, user: User): boolean {
    this.owned(id, user);
    const removed = this.store.deleteView(id);
    if (removed) this.deps.onChanged(id);
    return removed;
  }

  duplicate(id: string, user: User): ViewSpec {
    const view = this.get(id, user);
    return this.create({ name: `${view.name} (copy)`, widgets: view.widgets, ...(view.prompt ? { prompt: view.prompt } : {}) }, user);
  }

  /**
   * Compose from words. On an existing view, edit requests ("make the map
   * bigger, remove the feed") change it in place; anything else lays out a new
   * draft. Appearance requests ("dark mode, compact") change preferences.
   * An agent may refine the result afterwards.
   */
  async compose(input: ComposeInput, user: User): Promise<ComposeEditResult> {
    const prompt = input?.prompt?.trim();
    if (!prompt) throw new Error('Say what you want to see.');
    const projects = this.store.listProjects();
    const appearance = preferencesFromPrompt(prompt, input.viewId);
    if (Object.keys(appearance.patch).length) this.setPreferences(user, appearance.patch);
    const existing = input.viewId ? this.owned(input.viewId, user) : undefined;
    const edit = existing ? editFromPrompt(prompt, existing, projects) : undefined;
    let view: ViewSpec;
    let understood: string[];
    if (existing && edit) {
      view = this.update(existing.id, { widgets: edit.widgets }, user);
      understood = edit.understood;
    } else if (existing && Object.keys(appearance.patch).length && !/(show|see|view|want|need)/i.test(prompt)) {
      view = existing;
      understood = [];
    } else {
      const draft = composeFromPrompt(prompt, projects);
      view = existing ? this.update(existing.id, { widgets: draft.widgets }, user) : this.create({ name: draft.name, widgets: draft.widgets, prompt }, user);
      understood = draft.understood;
    }
    if (!existing || !edit) this.store.saveView({ ...this.store.getView(view.id)!, prompt });
    understood = [...understood, ...appearance.understood];
    const result: ComposeEditResult = { view: this.store.getView(view.id)!, understood, edited: Boolean(edit) };
    if (!input.refineWith) return result;
    const thread = await this.refine(result.view, prompt, input.refineWith, user, projects);
    return { ...result, threadId: thread.id };
  }

  templates(): readonly ViewTemplate[] {
    return VIEW_TEMPLATES;
  }

  fromTemplate(templateId: string, user: User, projectId?: string): ViewSpec {
    const template = VIEW_TEMPLATES.find((item) => item.id === templateId);
    if (!template) throw new ThreadNotFoundError('Template not found.');
    const project = projectId ? this.store.getProject(projectId) : undefined;
    if (projectId && !project) throw new ThreadNotFoundError('Project not found.');
    const widgets = template.widgets.map((widget) => ({
      ...widget,
      filter: project && catalogEntry(widget.type).filters.includes('projectId') ? { ...widget.filter, projectId: project.id } : widget.filter,
    }));
    return this.create({ name: project ? `${template.name} — ${project.name}` : template.name, widgets }, user);
  }

  preferences(user: User): Preferences {
    return this.store.getPreferences(user.id) ?? DEFAULT_PREFERENCES;
  }

  setPreferences(user: User, patch: Partial<Preferences>): Preferences {
    const viewIds = new Set(this.list(user).map((view) => view.id));
    const next = validatePreferences(patch ?? {}, this.preferences(user), viewIds);
    this.store.savePreferences(user.id, next);
    this.deps.onChanged('preferences');
    return next;
  }

  /** Called through MCP by a designer agent, for the person who asked. */
  configureFromAgent(thread: Thread, patch: Partial<Preferences>): Preferences {
    if (thread.role !== 'designer' || thread.createdBy?.kind !== 'human') throw new Error('Only a designer agent working for a person configures the workspace.');
    const user: User = { id: thread.createdBy.userId, name: thread.createdBy.name, role: 'member', createdAt: '' };
    return this.setPreferences(user, patch);
  }

  private async refine(view: ViewSpec, prompt: string, provider: ProviderKind, user: User, projects: readonly Project[]): Promise<Thread> {
    const cwd = path.join(this.deps.scratchDirectory, 'designer');
    mkdirSync(cwd, { recursive: true });
    const detail = await this.deps.threads.startThread({
      provider,
      prompt,
      runtimeMode: 'plan',
      role: 'designer',
      title: `Designing “${view.name}”`,
      cwd,
      createdBy: { kind: 'human', userId: user.id, name: user.name },
      preamble: this.designerPreamble(view, projects),
    });
    this.designers.set(detail.thread.id, view.id);
    return detail.thread;
  }

  private designerPreamble(view: ViewSpec, projects: readonly Project[]): string {
    return `You design one screen of a review workspace for the person below. Arrange widgets from this catalog only; you cannot write code or HTML.
Catalog:
${WIDGET_CATALOG.map((entry) => `- ${entry.type} (default span ${entry.defaultSpan}): ${entry.description} Filters: ${entry.filters.join(', ') || 'none'}.`).join('\n')}
Filter values: dispositions needs-you|audit|cleared; statuses todo|in-progress|blocked|review|done|cancelled; metrics needs-you|cleared|running-agents|open-tasks|adversary-breaks|contracts-violated|rules-learned|turns; provider claude-code|codex; span 1|2|3 of a three-column grid.
Projects: ${projects.map((project) => `${project.name} (projectId ${project.id})`).join('; ') || 'none yet'}
The current draft (view id ${view.id}): ${JSON.stringify({ name: view.name, widgets: view.widgets.map(({ id, ...widget }) => { void id; return widget; }) })}
Templates you can borrow from: ${VIEW_TEMPLATES.map((template) => `${template.name} (${template.description})`).join('; ')}.
Improve it to fit what the person asks below: right widgets, useful titles, sensible filters and spans, most important first. Then call the workspace tool save_view with viewId, name, and widgets. If they ask about appearance, call configure_workspace with theme (light|dark|system), density (comfortable|compact), accent (forest|ocean|plum|amber|graphite), or home ("mission", "review", or this view's id). Reply with one sentence describing what you changed.`;
  }

  /** Called through MCP by a designer agent: same validation as a person, and only for its own view. */
  saveFromAgent(thread: Thread, input: { viewId?: string; name?: string; widgets?: unknown }): ViewSpec {
    if (thread.role !== 'designer') throw new Error('Only a designer agent saves views.');
    const target = this.designers.get(thread.id);
    if (!target || target !== input.viewId) throw new ThreadConflictError('You may only save the view you were asked to design.');
    const view = this.store.getView(target);
    if (!view) throw new ThreadNotFoundError('That view no longer exists.');
    const next: ViewSpec = {
      ...view,
      ...(typeof input.name === 'string' && input.name.trim() ? { name: input.name.trim().slice(0, 60) } : {}),
      widgets: validateWidgets(input.widgets, this.store.listProjects()),
      updatedAt: new Date().toISOString(),
    };
    this.store.saveView(next);
    this.deps.onChanged(view.id);
    return next;
  }
}

// --- templates --------------------------------------------------------------

const w = (type: WidgetType, title: string, filter: WidgetFilter = {}, span?: 1 | 2 | 3): Omit<Widget, 'id'> => ({ type, title, span: span ?? catalogEntry(type).defaultSpan, filter });

export const VIEW_TEMPLATES: readonly ViewTemplate[] = [
  { id: 'morning-triage', name: 'Morning triage', forWhom: 'starting the day across every product', description: 'What needs you, what to audit, who is working, and what happened overnight.', widgets: [
    w('stats', 'Since you looked', { metrics: ['needs-you', 'cleared', 'turns', 'adversary-breaks'] }),
    w('attention', 'Needs you', { dispositions: ['needs-you'] }, 2), w('agents', 'Agents at work'),
    w('attention', 'Audit sample', { dispositions: ['audit'] }, 2), w('activity', 'Overnight'),
  ] },
  { id: 'swarm-control', name: 'Swarm control', forWhom: 'running many agents at once', description: 'Every agent, the orchestrator, work in flight, and collisions before they happen.', widgets: [
    w('stats', 'Swarm', { metrics: ['running-agents', 'open-tasks', 'turns'] }),
    w('agents', 'All agents', {}, 2), w('orchestrator', 'Orchestrator'),
    w('tasks', 'In flight', { statuses: ['in-progress', 'blocked'] }, 2), w('radar', 'Collisions'),
  ] },
  { id: 'release-captain', name: 'Release captain', forWhom: 'deciding what merges today', description: 'Cleared changes ready to merge, the ones blocking release, and conflicts between branches.', widgets: [
    w('attention', 'Ready to merge', { dispositions: ['cleared'] }, 2), w('radar', 'Conflicts'),
    w('attention', 'Blocking release', { dispositions: ['needs-you'] }, 2), w('stats', 'Release health', { metrics: ['cleared', 'needs-you', 'contracts-violated'] }, 1),
    w('changes', 'Changes with problems', { flaggedOnly: true }, 3),
  ] },
  { id: 'integrity-watch', name: 'Test integrity watch', forWhom: 'catching agents that game their checks', description: 'Changes with gamed checks or broken contracts, adversary breaks, and who keeps doing it.', widgets: [
    w('stats', 'Integrity', { metrics: ['contracts-violated', 'adversary-breaks', 'rules-learned'] }),
    w('changes', 'Gamed checks and broken contracts', { flaggedOnly: true }, 2), w('house-rules', 'House rules'),
    w('track-records', 'Who games checks', {}, 3),
  ] },
  { id: 'provider-showdown', name: 'Provider showdown', forWhom: 'choosing between Claude Code and Codex', description: 'Track records side by side and what each provider is doing now.', widgets: [
    w('track-records', 'Track records', {}, 3),
    w('agents', 'Claude Code agents', { provider: 'claude-code' }, 1), w('agents', 'Codex agents', { provider: 'codex' }, 1), w('activity', 'Recent'),
  ] },
  { id: 'conflict-prevention', name: 'Conflict prevention', forWhom: 'keeping parallel agents out of each other’s way', description: 'The map, the radar, and planned work that has not started.', widgets: [
    w('map', 'Map', {}, 3), w('radar', 'Collisions', {}, 1), w('tasks', 'Planned', { statuses: ['todo'] }, 2),
  ] },
  { id: 'product-owner', name: 'Product owner', forWhom: 'following progress, not code', description: 'Tasks by status, decisions and blockers, and the numbers.', widgets: [
    w('stats', 'Progress', { metrics: ['open-tasks', 'needs-you', 'cleared'] }),
    w('tasks', 'All tasks', {}, 2), w('activity', 'Decisions and blockers'),
  ] },
  { id: 'team-lead', name: 'Team lead', forWhom: 'a team sharing agents', description: 'Who is working on what, what needs a person, and the rules the team has taught.', widgets: [
    w('stats', 'Team', { metrics: ['running-agents', 'needs-you', 'rules-learned'] }),
    w('attention', 'Needs a person', { dispositions: ['needs-you'] }, 2), w('agents', 'Agents'),
    w('activity', 'Team feed', {}, 2), w('house-rules', 'House rules'),
  ] },
  { id: 'deep-focus', name: 'Deep focus', forWhom: 'one product, all day', description: 'The orchestrator, work in progress, and the map for a single project.', widgets: [
    w('orchestrator', 'Orchestrator'), w('tasks', 'In progress', { statuses: ['in-progress', 'review'] }, 2),
    w('map', 'Map', {}, 3),
  ] },
  { id: 'audit-hour', name: 'Audit hour', forWhom: 'building trust in cleared work', description: 'The audit sample, the confidence it earns, and the rules it teaches.', widgets: [
    w('attention', 'Audit sample', { dispositions: ['audit'] }, 2), w('stats', 'Trust', { metrics: ['cleared', 'needs-you'] }, 1),
    w('house-rules', 'House rules', {}, 3),
  ] },
  { id: 'handover', name: 'Night-shift handover', forWhom: 'picking up after agents ran unattended', description: 'Everything that happened, what broke, and what is waiting.', widgets: [
    w('stats', 'While you were away', { metrics: ['turns', 'adversary-breaks', 'rules-learned', 'needs-you'] }),
    w('activity', 'Everything that happened', {}, 2), w('attention', 'Waiting for you', { dispositions: ['needs-you'] }, 1),
  ] },
  { id: 'blank', name: 'Blank canvas', forWhom: 'building your own', description: 'Start empty and add widgets, or describe what you want.', widgets: [
    w('note', 'Start here', { text: 'Describe what you want to see in the bar above, or add widgets from the catalog.' }, 3),
  ] },
];

// --- edits ------------------------------------------------------------------

const SYNONYMS: readonly [WidgetType, RegExp][] = [
  ['stats', /\b(stats?|numbers?|glance|summary|kpis?|counts?)\b/i],
  ['attention', /\b(attention|needs? you|queue|inbox|audit|triage)\b/i],
  ['changes', /\b(changes?|diffs?|verdicts?|lens)\b/i],
  ['tasks', /\b(tasks?|board|kanban)\b/i],
  ['agents', /\b(agents?|workers?|swarm)\b/i],
  ['activity', /\b(activity|feed|updates?|log)\b/i],
  ['map', /\bmap\b/i],
  ['radar', /\b(radar|collisions?|conflicts?)\b/i],
  ['track-records', /\b(track records?|providers?|leaderboard)\b/i],
  ['house-rules', /\b(rules?|polic(y|ies))\b/i],
  ['orchestrator', /\b(orchestrator|chat)\b/i],
  ['note', /\bnotes?\b/i],
];

function mentioned(clause: string): WidgetType | undefined {
  return SYNONYMS.find(([, pattern]) => pattern.test(clause))?.[0];
}

/**
 * Plain-language edits to an existing view: "make the map bigger, remove the
 * feed, add codex agents, move needs-you to the top". Returns undefined when
 * the request reads as a new layout rather than an edit.
 */
export function editFromPrompt(prompt: string, view: ViewSpec, projects: readonly Project[]): { widgets: Omit<Widget, 'id'>[] | Widget[]; understood: string[] } | undefined {
  const clauses = prompt.split(/,|;|\band then\b|\bthen\b|\balso\b|\band\b(?=\s+(?:remove|hide|drop|delete|add|show|include|make|move|put|widen|shrink|expand))/i).map((clause) => clause.trim()).filter(Boolean);
  const verbs = /^(remove|hide|drop|delete|get rid of|lose|add|show|include|put|make|move|widen|expand|shrink|narrow|bigger|smaller)\b/i;
  if (!clauses.some((clause) => verbs.test(clause))) return undefined;
  let widgets: Widget[] = view.widgets.map((widget) => ({ ...widget }));
  const understood: string[] = [];
  for (const clause of clauses) {
    const type = mentioned(clause);
    const find = () => widgets.findIndex((widget) => widget.type === type);
    if (/^(remove|hide|drop|delete|get rid of|lose)\b/i.test(clause)) {
      if (!type) continue;
      const before = widgets.length;
      widgets = widgets.filter((widget) => widget.type !== type);
      if (widgets.length < before) understood.push(`Removed ${catalogEntry(type).title.toLowerCase()}`);
    } else if (/^(add|show|include|put)\b/i.test(clause) && !/\b(top|first|bottom|last)\b/i.test(clause)) {
      const added = composeFromPrompt(clause.replace(/^(add|show|include|put)\s+/i, ''), projects);
      const fresh = added.widgets.filter((widget) => !(added.understood[0] ?? '').includes('nothing specific'));
      if (fresh.length === 0 && type) fresh.push({ type, title: catalogEntry(type).title, span: catalogEntry(type).defaultSpan, filter: {} });
      for (const widget of fresh) widgets.push({ ...widget, id: randomUUID() });
      if (fresh.length) understood.push(`Added ${fresh.map((widget) => widget.title.toLowerCase()).join(', ')}`);
    } else if (/\b(bigger|wider|larger|full.?width|expand|widen)\b/i.test(clause)) {
      const index = find();
      if (index < 0) continue;
      const span = /full.?width/i.test(clause) ? 3 : Math.min(3, widgets[index]!.span + 1) as 1 | 2 | 3;
      widgets[index] = { ...widgets[index]!, span };
      understood.push(`Made ${catalogEntry(type!).title.toLowerCase()} ${span === 3 ? 'full width' : 'wider'}`);
    } else if (/\b(smaller|narrower|shrink|narrow)\b/i.test(clause)) {
      const index = find();
      if (index < 0) continue;
      widgets[index] = { ...widgets[index]!, span: Math.max(1, widgets[index]!.span - 1) as 1 | 2 | 3 };
      understood.push(`Made ${catalogEntry(type!).title.toLowerCase()} narrower`);
    } else if (/\b(top|first|bottom|last)\b/i.test(clause)) {
      const index = find();
      if (index < 0) continue;
      const [widget] = widgets.splice(index, 1);
      if (/\b(top|first)\b/i.test(clause)) widgets.unshift(widget!); else widgets.push(widget!);
      understood.push(`Moved ${catalogEntry(type!).title.toLowerCase()} to the ${/\b(top|first)\b/i.test(clause) ? 'top' : 'bottom'}`);
    }
  }
  if (understood.length === 0) return undefined;
  if (widgets.length === 0) throw new Error('That would leave the view empty. Remove the view instead, or add something.');
  return { widgets, understood };
}

// --- preferences --------------------------------------------------------------

export const DEFAULT_PREFERENCES: Preferences = { theme: 'system', density: 'comfortable', accent: 'forest', home: 'mission' };
const ACCENTS: readonly Preferences['accent'][] = ['forest', 'ocean', 'plum', 'amber', 'graphite'];

export function validatePreferences(input: Partial<Preferences>, current: Preferences, viewIds: ReadonlySet<string>): Preferences {
  const next = { ...current };
  if (input.theme !== undefined) {
    if (!['light', 'dark', 'system'].includes(input.theme)) throw new Error('Theme is light, dark, or system.');
    next.theme = input.theme;
  }
  if (input.density !== undefined) {
    if (!['comfortable', 'compact'].includes(input.density)) throw new Error('Density is comfortable or compact.');
    next.density = input.density;
  }
  if (input.accent !== undefined) {
    if (!ACCENTS.includes(input.accent)) throw new Error(`Accent is one of ${ACCENTS.join(', ')}.`);
    next.accent = input.accent;
  }
  if (input.home !== undefined) {
    if (input.home !== 'mission' && input.home !== 'review' && !viewIds.has(input.home)) throw new Error('Home is mission, review, or one of your views.');
    next.home = input.home;
  }
  return next;
}

/** Appearance requests in plain words: "dark mode", "compact", "ocean accent", "open on this view". */
export function preferencesFromPrompt(prompt: string, currentViewId?: string): { patch: Partial<Preferences>; understood: string[] } {
  const patch: Partial<Preferences> = {};
  const understood: string[] = [];
  if (/\b(dark( mode| theme)?|night mode)\b/i.test(prompt)) { patch.theme = 'dark'; understood.push('Dark theme'); }
  else if (/\blight( mode| theme)\b/i.test(prompt)) { patch.theme = 'light'; understood.push('Light theme'); }
  if (/\b(compact|dense|denser|tighter)\b/i.test(prompt)) { patch.density = 'compact'; understood.push('Compact density'); }
  else if (/\b(comfortable|roomier|spacious|less dense)\b/i.test(prompt)) { patch.density = 'comfortable'; understood.push('Comfortable density'); }
  const accent = ACCENTS.find((item) => new RegExp(`\\b${item}\\b`, 'i').test(prompt));
  if (accent) { patch.accent = accent; understood.push(`${accent[0]!.toUpperCase()}${accent.slice(1)} accent`); }
  if (/\b(make (this|it) my home|open (on|with) this|start (on|with) this|default view)\b/i.test(prompt) && currentViewId) { patch.home = currentViewId; understood.push('Opens on this view'); }
  else if (/\bopen (on|with) (the )?review queue\b/i.test(prompt)) { patch.home = 'review'; understood.push('Opens on the review queue'); }
  else if (/\bopen (on|with) mission control\b/i.test(prompt)) { patch.home = 'mission'; understood.push('Opens on mission control'); }
  return { patch, understood };
}
