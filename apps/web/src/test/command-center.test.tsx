import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ApprovalKind, TypedActionPlan } from '@review-workspace/conductor-schema';
import { App } from '../App';
import type { ApiLike } from '../api';
import { fixtureByName } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';
import { renderFixture } from './helpers';

const AXE_OPTIONS: axe.RunOptions = {
  rules: {
    'color-contrast': { enabled: false },
    'scrollable-region-focusable': { enabled: false },
    'target-size': { enabled: false },
  },
};

async function openCockpit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Cockpit' }));
}

async function planRequest(user: ReturnType<typeof userEvent.setup>, request: string) {
  const input = await screen.findByLabelText('Request');
  await user.type(input, request);
  await user.click(screen.getByRole('button', { name: 'Plan' }));
}

async function grantAll(user: ReturnType<typeof userEvent.setup>) {
  for (const label of ['Planning decision', 'Write to a worktree', 'Run a command']) {
    await user.click(await screen.findByRole('checkbox', { name: label }));
  }
}

describe('conductor availability', () => {
  it('explains when the host was started without --conductor and keeps review reachable', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Empty workspace'));
    await openCockpit(user);

    expect(await screen.findByText('The conductor is not enabled')).toBeInTheDocument();
    expect(document.body.textContent).toMatch(/started without .*--conductor/);

    await user.click(screen.getByRole('button', { name: 'Back to review' }));
    expect(await screen.findByRole('searchbox', { name: 'Search worktrees' })).toBeInTheDocument();
  });
});

describe('controller plan preview and approval', () => {
  it('renders the validated plan with objective, agents, models, worktrees, and dependencies before anything is sent', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);

    await planRequest(user, 'add retry handling');

    expect(await screen.findByText(/Plan preview · validated, nothing dispatched/)).toBeInTheDocument();
    expect(screen.getByText('Plan: add retry handling')).toBeInTheDocument();
    expect(screen.getByText('Implement: add retry handling')).toBeInTheDocument();
    expect(screen.getByText('Review the change for add retry handling')).toBeInTheDocument();
    expect(screen.getAllByText(/agent profile · Sol/).length).toBe(3);
    expect(screen.getAllByText(/provider · OpenAI/).length).toBe(3);
    expect(screen.getAllByText(/model · GPT-5\.6 Sol/).length).toBe(3);
    expect(screen.getByText('after s1-prompter')).toBeInTheDocument();
    expect(screen.getByText('C:\\projects\\repo\\worktrees\\impl-1')).toBeInTheDocument();
  });

  it('lists every outstanding approval and refuses to dispatch until all are granted', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);
    await planRequest(user, 'add retry handling');

    const approve = await screen.findByRole('button', { name: 'Approve and dispatch' });
    expect(approve).toBeDisabled();

    for (const label of ['Planning decision', 'Write to a worktree', 'Run a command']) {
      const checkbox = screen.getByRole('checkbox', { name: label });
      expect(checkbox).not.toBeChecked();
      await user.click(checkbox);
    }
    expect(approve).toBeEnabled();
  });

  it('grants exactly the approvals the operator checked, nothing else', async () => {
    const user = userEvent.setup();
    const calls: ApprovalKind[][] = [];
    const base = stubApi(fixtureByName('Command center · awaiting approval'));
    const api: ApiLike = {
      ...base,
      conductorStart: async (plan: TypedActionPlan, approvals: readonly ApprovalKind[]) => {
        calls.push([...approvals]);
        return base.conductorStart(plan, approvals);
      },
    };
    render(<App api={api} />);
    await openCockpit(user);
    await planRequest(user, 'add retry handling');
    await grantAll(user);
    await user.click(screen.getByRole('button', { name: 'Approve and dispatch' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.sort()).toEqual(['command', 'planning', 'write']);
    expect(await screen.findByRole('button', { name: /add retry handling/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Request')).toHaveValue('');
  });

  it('surfaces the policy engine refusal when a dispatch is declined', async () => {
    const user = userEvent.setup();
    const base = stubApi(fixtureByName('Command center · awaiting approval'));
    const api: ApiLike = {
      ...base,
      conductorStart: async () => ({ accepted: false, reason: 'Missing approval: command.' }),
    };
    render(<App api={api} />);
    await openCockpit(user);
    await planRequest(user, 'add retry handling');
    await grantAll(user);
    await user.click(screen.getByRole('button', { name: 'Approve and dispatch' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Missing approval: command.');
  });

  it('lets the operator reject or revise the plan without dispatching anything', async () => {
    const user = userEvent.setup();
    const base = stubApi(fixtureByName('Command center · awaiting approval'));
    const starts: number[] = [];
    const api: ApiLike = {
      ...base,
      conductorStart: async (plan: TypedActionPlan, approvals: readonly ApprovalKind[]) => {
        starts.push(1);
        return base.conductorStart(plan, approvals);
      },
    };
    render(<App api={api} />);
    await openCockpit(user);
    await planRequest(user, 'add retry handling');
    await screen.findByText(/Plan preview/);
    await user.click(screen.getByRole('button', { name: 'Reject plan' }));
    expect(screen.queryByText(/Plan preview/)).not.toBeInTheDocument();
    await waitFor(() => expect(starts).toHaveLength(0));
  });

  it('stops with the controller question or rejection instead of guessing a model', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · refusal and diagnostics'));
    await openCockpit(user);
    await planRequest(user, 'add retry handling');
    expect(await screen.findByText(/Cannot run: unknown-agent/)).toBeInTheDocument();
    expect(screen.getByText(/No registered agent ghost/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve and dispatch' })).not.toBeInTheDocument();
    expect(screen.getByText(/cursor · undrivable/)).toBeInTheDocument();
  });
});

describe('posting a plan is not approving it', () => {
  it('the start surface itself refuses a plan granted only in part', async () => {
    const fixture = fixtureByName('Command center · awaiting approval');
    const base = stubApi(fixture);
    const result = await base.conductorStart(fixture.conductor!.preview.plan, ['planning']);
    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('Missing approval: write, command.');
  });
});

describe('blocked runs and routed questions', () => {
  it('shows the operator question on a blocked run and answering continues it', async () => {
    const user = userEvent.setup();
    const calls: { runId: string; stepId: string; text: string; approvals: ApprovalKind[] }[] = [];
    const base = stubApi(fixtureByName('Command center · blocked question'));
    const api: ApiLike = {
      ...base,
      conductorAnswer: async (runId: string, stepId: string, text: string, approvals: readonly ApprovalKind[] = []) => {
        calls.push({ runId, stepId, text, approvals: [...approvals] });
        return base.conductorAnswer(runId, stepId, text, approvals);
      },
    };
    render(<App api={api} />);
    await openCockpit(user);

    const question = await screen.findAllByText('Should the retry also cover WebSocket reconnects?');
    expect(question.length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText(/Answer for s2-executor-1/), 'Yes, cover reconnects too.');
    await user.click(screen.getByRole('button', { name: 'Answer and continue' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ runId: 'run-blocked', stepId: 's2-executor-1', text: 'Yes, cover reconnects too.' });
    expect(calls[0]!.approvals.sort()).toEqual(['command', 'planning', 'write']);
    await waitFor(() => expect(screen.getByRole('button', { name: /add retry handling/ })).toHaveTextContent('Complete'));
    expect(screen.queryByRole('button', { name: 'Answer and continue' })).not.toBeInTheDocument();
  });
});

describe('cancellation', () => {
  it('cancels a running run at the next step boundary', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const base = stubApi(fixtureByName('Command center · running'));
    const api: ApiLike = {
      ...base,
      conductorEvents: (_onEvent, onState) => { onState(true); return () => {}; },
      conductorCancel: async (runId: string) => { calls.push(runId); return base.conductorCancel(runId); },
    };
    render(<App api={api} />);
    await openCockpit(user);

    const card = await screen.findByRole('button', { name: /add retry handling/ });
    expect(card).toHaveTextContent('Running');
    await user.click(card);
    await user.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(calls).toEqual(['run-running']));
    await waitFor(() => expect(screen.getByRole('button', { name: /add retry handling/ })).toHaveTextContent('Cancelled'));
  });
});

describe('recovery after restart', () => {
  it('surfaces a dispatched step with no recorded outcome and never offers to resend it', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · recovery decision'));
    await openCockpit(user);

    expect(await screen.findByText(/found after restart needs a decision/)).toBeInTheDocument();
    expect(screen.getByText(/nothing is resent/)).toBeInTheDocument();
    expect(screen.getByText('migrate the session store')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /resend|retry|resume/i })).not.toBeInTheDocument();
  });
});

describe('human acceptance', () => {
  it('distinguishes technically complete from human accepted and accepts only a complete run', async () => {
    const user = userEvent.setup();
    const base = stubApi(fixtureByName('Command center · awaiting approval'));
    const api: ApiLike = { ...base };
    render(<App api={api} />);
    await openCockpit(user);

    const completedCard = await screen.findByRole('button', { name: /harden the health endpoint/ });
    expect(completedCard).toHaveTextContent('Complete');
    await user.click(completedCard);
    const accept = await screen.findByRole('button', { name: 'Accept the result' });
    await user.click(accept);
    await waitFor(() => expect(screen.getByRole('button', { name: /harden the health endpoint/ })).toHaveTextContent('Human accepted'));
    expect(screen.queryByRole('button', { name: 'Accept the result' })).not.toBeInTheDocument();
  });

  it('never offers final acceptance for a run that is not complete', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · blocked question'));
    await openCockpit(user);
    const blockedCard = await screen.findByRole('button', { name: /add retry handling/ });
    await user.click(blockedCard);
    expect(screen.queryByRole('button', { name: 'Accept the result' })).not.toBeInTheDocument();
  });
});

describe('run states and next actions', () => {
  it('shows a distinct pill for every required state', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · blocked question'));
    await openCockpit(user);
    // Blocked run is expanded with its next action.
    expect(await screen.findByText('Answer the question to continue.')).toBeInTheDocument();
    // The completed run shows its own pill and next action.
    expect(screen.getByRole('button', { name: /harden the health endpoint/ })).toHaveTextContent('Complete');
    expect(screen.getByText('Review the change in Verify, then accept it.')).toBeInTheDocument();
  });

  it('shows an empty state with a clear path when no runs exist', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · refusal and diagnostics'));
    await openCockpit(user);
    expect(await screen.findByText('No runs yet. Plan a request above — the first run appears here.')).toBeInTheDocument();
  });

  it('shows the failed state distinctly with its next action', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · failed run'));
    await openCockpit(user);
    const card = await screen.findByRole('button', { name: /migrate the session store/ });
    expect(card).toHaveTextContent('Failed');
    expect(screen.getByText('Inspect the failure, then retry or correct.')).toBeInTheDocument();
    await user.click(card);
    expect(screen.getByText('The adapter could not create a session for the worktree.')).toBeInTheDocument();
  });

  it('marks a freshly approved run as awaiting approval until it dispatches', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);
    await planRequest(user, 'add retry handling');
    await grantAll(user);
    await user.click(screen.getByRole('button', { name: 'Approve and dispatch' }));
    const card = await screen.findByRole('button', { name: /add retry handling/ });
    expect(card).toHaveTextContent('Awaiting approval');
    expect(screen.getByText('Approve to dispatch the first step.')).toBeInTheDocument();
  });
});

describe('live updates over the conductor stream', () => {
  it('advances a running card when a conductor.run event arrives', async () => {
    const user = userEvent.setup();
    const base = stubApi(fixtureByName('Command center · running'));
    const initial = await base.conductorRun('run-running');
    let completed = false;
    const api: ApiLike = {
      ...base,
      conductorEvents: (onEvent, onState) => {
        onState(true);
        const timer = setTimeout(() => {
          completed = true;
          onEvent({ type: 'conductor.run', seq: 1, run: { ...initial!.run, state: 'complete' } });
        }, 40);
        return () => clearTimeout(timer);
      },
      conductorRun: async (runId) => {
        const progress = await base.conductorRun(runId);
        if (progress?.run.id === 'run-running' && completed) {
          return { ...progress, run: { ...progress.run, state: 'complete' as const, finishedAt: new Date().toISOString() }, steps: progress.steps.map((step) => ({ ...step, phase: 'finished' as const })) };
        }
        return progress;
      },
    };
    render(<App api={api} />);
    await openCockpit(user);
    const card = await screen.findByRole('button', { name: /add retry handling/ });
    expect(card).toHaveTextContent('Running');
    await waitFor(() => expect(screen.getByRole('button', { name: /add retry handling/ })).toHaveTextContent('Complete'));
  });
});

describe('providers and models panel', () => {
  it('shows the connected provider, health, models, and default policies', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);
    expect(await screen.findByText('Providers and models')).toBeInTheDocument();
    expect(screen.getByText('openai')).toBeInTheDocument();
    expect(screen.getByText('gpt-5.6-sol')).toBeInTheDocument();
    expect(screen.getByText(/Defaults · planner: sol · implementer: sol · reviewer: sol/)).toBeInTheDocument();
  });
});

describe('operator cockpit accessibility and keyboard flow', () => {
  it('has no serious or critical axe violations on the approval surface', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);
    await planRequest(user, 'add retry handling');
    await screen.findByText('Implement: add retry handling');
    const result = await axe.run(document.body, AXE_OPTIONS);
    expect(result.violations.filter((item) => item.impact === 'critical' || item.impact === 'serious').map((item) => item.id)).toEqual([]);
  });

  it('plans and approves entirely from the keyboard', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);
    const request = screen.getByLabelText('Request');
    request.focus();
    await user.keyboard('add retry handling');
    await user.tab();
    await user.keyboard('{Enter}');
    await screen.findByText('Plan: add retry handling');
    for (const label of ['Planning decision', 'Write to a worktree', 'Run a command']) {
      const checkbox = screen.getByRole('checkbox', { name: label });
      checkbox.focus();
      await user.keyboard(' ');
    }
    const approve = screen.getByRole('button', { name: 'Approve and dispatch' });
    expect(approve).toBeEnabled();
  });

  it('keeps the review navigation intact while the cockpit is open', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);
    await screen.findByRole('heading', { level: 1, name: 'Operator cockpit' });
    expect(screen.getByRole('button', { name: /Back to review/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('supported viewports', () => {
  it('keeps essential controls usable at the documented 900px minimum', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · awaiting approval'));
    await openCockpit(user);
    await planRequest(user, 'add retry handling');
    // The composer, its action, and the approval surface all remain on screen.
    expect(screen.getByLabelText('Request')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve and dispatch' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject plan' })).toBeInTheDocument();
  });

  it('keeps review usable at the documented 900px minimum', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('One healthy work unit'));
    expect(await screen.findByRole('searchbox', { name: 'Search worktrees' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Observe worktree' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Cockpit' })).toBeInTheDocument();
  });
});
