# Deterministic routing baseline — 2026-09-25

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

First half of `docs/oss-reuse-launch-pack.md` item 6 (measured routing and
project memory). This is the deterministic baseline a later learned router must
beat; nothing here calls a model or bypasses policy or approval.

## What changed

- `packages/product-domain/src/routing.ts`:
  - `TaskType` (`quick-edit` | `multi-file-change` | `review-only` |
    `investigation` | `unknown`), `RoutePreference`, `RoutingBudget`,
    `RoutingFramework`, `RoutingPolicy`, `RouteDecision`, `RouteRecord`.
  - `routeTask(input)` is pure and deterministic:
    - an **explicit named framework always wins** (and is recorded as such);
    - a **named but unregistered framework stops the route** with a reason —
      never a substitution;
    - otherwise it picks the first preferred preset for the task type that fits
      the optional `maxAgentCalls` budget, tie-breaking by fewest expected calls
      then framework id;
    - no framework in budget is a `no-route` refusal, not a silent fallback.
  - `DEFAULT_ROUTING_POLICY` encodes the task-type → preset preference order.
  - `routeRecord(taskType, decision, at)` produces a ledger entry carrying the
    proposed route and its reason; outcome and whole-task cost are added after
    the run. It stores no secrets.

## Verification

- `vp test run` in `packages/product-domain` — **101 passed** (8 new routing
  cases): explicit-wins-over-budget, missing-named-framework refusal,
  quick-edit → manual parity, multi-file → balanced, budget filtering, no route
  in budget, determinism, and a secret-free record.
- `vp run --filter @review-workspace-next/product-domain typecheck` — exit 0.
- `vp lint` / `vp fmt --check` on the new files — clean.

## Not yet done

- No storage for `RouteRecord`s and no per-project memory index yet. The record
  type is deliberate: wiring it to durable storage belongs with real runs, when
  outcome and cost exist to fill it, rather than inventing an empty ledger.
- No learned router (Laya) — the pack requires labelled examples, a pinned
  Apache-2.0 runtime with separately licensed weights, and shadow-routing before
  it may choose. Not started; correctly gated on real usage.
- The router is not yet reachable from the GUI; explicit selection in the
  Frameworks builder already wins by construction.

## First recommended action next session

Persist `RouteRecord`s when a run is approved/terminal (product-store migration),
then add the compact per-project memory index only if runs show reduced
exploration cost. Keep `routeTask` as the baseline to compare against.
