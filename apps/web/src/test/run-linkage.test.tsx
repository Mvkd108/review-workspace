import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildView, fixtureByName } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';
import { ApiContext } from '../components/ApiContext';
import { RunLinkage } from '../features/review/RunLinkage';
import type { ApiLike } from '../api';

describe('Drive-to-Verify run linkage on a review', () => {
  function renderLinkage() {
    const view = buildView({ id: 'wt-linked', task: 'Add retry handling', worktreePath: 'C:\\work\\impl-1' });
    const base = stubApi(fixtureByName('One healthy work unit'));
    const linkage = [{
      runId: 'run-abc-123456', worktreePath: 'C:\\work\\impl-1', workUnitId: view.workUnit.id, sessionId: 'sess-4567890',
    }];
    const corrections: Array<Record<string, unknown>> = [];
    const api: ApiLike = {
      ...base,
      conductorLinkage: async () => linkage,
      conductorCorrection: async (input) => { corrections.push({ ...input }); return { accepted: true, runId: 'correction-1' }; },
    };
    return { view, api, corrections };
  }

  it('identifies the exact run, session, worktree, commit/base, and diff fingerprint', async () => {
    const { view, api } = renderLinkage();
    render(
      <ApiContext.Provider value={api}><RunLinkage view={view} /></ApiContext.Provider>,
    );
    expect(await screen.findByText('Origin and evidence')).toBeInTheDocument();
    expect(screen.getByText('Run')).toBeInTheDocument();
    expect(screen.getByText('run-abc-123456')).toBeInTheDocument();
    expect(screen.getByText('Session')).toBeInTheDocument();
    expect(screen.getByText('sess-4567890')).toBeInTheDocument();
    expect(screen.getByText('Worktree')).toBeInTheDocument();
    expect(screen.getByText('C:\\work\\impl-1')).toBeInTheDocument();
    expect(screen.getByText('Commit')).toBeInTheDocument();
    expect(screen.getByText('b0ba vs b1c0de')).toBeInTheDocument();
    expect(screen.getByText('Diff fingerprint')).toBeInTheDocument();
  });

  it('creates an explicit correction run from a failed review finding', async () => {
    const { view, api, corrections } = renderLinkage();
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('The retry double-sends on timeout.');
    render(
      <ApiContext.Provider value={api}><RunLinkage view={view} /></ApiContext.Provider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Request correction' }));
    await waitFor(() => expect(corrections).toHaveLength(1));
    expect(corrections[0]).toMatchObject({ parentRunId: 'run-abc-123456', worktreePath: 'C:\\work\\impl-1', summary: 'The retry double-sends on timeout.' });
    prompt.mockRestore();
  });
});
