# 2026-12-06 — commit, lint, consolidation

## Findings

- The Nov 18 upstream update was applied but never recorded here. It moved
  the successor to upstream T3 Code `v0.1.10` (`7d32075e37`), built, passed
  focused tests and backed up the app database. Its snapshot tree is
  `refs/review-workspace/integrations/20261118-stable-tree` = upstream plus 246
  custom files. Working-tree drift from it was Windows-only (lost executable
  bits, `HostProcess.ts` case) plus the launcher and a `0.1.10` version bump.
- GitHub `Mvkd108/review-workspace` `main` gained 14 commits on Dec 1–5 from
  cloud sessions (original app, 0.5.0 → 0.10.0: orchestrator, Mission
  control, desktop installers; Claude Code and Codex only). Not on this
  machine. Local `main` here diverged from it; not force-pushed.

## Decisions (owner)

- The T3 fork is the product. GitHub v0.10.0 stays on GitHub as reference.
- Fix upstream's newer lint rules in custom code before committing, rather
  than bypassing the hook.
- One folder: the fork becomes `C:\Users\madha\projects\review-workspace`,
  with this `context/` moved into it.
- Next: a full UI revamp in the "Living map" direction (zoomable map of
  projects → branch lanes → runs → diffs; orchestrator command bar; items
  needing the operator rise to the front). Built as a custom layer and theme,
  not by rewriting upstream screens, so upstream merges stay cheap.

## Work done in the successor

- ~420 lint errors in the 249 custom files fixed (four parallel agents, then
  integrated): comments removed, `Effect.fn`, React Compiler-safe hooks,
  reasoned disables only where an effect syncs external state. Two web tests
  moved to the browser project. One assertion weakened (full worktree path is
  now in a tooltip; see ADR follow-ups).
- Decisions from deleted comments recorded in
  `docs/adr/0001-review-workspace-invariants.md` in the successor.
- `.repos/` and `.agents/` taken from upstream; the stale local copies are in
  `refs/review-workspace/backups/20261206-before-commit`.
- Design skills installed user-wide: Impeccable (instructions only, no
  launcher binary) and Emil Kowalski's web skills; shadcn MCP registered for
  the successor folder (first connect timed out).

## Known issues

- `knip` fails locally on three `apps/mobile` dependencies from upstream;
  upstream CI passes the same commit on Linux.
- `scripts/build-desktop-artifact.test.ts`: 17 failures existed before this
  session.

## First action next session

Open the consolidated `review-workspace` folder, confirm the desktop app
launches and renders, then start the Living map prototype.
