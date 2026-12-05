# Session handoff — 2026-12-05 (auto-attack and housekeeping)

## Outcome

The owner asked for the auto-attack and cleanup work. Shipped as schema
0.10.0:

- A task moving to review starts a cross-provider adversary by itself, once per
  diff, after the builder's turn ends, within the agent limit, and up to a
  per-project number of automatic rounds (switch and limit in the project
  header).
- Housekeeping removes old adversary and idle mutation/probe checkouts, scratch
  of unregistered or long-archived changes, checkpoints past 300 per change, and
  orphaned run files — every 6 hours or from Settings → Clean up now, with a
  preview. Registered worktrees and symlink targets are never touched.

## Files

Host: `housekeeping.ts` (new), `proof-service.ts` (autoAttack, drainAttacks),
`board.ts` (onTaskStatus, cleanSettings), `store.ts` (migration 8, host state,
deleteCheckpoints), `workspace-service.ts`, `server.ts`,
`autonomy.integration.test.ts`. Schema: `ProjectSettings`,
`AdversaryRound.trigger`, `Housekeeping*`, JSON Schema, OpenAPI. Web: `api.ts`,
`StubApi.ts`, `MissionControl.tsx` (AutoAttackSwitch), `ViewStudio.tsx`
(HousekeepingPanel), `App.tsx` (Settings dialog), `ProofPanel.tsx`,
`test/autonomy.test.tsx`.

## Verification

Host 133, web 115, schema 12 tests pass; typecheck, build, smoke, and the strict context check pass. Checked the project header switch and the Settings dialog in the real app (dark theme). Migration 8 guards its column add so the
migrate-in-place integration test (which replays migrations) passes. A
checkpoint-count flake (capture finishes just after a thread goes idle) was
fixed by waiting in the test.

## Not verified

Real Claude Code and Codex CLIs, as before; only the stand-ins ran.
