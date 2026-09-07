# Session handoff — 2026-09-06, command center in the web app

## What was done

The largest remaining stage-1 item: the conductor interface in `apps/web`.
A command center now sits behind a topbar toggle beside the review layout —
composed, not woven in — with a command timeline, immediate plan preview and
approval, live run cards, routed operator questions, cancellation, and
restart-recovery surfacing.

## Files

- `apps/web/src/api.ts` — conductor surface on `ApiLike`: agents, diagnostics,
  frameworks, preview, start, runs, run, answer, cancel, recovery, and an SSE
  stream. `ConductorUnavailableError` is thrown when the surface is absent, and
  absence is detected by body shape (JSON 404 or SPA shell), not status alone.
- `apps/web/src/features/command-center/` — `CommandCenter.tsx` (composer,
  preview, approvals, diagnostics strip, recovery callout, runs timeline),
  `RunCard.tsx` (steps, phases, bounded session ids, question answer, cancel),
  `planModel.ts` (labels, phase/role/approval derivations, `requiredApprovalsFor`,
  `operatorQuestion`), `command-center.css`.
- `apps/web/src/fixtures/conductor.ts` — five conductor fixtures (awaiting
  approval, blocked question, running with a live simulation, recovery decision,
  refusal and diagnostics), merged into the harness `fixtures` list by
  `fixtures/workspaces.ts`.
- `apps/web/src/harness/StubApi.ts` — conductor methods over the fixture, each
  stub starting from its own deep copy so one test's answer/cancel/start never
  leaks into the next through the module-level fixture.
- `apps/web/src/App.tsx` — topbar toggle between review and command center.
- Root `package.json` — `build` now chains the conductor packages; `pretest`
  builds `conductor-core` so host tests resolve its runtime entry fresh.
- Tests: `planModel.test.ts`, `command-center.test.tsx`, `api.test.ts`.

## Checks run

Baseline (green before work): typecheck, test (conductor-core 87, web 94,
host 100), build, smoke, strict context check.

After: typecheck green; web tests 124 (was 94); full `pnpm test` green
(conductor-core 87, web 124, host 100); build green; smoke green; strict
context check green. Local integration against the built host with `--conductor`
returns `[]` for agents/frameworks/diagnostics, an empty recovery, a healthy
workspace snapshot, and the SPA; without the flag the conductor routes answer
the SPA shell, which the web now reads as "conductor not enabled".

## Verification gap to watch

`pnpm test` (full parallel run) intermittently flakes one host test on this
machine — `workspace-incremental.test.ts` "reinspects only the worktree that
changed on a filesystem event" (a fixed 1.5 s watcher window that misses under
load) and, once, an `EBUSY` SQLite unlink in `store.test.ts`. Both pass
repeatedly standalone and the whole host suite passes 100/100 in isolation.
No host file was touched. The flake is pre-existing and environmental, not a
regression from this slice.

## First recommended action for the next session

Start Stage 2: the Codex adapter via `codex app-server` with generated
TypeScript bindings. The command center is the surface it will feed; the host
API and the web surface are now both real enough to build against. Before that,
or in parallel, decide the ambiguous-step restart policy (ask the agent's
session vs ask the operator) — the command center already surfaces it without
a resend path, per the invariant.
