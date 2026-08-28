import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkspaceSnapshot } from '@review-workspace/schema';
import { App } from '../App';
import { fixtures, fixtureByName, snapshot, buildView } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';
import type { ApiLike } from '../api';
import { openWorktree, renderFixture, selectLane } from './helpers';

describe('Project-first navigation', () => {
  it('lands on a project rather than a flat queue, and names it after the repository', async () => {
    renderFixture(fixtureByName('19 work units across repositories'));
    // The rail is the primary navigation and lists repositories, not work units.
    expect(await screen.findByRole('navigation', { name: 'Projects' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^api-gateway/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^admin-console/ })).toBeInTheDocument();
    // A project header, not a detail pane: nothing is selected until asked for.
    expect(await screen.findByRole('heading', { level: 1, name: 'api-gateway' })).toBeInTheDocument();
  });

  it('groups every worktree of one repository under a single project', async () => {
    const user = userEvent.setup();
    const shared = snapshot([
      buildView({ id: 'wt-a', task: 'First', repositoryId: 'repo-1', repositoryRoot: 'C:\\projects\\muesli', worktreePath: 'C:\\projects\\muesli', branch: 'main' }),
      buildView({ id: 'wt-b', task: 'Second', repositoryId: 'repo-1', repositoryRoot: 'C:\\projects\\muesli', worktreePath: 'C:\\projects\\muesli-wt-a', branch: 'agent-a' }),
      buildView({ id: 'wt-c', task: 'Third', repositoryId: 'repo-1', repositoryRoot: 'C:\\projects\\muesli', worktreePath: 'C:\\projects\\muesli-wt-b', branch: 'agent-b' }),
    ]);
    renderFixture({ name: 'One repository, three worktrees', description: '', snapshot: shared });

    // Named for the repository, never for whichever worktree sorted first.
    const railRow = await screen.findByRole('button', { name: /^muesli/ });
    expect(railRow).toHaveTextContent('3');
    expect(screen.queryByRole('button', { name: /^muesli-wt-a/ })).not.toBeInTheDocument();

    await user.click(railRow);
    expect(await screen.findByRole('heading', { level: 1, name: 'muesli' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'agent-a' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'agent-b' })).toBeInTheDocument();
  });

  it('opens a worktree into its review detail and returns to the table', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('One healthy work unit'));
    await openWorktree(user, 'feature/api-retry');

    expect(await screen.findByRole('heading', { level: 1, name: 'Add retry handling to the API client' })).toBeInTheDocument();
    expect((await screen.findAllByText('Merge ready')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Back to worktrees' }));
    expect(await screen.findByRole('columnheader', { name: 'Branch' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Add retry handling to the API client' })).not.toBeInTheDocument();
  });
});

describe('Worktree table columns', () => {
  it('states agent activity, change size, distance from base, and the one thing needed', async () => {
    renderFixture(fixtureByName('Agent working'));
    for (const column of ['Branch', 'Agent', 'Activity', 'Changes', 'Base', 'Needs']) {
      expect(await screen.findByRole('columnheader', { name: column })).toBeInTheDocument();
    }
    const row = screen.getByRole('row', { name: /feature\/api-retry/ });
    expect(row).toHaveTextContent('Agent working');
    expect(row).toHaveTextContent('claude-code');
  });

  it('never claims progress a transcript cannot support', async () => {
    renderFixture(fixtureByName('Agent working'));
    const table = await screen.findByRole('table');
    // Turn boundaries are all a transcript carries; a percentage would be invented.
    expect(table.textContent).not.toMatch(/\d+\s?%/);
    expect(table).toHaveTextContent('Agent working');
  });

  it('shows no-signal as its own state rather than an empty cell', async () => {
    renderFixture(fixtureByName('Agent no signal'));
    expect((await screen.findAllByText('No agent signal')).length).toBeGreaterThan(0);
  });

  it('reports a stalled agent in the row it belongs to', async () => {
    renderFixture(fixtureByName('Agent stalled'));
    expect((await screen.findAllByText('Stopped mid-turn')).length).toBeGreaterThan(0);
  });
});

describe('Attention lane', () => {
  it('collects units needing action across every project', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('19 work units across repositories'));
    await selectLane(user, 'Needs attention');
    expect(await screen.findByRole('heading', { level: 1, name: 'Needs attention' })).toBeInTheDocument();
    expect(screen.getByText('Across every project')).toBeInTheDocument();
    // Attention is one lane among projects, no longer the landing surface.
    expect(screen.getByRole('button', { name: /^api-gateway/ })).toBeInTheDocument();
  });
});

describe('App error and loading', () => {
  it('shows a global error when the workspace fetch fails', async () => {
    render(<App api={stubApi(fixtures[0]!, { failWorkspace: true })} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Simulated workspace failure.');
    expect(screen.getByText('Live')).toBeInTheDocument();
  });

  it('keeps the rail and search usable while the first snapshot is loading', () => {
    const pending = () => new Promise<WorkspaceSnapshot>(() => {});
    const api: ApiLike = { ...stubApi(fixtures[0]!), workspace: pending };
    render(<App api={api} />);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search worktrees' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Needs attention/ })).toBeInTheDocument();
  });

  it('offers a way out of the empty workspace', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Empty workspace'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Review work, not chat logs.' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Observe first worktree' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Search', () => {
  it('filters the current lane across branch, task, and file paths', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('19 work units across repositories'));
    await selectLane(user, 'api-gateway');
    await user.type(screen.getByRole('searchbox', { name: 'Search worktrees' }), 'rate-limit');
    expect(await screen.findByRole('button', { name: 'feature/rate-limit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'feature/route-refactor' })).not.toBeInTheDocument();
  });
});

describe('Archive controls', () => {
  it('archives from the worktree table and never unregisters', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const base = stubApi(fixtureByName('19 work units across repositories'));
    const spied: ApiLike = {
      ...base,
      archive: async (id) => { calls.push('archive'); return base.archive(id); },
      unregister: async (id) => { calls.push('unregister'); return base.unregister(id); },
    };
    render(<App api={spied} />);
    await selectLane(user, 'api-gateway');
    await user.click(await screen.findByRole('button', { name: 'Archive Conflicting route refactor' }));
    expect(calls).toEqual(['archive']);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Archive Conflicting route refactor' })).not.toBeInTheDocument());
  });

  it('restores an archived work unit from the archived lane', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('19 work units across repositories'));
    await selectLane(user, 'Archived');
    expect(await screen.findByRole('heading', { level: 1, name: 'Archived' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Restore Retired emoji flag spike' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore Retired emoji flag spike' })).not.toBeInTheDocument());
  });

  it('bulk-archives the rows selected in the table', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const base = stubApi(fixtureByName('19 work units across repositories'));
    const spied: ApiLike = { ...base, archiveMany: async (ids) => { calls.push(...ids); return base.archiveMany(ids); } };
    render(<App api={spied} />);
    await selectLane(user, 'api-gateway');
    await user.click(await screen.findByRole('checkbox', { name: 'Select Conflicting route refactor' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Rate limiting middleware' }));
    await user.click(screen.getByRole('button', { name: /Archive selected/ }));
    expect(calls.sort()).toEqual(['mix-01', 'mix-03']);
  });
});

describe('Review detail from a worktree', () => {
  it('switches to the per-file diff and the unified diff secondary view', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('500 changed files'));
    await openWorktree(user, 'feature/api-retry');
    await user.click(await screen.findByRole('button', { name: 'Diff' }));
    expect(await screen.findByText('diff --git a/dist/gen/schema-000.d.ts b/dist/gen/schema-000.d.ts')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unified diff' }));
    expect(await screen.findByText('diff --git a/dist/gen/schema-000.d.ts b/dist/gen/schema-000.d.ts')).toBeInTheDocument();
  });

  it('renders every check-state fixture through its worktree', async () => {
    const checkFixtures = fixtures.filter((fixture) => ['Missing checks', 'Failed checks', 'Passed checks', 'Stale checks'].includes(fixture.name));
    expect(checkFixtures).toHaveLength(4);
    for (const fixture of checkFixtures) {
      const user = userEvent.setup();
      const { unmount } = renderFixture(fixture);
      await openWorktree(user, fixture.snapshot.workUnits[0]!.workUnit.branch);
      await user.click(await screen.findByRole('button', { name: 'Checks' }));
      expect(await screen.findByText('Unit tests')).toBeInTheDocument();
      unmount();
    }
  });

  it('shows the blocking reason and risk evidence for a blocked worktree', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Blocked work unit'));
    await openWorktree(user, 'feature/api-retry');
    expect(await screen.findByText('Conflicts with the base branch')).toBeInTheDocument();
    expect((await screen.findAllByText('Blocked')).length).toBeGreaterThan(0);
  });
});
