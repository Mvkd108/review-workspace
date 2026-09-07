import { describe, expect, it } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AgentEntry, RunRecord } from '@review-workspace/conductor-schema';
import { App } from '../App';
import type { ApiLike, ConductorDiagnosticsEntry } from '../api';
import { fixtureByName } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';
import { renderFixture } from './helpers';

/**
 * Regression coverage for the empty-state release-gate flake.
 *
 * Root cause: `RunList` was defined inside `CommandCenter`'s render body, so
 * every CommandCenter re-render (the conductor probe, the run fetch, the
 * supporting panels, the live-connection flag all settle asynchronously after
 * the operator opens the cockpit) created a NEW `RunList` component type.
 * React then tore the whole run-timeline subtree down and remounted it,
 * replacing the "No runs yet" node on each settle. A reference captured the
 * instant the empty state appeared could be detached before the next
 * assertion, so `expect(element).toBeInTheDocument()` intermittently failed
 * under load. These tests pin the corrected lifecycle: the empty-state node is
 * stable, loading precedes the empty state, subscriptions clean up on unmount,
 * and no state leaks between stubs/tests.
 */

async function openCockpit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Cockpit' }));
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('command center lifecycle', () => {
  it('keeps the empty-state element connected across the post-loading settle', async () => {
    // The run fetch is deferred so the empty state can be observed first and a
    // CommandCenter re-render can then be forced deterministically AFTER the
    // reference is captured — the exact window in which the old inline RunList
    // left the captured node detached.
    const runs = deferred<RunRecord[]>();
    const base = stubApi(fixtureByName('Command center · refusal and diagnostics'));
    const api: ApiLike = {
      ...base,
      conductorRuns: () => runs.promise,
    };
    const user = userEvent.setup();
    render(<App api={api} />);
    await openCockpit(user);

    // The empty state appears the moment the conductor probe answers.
    const empty = await screen.findByText('No runs yet. Plan a request above — the first run appears here.');
    expect(empty).toBeInTheDocument();

    // Force the run fetch to settle now: this produces a fresh CommandCenter
    // render after the reference was captured.
    await act(async () => {
      runs.resolve([]);
    });
    expect(empty).toBeInTheDocument();
    expect(empty.isConnected).toBe(true);

    // Let every other post-available update settle too (supporting panels,
    // live-connection flag) and re-check the SAME node is still connected.
    await screen.findByText('Providers and models');
    await waitFor(() => expect(screen.getByText('Recent runs')).toBeInTheDocument());
    await act(async () => {});
    expect(empty).toBeInTheDocument();
    expect(empty.isConnected).toBe(true);
  });

  it('shows the loading state first and the empty state only after the conductor answers', async () => {
    const agents = deferred<AgentEntry[]>();
    const diagnostics = deferred<ConductorDiagnosticsEntry[]>();
    const base = stubApi(fixtureByName('Command center · refusal and diagnostics'));
    const api: ApiLike = {
      ...base,
      conductorAgents: () => agents.promise,
      conductorDiagnostics: () => diagnostics.promise,
    };
    const user = userEvent.setup();
    render(<App api={api} />);
    await openCockpit(user);

    // While the probe is pending the cockpit must not claim the conductor is up.
    expect(screen.getByText('Contacting the conductor…')).toBeInTheDocument();
    expect(screen.queryByText(/No runs yet/)).not.toBeInTheDocument();

    // The conductor answers with zero agents; the empty state must appear and
    // the loading state must be gone.
    await act(async () => {
      agents.resolve([]);
      diagnostics.resolve([]);
    });
    expect(await screen.findByText('No runs yet. Plan a request above — the first run appears here.')).toBeInTheDocument();
    expect(screen.queryByText('Contacting the conductor…')).not.toBeInTheDocument();
  });

  it('cleans up the conductor event subscription and its pending timer on unmount', async () => {
    let cleaned = false;
    let fired = false;
    const base = stubApi(fixtureByName('Command center · running'));
    const progress = await base.conductorRun('run-running');
    const api: ApiLike = {
      ...base,
      conductorEvents: (onEvent, onState) => {
        onState(true);
        const id = window.setTimeout(() => {
          fired = true;
          onEvent({ type: 'conductor.run', seq: 1, run: progress!.run });
        }, 500);
        return () => { cleaned = true; clearTimeout(id); };
      },
    };
    const user = userEvent.setup();
    const view = render(<App api={api} />);
    await openCockpit(user);
    await screen.findByRole('button', { name: /add retry handling/ });

    view.unmount();

    expect(cleaned).toBe(true);
    // The pending timer must have been cleared by the unmount cleanup: had it
    // survived, it would have fired against the unmounted component.
    await new Promise((resolve) => setTimeout(resolve, 650));
    expect(fired).toBe(false);
  });

  it('starts every test from a clean fixture copy: a run added in one stub never leaks into the next', async () => {
    const first = stubApi(fixtureByName('Command center · awaiting approval'));
    const start = await first.conductorStartFromRequest('add retry handling', [], ['planning', 'write', 'command']);
    expect(start.accepted).toBe(true);

    // A fresh stub of the same fixture must not see the run the first stub added.
    const second = stubApi(fixtureByName('Command center · awaiting approval'));
    const runs = await second.conductorRuns();
    expect(runs.some((run) => run.id === start.runId)).toBe(false);
    expect(runs.map((run) => run.id)).toEqual(['run-complete']);
  });

  it('reports zero runs as an empty state deterministically', async () => {
    const user = userEvent.setup();
    renderFixture(fixtureByName('Command center · refusal and diagnostics'));
    await openCockpit(user);
    await act(async () => {});
    expect(await screen.findByText('No runs yet. Plan a request above — the first run appears here.')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /add retry handling/ })).toHaveLength(0);
  });
});
