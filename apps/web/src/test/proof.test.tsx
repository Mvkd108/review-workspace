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
  await screen.findByRole('region', { name: 'Proof' });
  return api;
}

describe('Proof in the Lens', () => {
  it('judges the change against its approved contract, with the evidence for every clause', async () => {
    await openLens();
    const proof = screen.getByRole('region', { name: 'Proof' });
    expect(within(proof).getByRole('heading', { name: 'Contract violated' })).toBeInTheDocument();
    expect(within(proof).getByText('Invoices export as CSV, streamed so memory stays flat for a million rows.')).toBeInTheDocument();
    expect(within(proof).getByText(/^Approved by You/)).toBeInTheDocument();
    expect(within(proof).getByText('Hard to take back')).toBeInTheDocument();
    const clauses = within(proof).getAllByRole('listitem').filter((item) => item.classList.contains('clause'));
    expect(clauses.map((item) => item.className.replace('clause clause-', ''))).toEqual(['violated', 'satisfied', 'violated', 'unproven', 'unproven']);
    const adversary = within(proof).getByRole('region', { name: 'Adversary' });
    expect(adversary).toHaveTextContent('Codex attacked Claude Code’s change and broke it (2 findings) cross-provider');
    expect(within(adversary).getByText('toCsv emits an unquoted comma')).toBeInTheDocument();
    const strength = within(proof).getByRole('region', { name: 'Test strength' });
    expect(strength).toHaveTextContent('2 of 3 deliberate bugs caught by pnpm vitest run src/export');
    expect(strength).toHaveTextContent('src/export/csv.ts:9 · constant changed · tests still pass');
    expect(within(proof).getByRole('region', { name: 'Behaviour' })).toHaveTextContent('2 of 40 recorded outputs changed');
    expect(within(proof).getByRole('region', { name: 'House rules broken' })).toHaveTextContent('Never weaken CI: no continue-on-error');
  });

  it('starts a cross-provider adversary and edits the contract back to draft', async () => {
    const user = userEvent.setup();
    await openLens();
    const proof = screen.getByRole('region', { name: 'Proof' });
    await user.click(within(proof).getByRole('button', { name: /Attack with an adversary/ }));
    expect(await within(proof).findByRole('status')).toHaveTextContent('An adversary from another provider is attacking');
    await user.click(within(proof).getByRole('button', { name: 'Edit' }));
    const editor = within(proof).getByRole('form', { name: 'Contract' });
    expect(within(editor).getByLabelText(/^Must pass/)).toHaveValue('Export tests: pnpm vitest run src/export');
    await user.clear(within(editor).getByLabelText('Intent'));
    await user.type(within(editor).getByLabelText('Intent'), 'Export invoices as CSV');
    await user.click(within(editor).getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(within(proof).queryByRole('form', { name: 'Contract' })).not.toBeInTheDocument());
  });

  it('learns from review: accepting a flag and making a comment a house rule', async () => {
    const user = userEvent.setup();
    const api = await openLens();
    const seed = screen.getByRole('article', { name: 'scripts/seed.sh' });
    await user.click(within(seed).getAllByRole('button', { name: /Fine here/ })[0]!);
    expect(await screen.findByText(/^Learned: “Outside the task’s claims” is fine in scripts\/seed\.sh/)).toBeInTheDocument();
    expect((await api.policies()).at(-1)).toMatchObject({ kind: 'suppression', flagCode: 'out-of-scope', paths: ['scripts/seed.sh'] });

    const test = screen.getByRole('article', { name: 'src/export/csv.test.ts' });
    await user.click(within(test).getByRole('button', { name: 'Comment on src/export/csv.test.ts line 6' }));
    await user.type(screen.getByLabelText('Comment for the agent'), 'Never change an expected value to make a test pass');
    await user.click(screen.getByLabelText('Make this a house rule for every agent'));
    await user.click(screen.getByRole('button', { name: 'Add comment' }));
    await user.click(within(screen.getByRole('region', { name: 'Comments for the agent' })).getByRole('button', { name: /Send to agent/ }));
    await waitFor(() => expect(api.sentComments).toHaveLength(1));
    expect(api.sentComments[0]!.input.items[0]).toMatchObject({ rule: true, text: 'Never change an expected value to make a test pass' });
  });

  it('has no serious or critical axe violations', async () => {
    document.title = 'Review Workspace';
    await openLens();
    const results = await axe.run(document.body, AXE);
    expect(results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id)).toEqual([]);
  });
});

describe('The brief', () => {
  async function openBrief(api = swarm()) {
    window.localStorage.setItem('review-workspace.mode', 'mission');
    render(<App api={api} />);
    await screen.findByRole('heading', { level: 1, name: /^While you were away/ });
    return api;
  }

  it('opens mission control on what happened and what needs you, across products', async () => {
    await openBrief();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('While you were away: 63 agent turns, 2 changes cleared, 2 need you, 2 contracts to approve.');
    const needs = screen.getByRole('region', { name: /Needs you/ });
    expect(within(needs).getByRole('group', { name: 'CSV export for invoices' })).toHaveTextContent('An adversary broke it: toCsv emits an unquoted comma');
    expect(within(needs).getByRole('group', { name: 'CSV export for invoices' })).toHaveTextContent('Hard to take back');
    expect(screen.getByRole('region', { name: /Audit sample/ })).toHaveTextContent('EU VAT rules');
    expect(screen.getByRole('region', { name: /Cleared/ })).toHaveTextContent('German translations');
    expect(screen.getByText('30 audits, 0 defects: with 95% confidence, at most 10% of cleared changes are defective.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/score/i);
  });

  it('takes one-key decisions: move, audit clean, open', async () => {
    const user = userEvent.setup();
    await openBrief();
    const first = screen.getByRole('group', { name: 'CSV export for invoices' });
    first.focus();
    await user.keyboard('jj');
    expect(screen.getByRole('group', { name: 'EU VAT rules' })).toHaveFocus();
    await user.keyboard('c');
    await waitFor(() => expect(screen.getByRole('region', { name: /Audit sample/ })).toHaveTextContent('None.'));
    expect(screen.getByText('31 audits, 0 defects.')).toBeInTheDocument();
    screen.getByRole('group', { name: 'CSV export for invoices' }).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'CSV export for invoices' })).toBeInTheDocument();
  });

  it('shows track records and lets you teach and forget house rules', async () => {
    const user = userEvent.setup();
    await openBrief();
    const records = screen.getByRole('region', { name: /Track records/ });
    expect(within(records).getAllByRole('row').map((row) => row.textContent)).toContain('testsClaude Code632✓ 2✕1 held · 0 broken—');
    const rules = screen.getByRole('region', { name: /House rules/ });
    expect(within(rules).getByText('No `as any` in billing')).toBeInTheDocument();
    await user.type(within(rules).getByLabelText('New house rule'), 'Money is never a float');
    await user.type(within(rules).getByLabelText('Pattern'), 'parseFloat');
    await user.click(within(rules).getByRole('button', { name: 'Add rule' }));
    expect(await within(rules).findByText('Money is never a float')).toBeInTheDocument();
    await user.click(within(rules).getByRole('button', { name: 'Forget rule: Money is never a float' }));
    await waitFor(() => expect(within(rules).queryByText('Money is never a float')).not.toBeInTheDocument());
  });

  it('has no serious or critical axe violations', async () => {
    document.title = 'Review Workspace';
    await openBrief();
    const results = await axe.run(document.body, AXE);
    expect(results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical').map((item) => item.id)).toEqual([]);
  });
});
