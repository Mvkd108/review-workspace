# 2026-09-27 — Route terminal outcomes (failed/cancelled)

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Completes the route outcome/cost linkage from
`sessions/2026-09-27-route-outcome-link.md`, which recorded only human
acceptance/rejection. A linked run that fails or is cancelled now writes its
outcome to the deterministic route ledger.

## What changed

- **Store.** `ProductStore.recordRouteOutcomeIfUnset` updates a route's outcome
  only when it has none (`WHERE ... AND outcome IS NULL`), so an
  acceptance/rejection always wins over an earlier failure and a later
  provisional write cannot undo a human decision.
- **ProductRun.** `terminalizeRun` now calls `recordRouteTerminalOutcome` for
  terminal `failed`/`cancelled` only. It loads the plan, reads
  `routeRecordId`, and writes a **provisional** outcome with `agentCalls` = the
  number of dispatched runs for the plan and `latencyMs` from the run's
  `createdAt` to the terminal time. It is best-effort: a missing link or a failed
  ledger write is swallowed and never derails terminalization. Completed runs do
  not write a route outcome; their acceptance/rejection does.
- **Test fix.** Restored the `ProductStore route ledger` test block, which an
  earlier edit in this session had accidentally replaced with the browser-check
  block. The block is back alongside a new `recordRouteOutcomeIfUnset` case.

## Verification

- product-store — **105 passed** (up from 102), including "a failed linked run
  records the route outcome in the ledger" (`outcome: failed`, `agentCalls: 1`)
  and "a provisional outcome never overwrites an existing one" (failed →
  accepted → a later cancelled is ignored).
- Server `productHttp.integration.test.ts` — 3 passed (unchanged; the
  acceptance/rejection link still holds).
- Typecheck exit 0 for product-store and server; targeted lint 0 errors; `fmt`
  clean on the changed files.

## Limits left open

- The provisional outcome is written on the first failing/cancelled step of a
  linked plan, not on the plan as a whole. A correction run that later succeeds
  and is accepted overwrites it; a task that fails on one step but is never
  accepted stays `failed`. That is the honest reading of what the ledger knows.
- Tokens remain unknown (only calls and latency are recorded).
- Per-project memory index and the opt-in Laya learned router remain.

## First recommended action next session

Either start per-run usage/token capture (the prerequisite for real whole-task
cost and a spend ceiling), or browser-verify one Direct and one Manual-parity run
and persist a bounded screenshot artifact for the browser-check runner.
