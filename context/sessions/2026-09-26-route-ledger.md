# 2026-09-26 — Durable routing ledger

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

The deterministic router now records every proposal with its reason (September
26 plan item 5 tail; launch-pack item 6, "log each proposed route with its
reason"). Outcome and whole-task cost can be attached when a real run links to a
record.

## What changed

- **Migration 11** `CreateReviewRouteRecords`:
  `review_route_records(record_id PK, task_type, decision_kind, framework_id,
  preset_id, reason, created_at, outcome, agent_calls, tokens, latency_ms)`. No
  secrets — server-generated ids and a reason string only.
- **Store.** `RouteRecordRow`, `appendRouteRecord`, `listRouteRecords(limit)`,
  and `recordRouteOutcome(recordId, outcome, cost)` in `ProductStore`
  (SQLite-backed, bounded, newest first). **Migration-gate updated**: the
  expected-migration list and the "newer unknown schema" test now expect 11
  migrations (the future-schema probe inserts id 12).
- **HTTP.** `POST /api/product/routing/suggest` records the proposal and returns
  `recordId` alongside `{ decision, candidates }`; `GET
  /api/product/routing/records` returns the most recent 50.
- **GUI.** The Frameworks tab's **Suggest a route** section shows the recordId
  and a **Recent routes** list (task type → chosen framework/preset, outcome
  when attached).

## Verification

- Product-store `vp test run` — **101 passed** (new: append + `recordRouteOutcome`
  round-trip; migration gate green for 11).
- Server `productHttp.integration.test.ts` — 2 passed (a suggestion is persisted
  and listed).
- Web workspace — 35 passed (records endpoint transport + surface).
- Typecheck exit 0 for product-domain/product-store/`t3`/web; lint 0 errors;
  fmt clean.

## Not yet done

- Nothing yet calls `recordRouteOutcome`; a real run must link to its route
  record (by plan id) and attach outcome/cost on terminal. That is the next
  wiring, and it needs real runs to be meaningful.
- Per-project memory index and the opt-in Laya learned router remain gated on
  labelled real runs.
