import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { Approval, Project, Task } from '@review-workspace/schema';
import { SignInRequired, type ApiLike } from '../api';
import { App } from '../App';
import { buildView, snapshot, type Fixture } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';

const now = new Date().toISOString();
const project: Project = { id: 'p1', name: 'Billing', description: 'Invoices and payments', repositories: ['/code/billing'], createdAt: now, updatedAt: now };
const me = { kind: 'human' as const, userId: 'local', name: 'You' };
const task: Task = { id: 't1', projectId: 'p1', title: 'Add CSV export', description: 'Endpoint and button', status: 'todo', claims: ['src/export/**'], createdBy: me, createdAt: now, updatedAt: now };
const approval: Approval = { id: 'a1', threadId: 'th-x', projectId: 'p1', toolName: 'Bash', summary: 'Bash: rm -rf dist', input: '{}', status: 'pending', requestedAt: now };

function boardFixture(): Fixture {
  return {
    name: 'board',
    description: '',
    snapshot: snapshot([buildView({ id: 'unit-1' })]),
    projects: [project],
    tasks: [task],
    entries: [{ id: 'e1', projectId: 'p1', actor: { kind: 'agent', threadId: 'th-x', provider: 'codex', role: 'worker', name: 'Agent th-x (codex)' }, kind: 'decision', text: 'Use streaming CSV.', at: now }],
    approvals: [approval],
  };
}

afterEach(() => window.localStorage.clear());

/** Mission control opens on the brief; pick a project from the rail. */
async function openProject(name: string) {
  const rail = await screen.findByRole('complementary', { name: 'Projects' });
  await userEvent.setup().click(await within(rail).findByRole('button', { name: new RegExp(`^${name}`) }));
  return screen.findByRole('heading', { name, level: 1 });
}

describe('Mission control', () => {
  it('opens on mission control when projects exist and shows what needs you', async () => {
    const user = userEvent.setup();
    render(<App api={stubApi(boardFixture())} />);
    expect(await openProject('Billing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mission control/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByLabelText('1 need you')).toBeInTheDocument();
    const needs = screen.getByRole('region', { name: 'Needs you' });
    expect(within(needs).getByText('Bash: rm -rf dist')).toBeInTheDocument();
    await user.click(within(needs).getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(within(needs).getByText('Nothing needs you right now.')).toBeInTheDocument());
    expect(screen.getByText('Use streaming CSV.')).toBeInTheDocument();
    expect(screen.getByText(/Agent th-x \(codex\)/)).toBeInTheDocument();
  });

  it('adds a task, starts an agent on it, and moves it to In progress', async () => {
    const user = userEvent.setup();
    render(<App api={stubApi(boardFixture())} />);
    await openProject('Billing');
    await user.type(screen.getByLabelText('New task'), 'Write migration');
    await user.type(screen.getByLabelText('Claimed paths'), 'db/**, src/db.ts');
    await user.click(screen.getByRole('button', { name: 'Add task' }));
    const todo = screen.getByRole('group', { name: 'To do tasks' });
    const card = await within(todo).findByRole('article', { name: 'Write migration' });
    expect(within(card).getByText('db/**, src/db.ts')).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Start an agent on Write migration' }));
    const form = within(card).getByRole('form', { name: 'Start an agent on Write migration' });
    await user.selectOptions(within(form).getByLabelText('Agent'), 'codex');
    await user.click(within(form).getByRole('button', { name: 'Start' }));
    const progress = screen.getByRole('group', { name: 'In progress tasks' });
    const moved = await within(progress).findByRole('article', { name: 'Write migration' });
    expect(within(moved).getByText(/Codex · working/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Agents' })).toHaveTextContent('Write migration');
  });

  it('gives the orchestrator a goal and shows its reply', async () => {
    const user = userEvent.setup();
    render(<App api={stubApi(boardFixture())} />);
    await openProject('Billing');
    const panel = screen.getByRole('region', { name: 'Orchestrator' });
    await user.type(within(panel).getByLabelText('Message the orchestrator'), 'Ship CSV export');
    await user.click(within(panel).getByRole('button', { name: 'Start orchestrator' }));
    expect(await within(panel).findByText('Simulated reply to: Ship CSV export')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('creates a project from the dialog', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('review-workspace.mode', 'mission');
    render(<App api={stubApi({ name: 'empty', description: '', snapshot: snapshot([]) })} />);
    expect(await screen.findByText(/Run many agents/)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'New project' })[0]!);
    await user.type(screen.getByLabelText(/^Name/), 'Portal');
    await user.type(screen.getByLabelText(/^Repositories/), '/code/portal-api{enter}/code/portal-web');
    await user.click(screen.getByRole('button', { name: 'Create project' }));
    expect(await screen.findByRole('heading', { name: 'Portal', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('/code/portal-api · /code/portal-web')).toBeInTheDocument();
  });

  it('has no serious or critical axe violations', async () => {
    document.title = 'Review Workspace';
    render(<App api={stubApi(boardFixture())} />);
    await openProject('Billing');
    const results = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false }, 'scrollable-region-focusable': { enabled: false }, 'target-size': { enabled: false } } });
    expect(results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id)).toEqual([]);
  });
});

describe('Team access', () => {
  it('shows the sign-in screen when the host requires it, and returns after signing in', async () => {
    const user = userEvent.setup();
    let signedIn = false;
    const base = stubApi(boardFixture());
    const api: ApiLike = {
      ...base,
      workspace: async () => { if (!signedIn) throw new SignInRequired('Sign in required.'); return base.workspace(); },
      signIn: async (token) => { if (token !== 'rw_ok') throw new Error('That token is not valid.'); signedIn = true; return base.signIn(token); },
    };
    render(<App api={api} />);
    expect(await screen.findByRole('heading', { name: 'Sign in to Review Workspace' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Token'), 'rw_bad');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not valid');
    await user.clear(screen.getByLabelText('Token'));
    await user.type(screen.getByLabelText('Token'), 'rw_ok');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await openProject('Billing')).toBeInTheDocument();
  });

  it('lets the owner add a teammate and shows the token once', async () => {
    const user = userEvent.setup();
    render(<App api={stubApi(boardFixture())} />);
    await user.click(await screen.findByRole('button', { name: 'Team' }));
    expect(screen.getByText('No teammates yet.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Name/), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Add person' }));
    expect(await screen.findByText('Token for Ada')).toBeInTheDocument();
    expect(screen.getByText(/^rw_0+1$/)).toBeInTheDocument();
    expect(screen.getByText('Ada')).toBeInTheDocument();
  });
});
