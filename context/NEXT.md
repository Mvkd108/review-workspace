# Next steps

## T3 Code parity roadmap

Slice 1 (managed threads: start, follow-up, stop, Claude Code and Codex CLIs)
is done. Continue in this order; each slice keeps Git and trusted gates as the
only merge authority.

1. **Verify Codex for real.** Install and sign in to `codex`, run one plan-mode
   turn and a resumed follow-up through the host, and fix any flag or event-name
   drift in `apps/host/src/providers/codex.ts`. Acceptance: a recorded live run
   like the Claude one in `CURRENT.md`.
2. **Interactive approvals (T3 Code's Supervised mode).** Move Claude Code to
   the Claude Agent SDK (`canUseTool`) and Codex to `codex app-server` (JSON-RPC
   approval requests), as T3 Code does. Add a `supervised` runtime mode, an
   `approval-requested` thread item, and approve/decline endpoints. Acceptance:
   a pending approval blocks the turn until answered, and stopping the turn
   declines it.
3. **Team access.** The goal is personal use plus team use, so this moves up.
   Bind beyond `127.0.0.1` only behind authentication: per-user accounts or
   paired devices, session tokens, origin checks, and revocation; record who
   started each thread and who approved each gate; show who is running what.
   Acceptance: a second person on the network can sign in, see the queue, and
   start a thread, and an unauthenticated request is refused.
4. **Worktree per thread.** "New thread in a new worktree" creates a branch and
   `git worktree add` under a host-chosen directory and registers it as a work
   unit. Creation only: removing a worktree stays an explicit operator action.
5. **Git actions.** Commit, push, and open a pull request from the review
   detail, gated on merge readiness `ready` and shown with the exact commands.
6. **Checkpoints and revert per turn** (T3 Code stores hidden Git refs).
7. **Composer parity:** model picker per provider, markdown rendering,
   attachments, keyboard shortcuts and command palette.
8. **Terminal panel** (node-pty) bound to the worktree.
9. **More providers** through ACP (Cursor, OpenCode, and others).
10. **Mobile client.** Builds on the team-access authentication in step 3.
11. **Desktop shell** (Electron) bundling the host.

The project instructions (`AGENTS.md`, mirrored from the ChatGPT project) still
call the product "not an agent orchestrator". The owner should update them at
the source, since local edits to that file may be overwritten.

## Smaller follow-ups

- The GitHub repository was renamed to `Mvkd108/review-workspace` on 2026-08-22,
  matching the product identity. The remaining publication action is
  reserving the `@review-workspace` npm scope, which is an owner account action.
  Once the scope is reserved and the schema/adapter packages are published, the
  packed-install smoke should install the host tarball in a clean directory and
  run its bin, instead of invoking the built `dist/cli.js` directly.
- M8 (integration, accessibility, security, and release hardening) is
  implemented: eleven end-to-end scenarios, nine negative-security tests, axe
  scans plus keyboard-flow tests, a `pnpm smoke` step in CI, and a host build
  that excludes tests and stale assets. `WorkspaceService.stop()` now awaits an
  in-flight reconciliation before closing the store. The end-to-end suites run
  inside `pnpm test`; the smoke step runs after `pnpm build` in CI.
- Unknown GET routes fall through to the SPA shell by design (the app has no
  client-side router yet). If a router is added, keep that fallback and make the
  API path prefix explicit first so `/api/*` never serves the shell.
- Cursor has no transcript to read. If its activity matters, the only observable
  surface found so far is the VS Code SQLite database, which is undocumented and
  version-fragile. Treat it as a separate spike, not a quick addition.
- M7 (agent activity reliability, UX, and privacy) is implemented: the public
  `AgentSession` no longer carries `sourcePath` (schema is now `0.4.0-beta.0`),
  the UI renders working/stalled/idle/no-signal as four distinct states with
  advisory copy, and the reader degrades to no signal on changed or unreadable
  formats. Record the stalled-threshold behavior in real use before tuning the
  three minutes.
- First-snapshot latency is eliminated by M2: on the reference benchmark
  dataset (twenty worktrees, five with five-hundred-file diffs) a cold start
  serves the shell in about 130 ms, the first partial in about 1.6 s, and a
  fully fresh snapshot in about 4.4 s. Re-measure with `pnpm benchmark:startup`.
- The "no diff row explosion" contract target is met by M5: the Files tab
  paginates at 100 rows and per-file diffs load on demand, so a 500-file change
  never materializes hundreds of DOM rows at once.
- New UI modules should own a directory under `apps/web/src/features/` and be
  registered in `App.tsx`, extending `src/fixtures/workspaces.ts` when a new
  contract state needs a development surface. Shared styling lives in
  `src/styles/`; feature styles stay inside their feature directory.
- The queue is attention-first by default (Needs attention). Judge in real use
  whether that default or the per-view counts need tuning; the derivation lives
  in `apps/web/src/features/workspace-queue/queueMeta.ts`.
- Bulk unarchive is not exposed: the host has single-unit unarchive only. Add it
  behind the existing `setVisibilityMany` store helper if the archived view needs
  it in practice.
- Archived units are browsable via `GET /api/v1/work-units/archived`, which
  synthesizes lightweight views without Git inspection. If an archived unit later
  needs full review evidence again, restore it first — the archived view is
  intentionally read-only and cheap.
- The "Run required checks" workflow loops over approved required gates
  client-side. If a repository carries many gates, add a host batch-run endpoint
  instead of extending the loop.
- Advisory (non-required) checks render and run, but merge readiness only reflects
  required ones. Decide from usage whether advisory failures should surface in the
  review summary's attention panel.
- Check-state and readiness derivations live in
  `apps/web/src/features/gates/gateStatus.ts`; future UI surfaces (diff gate
  badges, approval summaries) should reuse them rather than re-derive states.
