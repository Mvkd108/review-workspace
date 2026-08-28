import { render, screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { App } from '../App';
import { stubApi } from '../harness/StubApi';
import type { Fixture } from '../fixtures/workspaces';
import type { ApiLike } from '../api';

export function renderFixture(fixture: Fixture, api?: ApiLike) {
  return render(<App api={api ?? stubApi(fixture)} />);
}

/**
 * Navigation is project-first, so the review detail is two steps in: pick the
 * project in the rail, then the branch in its worktree table. Landing on a
 * detail pane is no longer the default and tests must open it deliberately.
 */
export async function openWorktree(user: UserEvent, branch: string) {
  const row = await screen.findByRole('button', { name: branch });
  await user.click(row);
  return row;
}

/** Switches the rail to a project (or the attention lane) by its visible label. */
export async function selectLane(user: UserEvent, label: string) {
  await user.click(await screen.findByRole('button', { name: new RegExp(`^${label}`) }));
}
