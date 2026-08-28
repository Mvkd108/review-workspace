import { describe, expect, it } from 'vitest';
import { buildProjects, matchesQuery, needsAttention, summarizeNeed } from '../features/projects/projectModel';
import { buildView } from '../fixtures/workspaces';

const worktree = (id: string, branch: string, extra: Parameters<typeof buildView>[0] = {}) =>
  buildView({ id, branch, repositoryId: 'repo-muesli', repositoryRoot: 'C:\\projects\\muesli', worktreePath: `C:\\projects\\muesli-${branch}`, ...extra });

describe('buildProjects', () => {
  it('collapses every worktree of a repository into one project named for the repository', () => {
    const projects = buildProjects([
      worktree('a', 'agent-a'),
      worktree('b', 'agent-b'),
      buildView({ id: 'c', repositoryId: 'repo-other', repositoryRoot: 'C:\\projects\\rekall', worktreePath: 'C:\\projects\\rekall' }),
    ]);

    expect(projects.map((project) => project.name)).toEqual(['muesli', 'rekall']);
    expect(projects[0]?.worktrees).toHaveLength(2);
  });

  it('never borrows the name of a worktree that merely sorted first', () => {
    // The regression behind "where are all my projects": twelve worktrees showed
    // as a project called after one of them, burying every other repository.
    const [project] = buildProjects([worktree('a', 'agent-e-l02'), worktree('b', 'agent-a-l10')]);
    expect(project?.name).toBe('muesli');
    expect(project?.name).not.toContain('agent-');
  });

  it('counts working agents so the rail can mark a live repository', () => {
    const working = worktree('a', 'agent-a');
    working.agentActivity = { state: 'working', lastActivityAt: new Date().toISOString(), sessions: [] };
    const [project] = buildProjects([working, worktree('b', 'agent-b')]);
    expect(project?.working).toBe(1);
  });

  it('leaves archived worktrees out of projects entirely', () => {
    expect(buildProjects([worktree('a', 'agent-a', { visibility: 'archived' })])).toEqual([]);
  });

  it('orders worktrees by whether an agent is live before recency', () => {
    const idle = worktree('idle', 'agent-idle');
    const live = worktree('live', 'agent-live');
    live.agentActivity = { state: 'working', lastActivityAt: new Date().toISOString(), sessions: [] };
    const [project] = buildProjects([idle, live]);
    expect(project?.worktrees[0]?.workUnit.id).toBe('live');
  });
});

describe('summarizeNeed', () => {
  it('names the blocking reason rather than a generic label', () => {
    const blocked = worktree('a', 'agent-a', {
      readiness: { status: 'blocked', reasons: ['The branch conflicts with the configured base reference.'] },
    });
    expect(summarizeNeed(blocked)).toEqual({ need: 'The branch conflicts with the configured base reference.', tone: 'danger' });
  });

  it('never lets agent activity decide what a worktree needs', () => {
    const stalled = worktree('a', 'agent-a');
    stalled.agentActivity = { state: 'stalled', lastActivityAt: new Date().toISOString(), sessions: [] };
    // Readiness comes from Git and checks; a stalled transcript must not colour it.
    expect(summarizeNeed(stalled).need).not.toMatch(/agent|stall/i);
  });

  it('reports an unreadable worktree before anything else', () => {
    expect(summarizeNeed(worktree('a', 'agent-a', { lifecycle: 'unavailable' })).tone).toBe('danger');
  });
});

describe('search and attention', () => {
  it('matches on branch and on changed file paths', () => {
    const view = worktree('a', 'feature/rate-limit');
    expect(matchesQuery(view, 'rate-limit')).toBe(true);
    expect(matchesQuery(view, 'src/api/client.ts')).toBe(true);
    expect(matchesQuery(view, 'nothing-like-this')).toBe(false);
    expect(matchesQuery(view, '')).toBe(true);
  });

  it('treats an informational item as not needing attention', () => {
    const view = worktree('a', 'agent-a');
    view.attention = [{ id: 'x', workUnitId: 'a', kind: 'ready-for-review', severity: 'low', title: 'Changes ready', detail: '2 files.' }];
    expect(needsAttention(view)).toBe(false);
  });
});
