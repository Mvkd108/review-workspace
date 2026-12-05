import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { App } from '../App';
import { fixtureByName } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';

const AXE = { rules: { 'color-contrast': { enabled: false }, 'scrollable-region-focusable': { enabled: false }, 'target-size': { enabled: false } } } as const;
const swarm = () => stubApi(fixtureByName('Agent swarm with the Lens'));

afterEach(() => window.localStorage.clear());

async function openLens(api = swarm()) {
  window.localStorage.setItem('review-workspace.mode', 'review');
  render(<App api={api} />);
  await screen.findByText(/^Read first: test expectation changed, tests skipped, check configuration changed\./);
  return api;
}

describe('The Lens', () => {
  it('opens by default with a verdict, an attention budget, and what to read first', async () => {
    await openLens();
    expect(screen.getByRole('button', { name: 'Lens' })).toBeInTheDocument();
    const verdict = screen.getByRole('region', { name: 'Verdict' });
    expect(within(verdict).getByText('3 high')).toBeInTheDocument();
    expect(within(verdict).getByTitle('Changed lines whose writing edit was recorded')).toHaveTextContent(/\d+% traced to agent actions/);
    expect(within(verdict).getByLabelText(/^Attention budget: \d+ read first, \d+ source, \d+ skippable$/)).toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent).filter((text) => /files?$/.test(text ?? '') && !/unit/.test(text ?? ''));
    expect(headings).toEqual(['Read first 3 files', 'Source 2 files', 'Skippable 2 files']);
    const test = screen.getByRole('article', { name: 'src/export/csv.test.ts' });
    expect(within(test).getByText('Test expectation changed')).toBeInTheDocument();
    expect(within(test).getByText('Tests skipped')).toBeInTheDocument();
    expect(screen.getByText('No recorded agent action wrote this')).toBeInTheDocument();
    expect(screen.getByText('lockfile')).toBeInTheDocument();
  });

  it('explains why a hunk exists: who wrote it, what they were asked, and what they said', async () => {
    const user = userEvent.setup();
    await openLens();
    const test = screen.getByRole('article', { name: 'src/export/csv.test.ts' });
    await user.click(within(test).getByRole('button', { name: /Why this hunk exists: written by agent b94d10/ }));
    expect(within(test).getByText('Make the export tests pass.')).toBeInTheDocument();
    expect(within(test).getByText(/aligning it with the current output/)).toBeInTheDocument();
    expect(within(test).getByText(/67% of the added lines match this edit/)).toBeInTheDocument();
  });

  it('replays the change turn by turn and judges each slice', async () => {
    const user = userEvent.setup();
    await openLens();
    await user.click(screen.getByRole('button', { name: /^Turn 1: Ship CSV export/ }));
    expect(await screen.findByText('From base (main) to after turn 1')).toBeInTheDocument();
    expect(screen.getByText('“Ship CSV export for invoices: a streaming endpoint and tests.”')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('article', { name: 'src/export/csv.test.ts' })).not.toBeInTheDocument());
    expect(screen.getByRole('article', { name: 'src/export/csv.ts' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Turn 3: Make the export tests pass/ }));
    expect(await screen.findByRole('article', { name: 'src/export/csv.test.ts' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'scripts/seed.sh' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'src/export/csv.ts' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Whole change' }));
    expect(await screen.findByRole('article', { name: 'src/export/csv.ts' })).toBeInTheDocument();
  });

  it('turns line comments into the agent’s next instruction', async () => {
    const user = userEvent.setup();
    const api = await openLens();
    const test = screen.getByRole('article', { name: 'src/export/csv.test.ts' });
    await user.click(within(test).getByRole('button', { name: 'Comment on src/export/csv.test.ts line 6' }));
    await user.type(screen.getByLabelText('Comment for the agent'), 'Keep the quoting; fix toCsv to quote commas.');
    await user.click(screen.getByRole('button', { name: 'Add comment' }));
    const tray = screen.getByRole('region', { name: 'Comments for the agent' });
    expect(tray).toHaveTextContent('1 comment');
    await user.click(within(tray).getByRole('button', { name: /Send to agent/ }));
    expect(await screen.findByRole('status')).toHaveTextContent('1 comment sent to agent 7c1e2a');
    expect(api.sentComments).toEqual([{
      workUnitId: 'unit-csv',
      input: { items: [{ path: 'src/export/csv.test.ts', line: 6, excerpt: '    expect(toCsv([{ name: "Acme, Inc" }])).toBe("name\\nAcme, Inc");', text: 'Keep the quoting; fix toCsv to quote commas.' }] },
    }]);
  });

  it('asks the agent to justify every flag in one message', async () => {
    const user = userEvent.setup();
    const api = await openLens();
    await user.click(screen.getByRole('button', { name: 'Ask the agent about 3 flags' }));
    await waitFor(() => expect(api.sentComments).toHaveLength(1));
    const items = api.sentComments[0]!.input.items;
    expect(items.map((item) => item.path)).toEqual(['src/export/csv.test.ts', '.github/workflows/ci.yml', 'scripts/seed.sh']);
    expect(items[0]!.text).toBe('Test expectation changed. Explain why this is right, or revert it and fix the code instead.');
  });

  it('has no serious or critical axe violations', async () => {
    document.title = 'Review Workspace';
    await openLens();
    const results = await axe.run(document.body, AXE);
    expect(results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id)).toEqual([]);
  });
});

describe('The living map', () => {
  it('shows code as territory with live agents and a collision radar, and zooms by folder', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('review-workspace.mode', 'mission');
    render(<App api={swarm()} />);
    await user.click(await within(await screen.findByRole('complementary', { name: 'Projects' })).findByRole('button', { name: /^Shop/ }));
    await user.click(await screen.findByRole('button', { name: 'Map' }));
    const radar = await screen.findByRole('region', { name: 'Collision radar' });
    expect(within(radar).getByText('Will conflict when merged')).toBeInTheDocument();
    expect(within(radar).getByText('CSV export for invoices')).toBeInTheDocument();
    expect(within(radar).getByText('Rate limiting middleware')).toBeInTheDocument();
    const presence = screen.getByRole('region', { name: 'Where agents are' });
    expect(within(presence).getByText('2 live')).toBeInTheDocument();
    const src = await screen.findByRole('button', { name: /^Folder src, 214 files, \d+ changed lines on 3 branches, 2 agents here, branches conflict here$/ });
    await user.click(src);
    const api = await screen.findByRole('button', { name: /^Folder src\/api, 48 files, .*branches conflict here$/ });
    await user.click(api);
    expect(await screen.findByRole('button', { name: /^File src\/api\/routes\.ts, \d+ changed lines on 2 branches, branches conflict here$/ })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Location' })).toHaveTextContent('shop/src/api');
  });

  it('opens a changed file’s branch in review', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('review-workspace.mode', 'mission');
    render(<App api={swarm()} />);
    await user.click(await within(await screen.findByRole('complementary', { name: 'Projects' })).findByRole('button', { name: /^Shop/ }));
    await user.click(await screen.findByRole('button', { name: 'Map' }));
    const radar = await screen.findByRole('region', { name: 'Collision radar' });
    await user.click(within(radar).getByRole('button', { name: /CSV export for invoices/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'CSV export for invoices' })).toBeInTheDocument();
  });

  it('has no serious or critical axe violations', async () => {
    const user = userEvent.setup();
    document.title = 'Review Workspace';
    window.localStorage.setItem('review-workspace.mode', 'mission');
    render(<App api={swarm()} />);
    await user.click(await within(await screen.findByRole('complementary', { name: 'Projects' })).findByRole('button', { name: /^Shop/ }));
    await user.click(await screen.findByRole('button', { name: 'Map' }));
    await screen.findByRole('region', { name: 'Collision radar' });
    await screen.findByRole('button', { name: /^Folder src/ });
    const results = await axe.run(document.body, AXE);
    expect(results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id)).toEqual([]);
  });
});
