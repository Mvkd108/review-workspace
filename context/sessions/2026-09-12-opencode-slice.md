# OpenCode real-provider vertical slice — 2026-09-12

Owner: continuation of `codex/t3-foundation` (implementation) and
`codex/t3-continuation-context` (context).

## Outcome

**Checkpoint 1 (real-provider vertical slice) is COMPLETE via OpenCode.**
A real opencode agent completed a full product-path run: coordinator proposal →
approval by fingerprint → implementer dispatch → edit permissions answered →
real git change → verified diff → acceptance gate allowed → acceptance
recorded.

## Provider enablement and server topology

The Claude/Codex provider blocks were worked around by enabling **OpenCode** as
the primary provider path:

- T3 settings written to `t3home/userdata/settings.json`:
  `{"providers":{"opencode":{"enabled":true,"serverUrl":"http://127.0.0.1:41902","serverPassword":"<rotated>"}}}`
  (sparse JSON watched by the server). The original password was later treated
  as compromised and rotated into the `OPENCODE_SERVER_PASSWORD` environment
  variable (see `2026-09-13-phase1-recovery-credentials.md`); the setting field
  is now empty and the env var is the credential source.
- A **persistent external opencode server** runs on `127.0.0.1:41902` via the
  scheduled task `t3-oc-server` (wrapper `oc-server.cmd`, log `oc-server.log`).
  Password auth is HTTP Basic `opencode:<password>` — the SDK client
  (`createOpenCodeSdkClient`) sends `Authorization: Basic base64(opencode:<password>)`.
- Working model (CLI-verified): `fireworks-ai/accounts/fireworks/models/deepseek-v4p1-flash`.
  Auth: `~/.local/share/opencode/auth.json` has valid `fireworks-ai` creds;
  `opencode/claude-*` models fail with "Invalid API key".
- Root cause of earlier implementer stalls: T3's OpenCodeAdapter spawns a
  **per-session** opencode server bound to the session scope that dies; the
  external `serverUrl` config makes `connectToOpenCodeServer` return `external:
  true` and never spawn.

## Root-cause fix (commit `27ac8f894`)

Coordinator-proposed plans built step targets without `projectId`
(`proposalToStructuredPlan`), so run dispatch called `harness.createSession`
with an undefined project and T3Harness rejected it as `invalid-input`. The
durable-dispatch path (PipelineScheduler `recordDispatchFailure`) saw the
existing run and returned without updating it, leaving the run stuck in
`dispatching` with a held writer lease forever.

Fix: `proposalToStructuredPlan` now takes the conversation's `projectId` and
pins it on every step target, matching the framework-routing path
(`frameworkRouting.ts`). `CoordinatorLive` passes `conversation.projectId`.
The run then binds its T3 session to the project workspace.

## Live run record

Plan `plan-conv-oc4-20260911193532-1`, one step (`step-1-implement`),
model `fireworks-ai/accounts/fireworks/models/deepseek-v4p1-flash`:

1. Coordinator produced a real structured proposal (`awaiting-approval`).
2. Draft plan approved by fingerprint `7324f059…a9e72`.
3. Implementer dispatched; run progressed `dispatching → running →
   blocked-on-permission`.
4. Two edit permissions answered (`acceptForSession`): `edit\nmain.py` and
   `edit\nREADME.md`.
5. Provider edited `main.py` (added `multiply(a, b)`) and `README.md`
   (documented it).
6. Run `completed`; event trail: session-created, message-accepted, tool
   reads/edits, two permission-requests, assistant "Done.", completed.
7. Verify: diff fingerprint `9a6ce27aa0ca7eb05216752cd7de317b9a5832cd72554dc6291e26f99edee8f1`,
   changed files `README.md,main.py`.
8. Acceptance gate: `allowed=True`.
9. Acceptance recorded (`POST /api/product/acceptance`).

## Tests

- product-domain `coordinatorProposal.test.ts`: 9/9 (updated call sites to the
  new `projectId` parameter; asserts `target.projectId`).
- product-store `ProductRun.test.ts` + `PipelineScheduler.test.ts`: green.
- product-domain + product-store suites: 15 files / 160 tests green.
- Typecheck (`tsgo --noEmit`) for both packages: green (pre-existing
  suggestions only).

## Slice script

`run-slice-opencode.ps1` (in the disposable slice dir) is now self-contained:
it answers run `permission-request` events during the pipeline loop
(`acceptForSession`). Note: on a stuck-`dispatching` run from a prior failed
attempt, release stale leases in the slice DB manually
(`UPDATE review_leases SET released_at = <now> WHERE released_at IS NULL`)
before re-running, and restart the T3 server (schtasks `t3-review-slice`) so
new code is live.

## Honest caveats

- This is a single real run on one model via OpenCode. It proves the full
  vertical path (dispatch → provider → permission → git → verify → gate →
  accept). Fan-out with real providers, restart-with-real-provider, and
  multi-provider scenarios remain (NEXT.md).
- Runs stuck in `dispatching` after a `createSession` failure keep their lease
  by design (restart-window retry); the fix removes the structural cause.
- The final report's classification should be updated from PARTIAL to reflect
  that the real-provider vertical slice gate is now met.
