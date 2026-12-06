# 2026-09-27 — Route outcome/cost linkage

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Launch-pack item 5 / planned-work item 6, the remaining ledger gap: a route
proposal can now be linked to the plan and run that implement it, and the real
human outcome is written back to the ledger. `recordRouteOutcome` existed but
was dead code; nothing carried a `recordId` into a plan.

## What changed

- **Domain.** `StructuredPlan` gains optional `routeRecordId`.
  `buildFrameworkPlan` accepts `routeRecordId` and stamps it on the built plan.
  It is deliberately **outside `computePlanFingerprint`**: route provenance is
  not execution semantics, so routing metadata can never change what the
  operator approved. A test asserts the fingerprint is identical with and
  without a route id.
- **Wire.** `StructuredPlanWire` and `BuildFrameworkPlanRequestWire` gain an
  optional `routeRecordId`, so the link survives the plan save and the build
  request.
- **Server.** The framework build handler passes `routeRecordId` through. The
  acceptance handler, after saving a decision, loads the plan; if it carries a
  route id it calls `store.recordRouteOutcome(recordId, accepted|rejected, {
  agentCalls, latencyMs })`. This is **best-effort**: a missing link or a failed
  update is logged and never undoes or blocks a decision the operator already
  made. Token usage is not tracked yet, so `tokens` stays unknown rather than
  guessed.
- **Web.** `PlanWire` gains `routeRecordId`. The Frameworks tab can **Build plan
  from this route** directly from a suggestion, passing the `recordId`; the
  recent-routes list now shows the recorded outcome, agent-call count, and
  latency.

## Verification

- product-domain `frameworkRouting.test.ts` — 6 passed, including route id on
  the built plan and fingerprint invariance.
- Server `productHttp.integration.test.ts` — 3 passed. The browser-checks case
  now also saves a framework, routes a `quick-edit`, builds a plan with the
  returned `recordId`, rejects it, and asserts the ledger row reads
  `outcome: "rejected"` with `agentCalls: 2`. A separate assertion proves the
  route id survives the framework build over HTTP.
- product-store `wireRoundTrip.test.ts` 5 passed; typecheck exit 0 for
  product-domain, product-store, server, and web; targeted lint 0 errors;
  `vp fmt` applied.

## Limits left open

- **Only human acceptance/rejection records an outcome.** A run that fails or is
  cancelled before any acceptance records nothing; the row stays `outcome`
  null. Recording failed/cancelled at run terminalization needs the run to carry
  the route id and is a deliberate follow-up.
- **Tokens are unknown.** Only dispatched calls (step count) and elapsed time
  are recorded; whole-task cost against a manual baseline still needs usage
  tracking.
- Per-project memory index and the opt-in Laya learned router remain (both gated
  on labelled real runs).

## First recommended action next session

Record `failed`/`cancelled` outcomes when a linked run reaches a terminal state,
or browser-verify the one Direct and one Manual-parity runs and add screenshot
artifact persistence (the browser-check runner's open items).
