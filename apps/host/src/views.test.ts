import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ComposeEditResult, Preferences, Project, ThreadDetail, ViewSpec, ViewTemplate } from '@review-workspace/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthService } from './auth.js';
import { ClaudeCodeAdapter, type ProviderRegistry } from './providers/index.js';
import type { TurnLaunch, TurnRequest } from './providers/types.js';
import { startServer } from './server.js';
import { WorkspaceStore } from './store.js';
import { cleanupTemporary, dataDirectory, jsonRequest, repository } from './test-helpers.js';
import { VIEW_TEMPLATES, WIDGET_CATALOG, composeFromPrompt, editFromPrompt, preferencesFromPrompt, validateWidgets } from './views.js';
import { WorkspaceService } from './workspace-service.js';

afterEach(cleanupTemporary);

const now = new Date().toISOString();
const projects: Project[] = [
  { id: 'p-billing', name: 'Billing', description: '', repositories: [], createdAt: now, updatedAt: now },
  { id: 'p-portal', name: 'Portal', description: '', repositories: [], createdAt: now, updatedAt: now },
];

describe('composing views from words', () => {
  it('recognises what to show, for which project, provider, and states', () => {
    const view = composeFromPrompt('Show me what needs me in Billing, which codex agents are running, and any conflicts', projects);
    expect(view.widgets.map((widget) => [widget.type, widget.title, widget.filter])).toEqual([
      ['attention', 'Needs you in Billing', { projectId: 'p-billing', dispositions: ['needs-you'] }],
      ['agents', 'Codex agents in Billing', { projectId: 'p-billing', provider: 'codex' }],
      ['radar', 'Collisions in Billing', { projectId: 'p-billing' }],
    ]);
    expect(view.name).toBe('What needs me in Billing');
    expect(view.understood[0]).toBe('Needs you: changes that are needs-you');
  });

  it('understands task states and problem filters, and falls back to a sensible overview', () => {
    const tasks = composeFromPrompt('blocked and review tasks plus changes where agents gamed checks', projects);
    expect(tasks.widgets.find((widget) => widget.type === 'tasks')!.filter).toEqual({ statuses: ['blocked', 'review'] });
    expect(tasks.widgets.find((widget) => widget.type === 'changes')!.filter).toEqual({ flaggedOnly: true });
    expect(composeFromPrompt('hello there', projects).widgets.map((widget) => widget.type)).toEqual(['stats', 'attention', 'agents', 'activity']);
  });

  it('edits a view in plain words: remove, add, widen, shrink, reorder', () => {
    const base: ViewSpec = {
      id: 'v', name: 'Mine', ownerId: 'u', ownerName: 'U', shared: false, createdAt: now, updatedAt: now,
      widgets: validateWidgets(composeFromPrompt('numbers, needs you, agents, activity, map', projects).widgets, projects),
    };
    const edit = editFromPrompt('make the agents full width, remove the activity feed, add track records, move the map to the top', base, projects)!;
    expect(edit.understood).toEqual(['Made agents full width', 'Removed activity', 'Added track records', 'Moved map to the top']);
    expect(edit.widgets.map((widget) => `${widget.type}:${widget.span}`)).toEqual(['map:3', 'stats:3', 'attention:2', 'agents:3', 'track-records:2']);
    expect(editFromPrompt('what is going on in Portal', base, projects)).toBeUndefined();
    expect(() => editFromPrompt('remove the map, remove the numbers, remove needs you, remove agents, remove activity', base, projects)).toThrow(/empty/);
  });

  it('reads appearance requests', () => {
    expect(preferencesFromPrompt('dark mode, compact, ocean accent, and make this my home', 'v1')).toEqual({
      patch: { theme: 'dark', density: 'compact', accent: 'ocean', home: 'v1' },
      understood: ['Dark theme', 'Compact density', 'Ocean accent', 'Opens on this view'],
    });
  });

  it('keeps only what the catalog allows: unknown widgets are refused, foreign filters dropped', () => {
    expect(() => validateWidgets([{ type: 'iframe', title: 'x' }], projects)).toThrow(/unknown type/);
    const [widget] = validateWidgets([{ type: 'note', span: 9, filter: { text: 'hi', projectId: 'p-billing', html: '<script>' } }], projects);
    expect(widget).toMatchObject({ type: 'note', span: 1, filter: { text: 'hi' } });
    expect(validateWidgets([{ type: 'agents', filter: { projectId: 'nope', provider: 'gpt' } }], projects)[0]!.filter).toEqual({});
  });

  it('ships templates for many ways of working, all valid against the catalog', () => {
    expect(VIEW_TEMPLATES.length).toBeGreaterThanOrEqual(12);
    for (const template of VIEW_TEMPLATES) expect(() => validateWidgets(template.widgets, projects)).not.toThrow();
    expect(new Set(VIEW_TEMPLATES.flatMap((template) => template.widgets.map((widget) => widget.type)))).toEqual(new Set(WIDGET_CATALOG.map((entry) => entry.type)));
  });
});

const fakeClaude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-fixtures/fake-claude.mjs');
class Fake extends ClaudeCodeAdapter {
  constructor() { super('claude'); }
  override launch(request: TurnRequest): TurnLaunch {
    const real = super.launch(request);
    return { ...real, program: process.execPath, args: [fakeClaude, ...real.args] };
  }
}

describe('views over HTTP', () => {
  it('composes, edits, templates, shares between people, remembers preferences, and lets an agent redesign only its own view', async () => {
    const root = await repository();
    const service = new WorkspaceService(new WorkspaceStore(await dataDirectory()), { providers: new Map([['claude-code', new Fake()]]) as unknown as ProviderRegistry });
    await service.start();
    const auth = new AuthService(service.store);
    const server = await startServer(service, '127.0.0.1', 0, { auth });
    const call = async <T>(method: string, url: string, body?: unknown) => {
      const response = await jsonRequest(server, method, url, body);
      if (response.status >= 400) throw new Error(`${response.status} ${response.text}`);
      return (response.text ? JSON.parse(response.text) : undefined) as T;
    };
    try {
      const project = await call<{ id: string }>('POST', '/api/v1/projects', { name: 'Billing', repositories: [root] });
      const composed = await call<ComposeEditResult>('POST', '/api/v1/views/compose', { prompt: 'what needs me in Billing and the agents' });
      expect(composed.view.widgets.map((widget) => widget.type)).toEqual(['attention', 'agents']);
      expect(composed.view.widgets[0]!.filter).toEqual({ projectId: project.id, dispositions: ['needs-you'] });
      expect(composed.edited).toBe(false);

      const edited = await call<ComposeEditResult>('POST', '/api/v1/views/compose', { prompt: 'add the map, make agents wider, dark mode', viewId: composed.view.id });
      expect(edited.edited).toBe(true);
      expect(edited.understood).toEqual(['Added map', 'Made agents wider', 'Dark theme']);
      expect(edited.view.widgets.map((widget) => widget.type)).toEqual(['attention', 'agents', 'map']);
      expect((await call<Preferences>('GET', '/api/v1/preferences')).theme).toBe('dark');

      const templates = await call<ViewTemplate[]>('GET', '/api/v1/views/templates');
      expect(templates.map((template) => template.id)).toContain('swarm-control');
      const focus = await call<ViewSpec>('POST', '/api/v1/views/from-template', { templateId: 'deep-focus', projectId: project.id });
      expect(focus.name).toBe('Deep focus — Billing');
      expect(focus.widgets.every((widget) => widget.filter.projectId === project.id)).toBe(true);
      await call('PATCH', `/api/v1/views/${focus.id}`, { shared: true });
      await call('PATCH', '/api/v1/preferences', { home: focus.id });
      await expect(call('PATCH', '/api/v1/preferences', { home: 'nope' })).rejects.toThrow(/Home is/);

      // A teammate sees shared views only, and cannot edit them.
      const { token } = auth.createUser('Ada');
      const ada = { host: 'devbox:1', authorization: `Bearer ${token}` };
      const listed = await fetch(`${server.url}/api/v1/views`, { headers: ada }).then((response) => response.json()) as ViewSpec[];
      expect(listed.map((view) => view.name)).toEqual(['Deep focus — Billing']);
      const blocked = await fetch(`${server.url}/api/v1/views/${focus.id}`, { method: 'PATCH', headers: { ...ada, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Mine now' }) });
      expect(blocked.status).toBe(409);

      // An agent redesigns the view through MCP; it may not touch any other view.
      const prompt = [
        `mcp save_view {"viewId":"${composed.view.id}","name":"Billing cockpit","widgets":[{"type":"stats","title":"Billing now","filter":{"projectId":"${project.id}"}},{"type":"attention","filter":{"dispositions":["needs-you"]},"span":3}]}`,
        `mcp save_view {"viewId":"${focus.id}","widgets":[{"type":"note"}]}`,
        'mcp configure_workspace {"density":"compact","accent":"plum"}',
      ].join('\n');
      const refined = await call<ComposeEditResult>('POST', '/api/v1/views/compose', { prompt, viewId: composed.view.id, refineWith: 'claude-code' });
      expect(refined.threadId).toBeTruthy();
      const deadline = Date.now() + 15_000;
      let thread: ThreadDetail;
      do {
        await new Promise((resolve) => setTimeout(resolve, 100));
        thread = await call<ThreadDetail>('GET', `/api/v1/threads/${refined.threadId}`);
      } while (thread.thread.status !== 'idle' && Date.now() < deadline);
      expect(thread.thread.role).toBe('designer');
      const said = thread.events.flatMap((event) => (event.item.kind === 'assistant-message' ? [event.item.text] : []));
      expect(said.find((text) => text.startsWith(`mcp save_view: `))).toContain('"saved"');
      expect(said.find((text) => text.startsWith('mcp save_view error'))).toContain('only save the view you were asked to design');
      const after = await call<ViewSpec>('GET', `/api/v1/views/${composed.view.id}`);
      expect(after).toMatchObject({ name: 'Billing cockpit', widgets: [{ type: 'stats', title: 'Billing now' }, { type: 'attention', span: 3 }] });
      expect(await call<Preferences>('GET', '/api/v1/preferences')).toMatchObject({ theme: 'dark', density: 'compact', accent: 'plum', home: focus.id });
      expect((await call<ViewSpec>('GET', `/api/v1/views/${focus.id}`)).widgets.length).toBeGreaterThan(1);
    } finally {
      await server.close();
      await service.stop();
    }
  }, 60_000);
});
