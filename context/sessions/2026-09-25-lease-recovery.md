# Explicit recovery for a held worktree lease — 2026-09-25

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

This is the core-run slice of `docs/oss-reuse-launch-pack.md` item 2. It closes
the deferred decision recorded in `NEXT.md`: **a stuck run previously blocked its
worktree permanently.**

## The defect

`ProductRun.cancelRun` records a `cancel-requested` warning and asks the harness
to interrupt, then relies on the provider to acknowledge. A provider that never
acknowledges leaves the run `running` and its writer lease held forever. The
only prior way to release the lease was to restart the daemon with the
provider resident; `decideRecovery` refuses any run that is not already
`needs-recovery-decision`. `NEXT.md` recorded the policy choice as deliberately
not taken.

## The decision

Per the launch pack ("an explicit operator recovery path for a silent provider
that cannot double-send a step and cannot silently release a live writer"), the
operator can now force-terminate a non-terminal run:

- Sends **nothing** to the provider, so it can never double-send a step.
- Requires an explicit reason and an explicit acknowledgement that the provider
  session may still be live, so a live writer is never released silently.
- Records a `recovery-decision` event and a `warning` event before releasing the
  lease and marking the dispatch outcome, so the action is auditable.
- Is refused once the run is already terminal.

## Files changed

- `packages/product-store/src/ProductRun.ts` — `ForceTerminateRunInput`, three
  error kinds, and the `forceTerminateRun` service member.
- `packages/product-store/src/ProductRunLive.ts` — the implementation and the
  `FORCE_TERMINATE_MESSAGE` marker.
- `packages/product-store/src/http.ts` — `ForceTerminateRequestWire` and the
  `POST /api/product/runs/:planId/:stepId/force-terminate` endpoint
  (`EnvironmentAuthenticatedAuth`).
- `apps/server/src/product/http.ts` — handler and error mapping
  (`run-already-terminal` → 409; missing acknowledgement/reason → 400).
- `apps/web/src/features/workspace/productApi.ts` — `forceTerminateRun`.
- `apps/web/src/features/workspace/workspacePanels.tsx` — an accessible
  `ForceTerminateControl` in `RunPanel` for `dispatching`/`accepted`/`running`/
  blocked states; the action stays disabled until a reason is entered and the
  acknowledgement checkbox is ticked. Absent unless `onForceTerminate` is wired.
- `apps/web/src/features/workspace/WorkspacePage.tsx` — the handler.
- Tests: `ProductRun.test.ts` (5 cases), `productHttp.integration.test.ts`
  (HTTP path, acknowledgement refusal, lease release), `productApi.test.ts`,
  `WorkspacePage.test.tsx`.

## Verification

- `vp test run src/ProductRun.test.ts` (product-store) — 39 passed.
- `vp test run integration/productHttp.integration.test.ts` — 2 passed.
- `vp test run src/features/workspace/productApi.test.ts
  src/features/workspace/WorkspacePage.test.tsx` — 19 passed.
- `vp run --filter @review-workspace-next/product-store typecheck`,
  `--filter t3 typecheck`, `--filter @t3tools/web typecheck` — all exit 0.
- `vp lint` on the seven changed source files — 0 errors.
- `vp fmt --check` — clean.

## Still open in this slice

- The Codex dispatch stall was **not** reproduced against a live provider in this
  session. `NEXT.md` already diagnoses it as the operator's
  `~/.codex/config.toml:8` (`service_tier = "default"`), which the product may
  not edit. A live reproduction needs either that line corrected or the server
  started with `T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"`.
- The held lease can now be broken from the GUI, but the `stalled` attention
  item does not yet deep-link to the force-terminate control.
- `/workspace` provider/model settings and the framework-builder surface remain
  unfinished (launch-pack item 2 tail and item 3).

## First recommended action next session

Reproduce the Codex stall with an isolated `--home-dir` and the launch-args
override; if it still stalls, record the first missing event between
`message-accepted` and provider thread creation. Then build the framework
builder and provider/model settings surfaces.
