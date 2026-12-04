import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { App } from '../App';
import { fixtureByName } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';

const AXE_OPTIONS: axe.RunOptions = { rules: { 'color-contrast': { enabled: false }, 'scrollable-region-focusable': { enabled: false }, 'target-size': { enabled: false } } };
const serious = async (container: HTMLElement) => (await axe.run(container, AXE_OPTIONS)).violations.filter((item) => item.impact === 'serious' || item.impact === 'critical');

afterEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});

async function openCockpit() {
  const api = stubApi(fixtureByName('Agent swarm with the Lens'));
  const result = render(<App api={api} />);
  await userEvent.setup().click(await screen.findByRole('button', { name: /^Shop cockpit/ }));
  await screen.findByRole('heading', { name: 'Shop cockpit', level: 1 });
  return { api, ...result };
}

describe('Views', () => {
  it('shows a saved view as a tab and renders its widgets on live data', async () => {
    const { container } = await openCockpit();
    const stats = await screen.findByRole('region', { name: 'Shop right now' });
    await waitFor(() => expect(within(stats).getByText('need you').previousSibling?.textContent).not.toBe('0'));
    const attention = screen.getByRole('region', { name: 'Needs you in Shop' });
    expect(await within(attention).findAllByRole('button', { name: /^Review / })).not.toHaveLength(0);
    expect(within(screen.getByRole('region', { name: 'Ship list' })).getByText(/quoting invariant/)).toBeInTheDocument();
    expect(await within(screen.getByRole('region', { name: 'Collisions' })).findByText(/Will collide|Conflict|Overlap/)).toBeInTheDocument();
    expect(screen.getByText('Your view · shared with the team')).toBeInTheDocument();
    expect(await serious(container)).toEqual([]);
  });

  it('changes a view from a sentence and says what it understood', async () => {
    const user = userEvent.setup();
    await openCockpit();
    await user.type(screen.getByLabelText('Describe a change to this view'), 'remove the map, dark mode');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Removed map')).toBeInTheDocument();
    expect(screen.getByText('Dark theme')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Where agents are working' })).not.toBeInTheDocument());
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
  });

  it('customizes by hand: add, retitle, reorder, remove, and keep it after Done', async () => {
    const user = userEvent.setup();
    const { api } = await openCockpit();
    await user.click(screen.getByRole('button', { name: 'Customize' }));
    await user.selectOptions(screen.getByLabelText('Add a widget'), 'agents');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const titles = screen.getAllByLabelText('Title');
    const added = titles[titles.length - 1]!;
    await user.clear(added);
    await user.type(added, 'Who is working');
    await user.click(screen.getByRole('button', { name: 'Move Who is working earlier' }));
    await user.click(screen.getByRole('button', { name: 'Remove Ship list' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument());
    const saved = (await api.views())[0]!;
    expect(saved.widgets.map((widget) => widget.title)).toEqual(['Shop right now', 'Needs you in Shop', 'Collisions', 'Tasks', 'Who is working', 'Where agents are working']);
    expect(screen.getByRole('region', { name: 'Who is working' })).toBeInTheDocument();
  });

  it('makes a new view from a template for one project, or from words', async () => {
    const user = userEvent.setup();
    const { container } = render(<App api={stubApi(fixtureByName('Agent swarm with the Lens'))} />);
    await user.click(await screen.findByRole('button', { name: 'New view' }));
    expect(await screen.findByRole('heading', { name: 'What do you want to see?' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Use template Swarm control' })).toBeInTheDocument();
    expect(await serious(container)).toEqual([]);
    await user.selectOptions(screen.getByLabelText('Project for Swarm control'), 'project-shop');
    await user.click(screen.getByRole('button', { name: 'Use template Swarm control' }));
    expect(await screen.findByRole('heading', { name: 'Swarm control — Shop', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Swarm control — Shop' })).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('button', { name: 'New view' }));
    await user.type(await screen.findByLabelText('Describe the view you want'), 'agents and collisions');
    await user.click(screen.getByRole('button', { name: 'Build view' }));
    expect(await screen.findByRole('heading', { name: 'agents and collisions', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Agents' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Collisions' })).toBeInTheDocument();
  });

  it('sets appearance by hand and deletes a view after confirming', async () => {
    const user = userEvent.setup();
    await openCockpit();
    await user.click(screen.getByRole('button', { name: 'Appearance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Appearance' });
    await user.click(within(dialog).getByRole('radio', { name: 'Plum' }));
    await user.selectOptions(within(dialog).getByLabelText('Density'), 'compact');
    await waitFor(() => expect(document.documentElement.dataset.accent).toBe('plum'));
    expect(document.documentElement.dataset.density).toBe('compact');
    await user.keyboard('{Escape}');

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Delete view Shop cockpit' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Shop cockpit/ })).not.toBeInTheDocument());
  });
});
