import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { Project } from '@review-workspace/schema';
import { App } from '../App';
import { buildView, snapshot, fixtureByName, type Fixture } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';
import { formatBytes } from '../features/views/ViewStudio';

const AXE_OPTIONS: axe.RunOptions = { rules: { 'color-contrast': { enabled: false }, 'scrollable-region-focusable': { enabled: false }, 'target-size': { enabled: false } } };
const serious = async (container: HTMLElement) => (await axe.run(container, AXE_OPTIONS)).violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id);

const now = new Date().toISOString();
const project: Project = { id: 'p1', name: 'Billing', description: '', repositories: ['/code/billing'], createdAt: now, updatedAt: now };
const fixture = (): Fixture => ({ name: 'board', description: '', snapshot: snapshot([buildView({ id: 'unit-1' })]), projects: [project], tasks: [], entries: [], approvals: [] });

afterEach(() => window.localStorage.clear());

describe('Auto-attack switch', () => {
  it('turns automatic adversaries off and sets the rounds per change', async () => {
    const user = userEvent.setup();
    const api = stubApi(fixture());
    const { container } = render(<App api={api} />);
    const rail = await screen.findByRole('complementary', { name: 'Projects' });
    await user.click(await within(rail).findByRole('button', { name: /^Billing/ }));
    const toggle = await screen.findByRole('switch', { name: 'Attack changes in review automatically' });
    expect(toggle).toBeChecked();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Automatic rounds per change' }), '5');
    await waitFor(async () => expect((await api.project('p1')).project.settings?.maxAutoRounds).toBe(5));
    await user.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Attack changes in review automatically' })).not.toBeChecked());
    expect((await api.project('p1')).project.settings).toEqual({ maxAutoRounds: 5, autoAttack: false });
    expect(screen.queryByRole('combobox', { name: 'Automatic rounds per change' })).not.toBeInTheDocument();
    expect(await serious(container)).toEqual([]);
  });
});

describe('Housekeeping', () => {
  it('shows what can be freed, cleans up on request, and reports the last run', async () => {
    const user = userEvent.setup();
    render(<App api={stubApi(fixtureByName('Agent swarm with the Lens'))} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    const section = within(dialog).getByRole('region', { name: 'Housekeeping' });
    expect(await within(section).findByText('58 MB')).toBeInTheDocument();
    expect(within(section).getByText(/Your worktrees are never touched/)).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Clean up now' }));
    expect(await within(section).findByText('Nothing to clean up.')).toBeInTheDocument();
    expect(within(section).getByLabelText('Last clean-up')).toHaveTextContent('3 items, 58 MB freed');
    expect(within(section).getByRole('button', { name: 'Clean up now' })).toBeDisabled();
    expect(await serious(dialog)).toEqual([]);
  });

  it('formats sizes for people', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2_048)).toBe('2.0 KB');
    expect(formatBytes(60_802_048)).toBe('58 MB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB');
  });
});
