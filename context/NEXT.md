# Next steps

## Roadmap

Done: managed threads, projects and tasks with a worktree per task, the shared
board over MCP, the orchestrator with sub-agent swarms, supervised approvals for
Claude Code, mission control, team access, and the review layer — the Lens,
Replay, comments to agents, and the living map with a collision radar.

Views follow-ups, after real use:
- Try designer refinement with the real Claude Code and Codex CLIs (verified
  here only with the stand-ins); tune the designer preamble from what they do.
- Widen the composer's vocabulary from the prompts people actually type.
- Drag-and-drop arrangement; per-widget refresh rates; more widgets (gate
  runs, approvals, cost/turn budgets) as people ask for them.
- Diff fixtures and Lens colours in dark mode still use light-tuned tints.

Governing intent follow-ups, after real use:
- Run the whole loop with real Claude Code and Codex: orchestrator proposes
  contracts, a person approves, builders work, a Codex adversary attacks Claude
  work and the reverse. Record false flags and broken stand-in assumptions.
- Language-aware mutation operators (via tree-sitter) so fewer mutants fail to
  compile; parallel mutant runs in several scratch checkouts.
- Watch auto-attack on real work: is three rounds the right default, and
  should a break automatically hand the task back to in-progress?

Review-layer follow-ups, after real use:
- Tune detector precision from real agent diffs; record false positives here.
- Codex provenance at text level once it runs through `codex app-server`.
- A cross-project "review inbox" ordering every Lens by read-first lines.
- Housekeeping keeps checkpoints by count; consider thinning old ones (keep
  one per hour after a week) once real worktrees show how fast they grow.

1. **Run it for real on your machine.** Start the host, create a project, and
   give the orchestrator a small goal with Claude Code. Confirm the agents list
   the `workspace` tools, post to the board, and that a supervised agent's
   approval appears in Needs you. This could not be checked in the cloud build
   environment (its Claude Code loads no extra MCP servers). Then do the same
   with Codex, which has never run against a real binary here.
2. **Codex through `codex app-server`.** Gives Codex supervised approvals and
   streaming.
3. **Git actions from mission control.** Commit, push, and open a pull request
   for a task's branch, gated on merge readiness `ready`, showing exact commands.
4. **Trusted checks after each turn.** Run a project's required gates
   automatically when a worker's turn ends, and show the result on the task card.
5. **Per-turn checkpoints and revert** (hidden Git refs).
6. **Notifications.** Desktop or phone push when something lands in Needs you.
7. **Composer parity:** model picker per provider, markdown rendering,
   attachments, keyboard shortcuts.
8. **More providers** through ACP (Cursor, OpenCode, and others).
9. **Terminal panel** bound to a task worktree.
10. **Mobile client**, on top of team access. The desktop app exists; next for
    it: run the GitHub workflow and try the macOS and Windows installers,
    Apple/Microsoft signing (needs certificates as repository secrets), and
    auto-update (electron-updater against GitHub releases).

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
- The "no diff row explosion" target is met by M5: the Files tab
  paginates at 100 rows and per-file diffs load on demand, so a 500-file change
  never materializes hundreds of DOM rows at once.
- New UI modules should own a directory under `apps/web/src/features/` and be
  registered in `App.tsx`, extending `src/fixtures/workspaces.ts` when a new
  state needs a development surface. Shared styling lives in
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
