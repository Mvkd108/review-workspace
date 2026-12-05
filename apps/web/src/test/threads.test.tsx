import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ApiLike } from '../api';
import { ApiContext } from '../components/ApiContext';
import { buildView, snapshot } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';
import { ThreadPanel } from '../features/threads/ThreadPanel';

function renderPanel(overrides: Partial<ApiLike> = {}) {
  const view = buildView({ id: 'unit-threads' });
  const api: ApiLike = { ...stubApi({ name: 'threads', description: '', snapshot: snapshot([view]) }), ...overrides };
  render(<ApiContext.Provider value={api}><ThreadPanel view={view} /></ApiContext.Provider>);
  return { view, api };
}

describe('Managed threads panel', () => {
  it('starts a thread with the chosen agent and permission mode, then shows the live transcript', async () => {
    const user = userEvent.setup();
    const calls: unknown[] = [];
    const base = stubApi({ name: 'threads', description: '', snapshot: snapshot([buildView({ id: 'unit-threads' })]) });
    renderPanel({ createThread: async (id, input) => { calls.push(input); return base.createThread(id, input); }, threadEvents: base.threadEvents, threads: base.threads });

    expect(screen.getByText(/No threads yet/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Message'), 'Fix the flaky retry test');
    await user.selectOptions(screen.getByLabelText('Agent'), 'codex');
    await user.selectOptions(screen.getByLabelText('Permissions'), 'plan');
    await user.click(screen.getByRole('button', { name: 'Start thread' }));

    expect(calls).toEqual([{ provider: 'codex', prompt: 'Fix the flaky retry test', runtimeMode: 'plan' }]);
    expect(await screen.findByText('Simulated reply to: Fix the flaky retry test')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fix the flaky retry test' })).toBeInTheDocument();
    expect(screen.getByText(/Turn completed/)).toBeInTheDocument();
    const list = screen.getByRole('complementary', { name: 'Threads' });
    expect(within(list).getByText('Fix the flaky retry test')).toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toHaveValue('');
  });

  it('sends follow-ups to the selected thread and offers no agent picker for it', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.type(screen.getByLabelText('Message'), 'First');
    await user.click(screen.getByRole('button', { name: 'Start thread' }));
    await screen.findByText('Simulated reply to: First');
    expect(screen.queryByLabelText('Agent')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Message'), 'Second');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Simulated reply to: Second')).toBeInTheDocument();
  });

  it('warns before full access and surfaces host errors such as a busy worktree', async () => {
    const user = userEvent.setup();
    renderPanel({ createThread: async () => { throw new Error('An agent turn is already running in this worktree.'); } });
    await user.selectOptions(screen.getByLabelText('Permissions'), 'full-access');
    expect(screen.getByText(/without any prompt/)).toHaveClass('warn');
    await user.type(screen.getByLabelText('Message'), 'Go');
    await user.click(screen.getByRole('button', { name: 'Start thread' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already running');
  });

  it('pairs tool calls with their output and shows a stop control while running', async () => {
    const user = userEvent.setup();
    const now = new Date().toISOString();
    const thread = { id: 't1', workUnitId: 'unit-threads', role: 'worker' as const, provider: 'claude-code' as const, runtimeMode: 'auto' as const, title: 'Run tests', status: 'running' as const, createdAt: now, updatedAt: now };
    let stopped = false;
    renderPanel({
      threads: async () => [thread],
      stopThread: async () => { stopped = true; return { ...thread, status: 'idle' }; },
      threadEvents: (_id, _after, onEvent) => {
        onEvent({ type: 'thread.updated', thread });
        onEvent({ type: 'thread.event', event: { threadId: 't1', seq: 1, turnId: 'a', at: now, item: { kind: 'tool-call', toolCallId: 'c', name: 'Bash', summary: 'pnpm test' } } });
        onEvent({ type: 'thread.event', event: { threadId: 't1', seq: 2, turnId: 'a', at: now, item: { kind: 'tool-result', toolCallId: 'c', output: '3 failed', isError: true } } });
        onEvent({ type: 'thread.event', event: { threadId: 't1', seq: 2, turnId: 'a', at: now, item: { kind: 'notice', text: 'duplicate must be dropped' } } });
        return () => {};
      },
    });
    await user.click(await screen.findByRole('button', { name: /Run tests/ }));
    expect(await screen.findByText('pnpm test')).toBeInTheDocument();
    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.getByText('3 failed')).toBeInTheDocument();
    expect(screen.queryByText('duplicate must be dropped')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Agent is working');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(stopped).toBe(true));
  });
});
