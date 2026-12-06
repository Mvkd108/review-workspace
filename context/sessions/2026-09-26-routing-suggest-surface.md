# 2026-09-26 — Deterministic routing made reachable

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Completes the operator-facing half of the deterministic router (September 26
plan item 5 / launch-pack item 6): the pure baseline now has an endpoint and a
GUI control, so it is no longer an unused export.

## What changed

- **Framework preset identity.** `FrameworkDefinition` gains an optional
  `presetId`, set by each preset factory, and `FrameworkDefinitionWire` carries
  it. This is what lets routing prefer a tier per task type instead of only
  counting calls.
- **Routing endpoint.** `POST /api/product/routing/suggest`
  (`RouteSuggestRequestWire`: `taskType`, optional `frameworkId`, optional
  `maxAgentCalls`) builds the registered framework set with
  `expectedFrameworkCalls` and calls `routeTask`. Explicit operator choice wins;
  a named-but-missing framework is a `no-route` refusal; a budget filters tiers.
- **GUI.** The Frameworks tab gains a **Suggest a route** control (task-type
  select + Suggest) that shows the chosen framework, preset, call count, and
  reason — or the refusal — plus the ranked candidate list (frameworks over
  budget rank last). `productApi.suggestRoute` added.
- **Transparency.** `rankFrameworkCandidates` and `explainRoute` return the
  ordered candidates behind the decision; the endpoint returns
  `{ decision, candidates }`.
- The saved-framework list shows each framework's preset tier badge
  (`FrameworkWire.presetId`).

## Verification

- Server `productHttp.integration.test.ts` — 2 passed: a saved Direct preset is
  routed to for `quick-edit`.
- Web workspace — 34 passed, incl. the routing endpoint transport test and the
  "Suggest a route" surface.
- Product-domain — 110 passed. Typecheck exit 0 for product-domain,
  product-store, `t3`, web. Lint 0 errors; fmt clean.

## Not done / next

- No durable `RouteRecord` ledger yet; the endpoint returns a decision, it does
  not persist it. That belongs with real runs (outcome and cost to fill it).
- The per-project memory index and the opt-in Laya learned router remain gated
  on labelled real runs.
- The browser-check runner over the Playwright preview surface is still the next
  large buildable item.
