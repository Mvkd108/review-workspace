# 2026-09-27 — Execution budget: a per-plan call/spend ceiling with approval to exceed

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Launch-pack item 3 / Week 2 "affordability and review evidence", the half left
after per-run usage capture: an operator-set ceiling on additional agent calls
and reported spend, enforced before dispatch, with an explicit approval to
exceed.

## What changed

- **Domain.** `ExecutionBudget { maxAgentCalls?, maxCostUsd? }` on
  `StructuredPlan`; `budgetStatus(...)` (`packages/product-domain/src/budget.ts`)
  decides exceeded/not from dispatched calls and reported cost, with
  `overrideGranted` lifting the ceiling. `buildFrameworkPlan` accepts a budget.
  The budget is **inside `computePlanFingerprint`** (only when set), because it
  bounds what the operator approved; a plan with no budget keeps its old
  fingerprint.
- **Store.** Migration 13 `review_budget_overrides`
  (`saveBudgetOverride`/`loadBudgetOverride`) and `evaluatePlanBudget(planId)`,
  which reads the plan, counts dispatched runs, sums provider-reported cost from
  run events, and consults the override. Both dispatch paths call this one
  function so the ceiling is enforced in a single place.
- **Dispatch.** `ProductRun.startRun` and `ProductDispatch.prepareDispatch`
  refuse with a typed `budget-exceeded` **before any lease is held or call sent**
  when the ceiling is reached and no override exists.
- **HTTP.** `GET /api/product/plans/:planId/budget` (ceiling, dispatched calls,
  reported cost, override) and `POST .../budget-override { reason, grantedBy? }`;
  `budget-exceeded` maps to 409. The build request accepts `budget`.
- **GUI.** The framework builder takes optional max-calls and max-cost inputs
  and puts them on the built plan. The Run tab shows a **Execution budget** panel
  — ceiling vs spent, the recorded override, or an "Approve exceeding" control
  requiring a reason.

## Verification

- product-domain `budget.test.ts` — 5 passed (call ceiling, cost-only-when-
  reported, override lifts, no-budget never exceeds, fingerprint only-when-set).
- product-store — 108 passed, including `evaluatePlanBudget` + durable override,
  and "a plan's call ceiling refuses an extra dispatch until an override is
  granted" (extra call refused before any dispatch record; allowed after the
  override).
- server `productHttp.integration.test.ts` — 3 passed, including a budgeted
  framework build whose `GET budget` reads back the ceiling and whose override is
  durable.
- web productApi 12 / WorkspacePage 17 / frameworkBuilder 1.
- Typecheck exit 0 for product-domain, product-store, server, and web; targeted
  lint 0 errors; `fmt` clean.

## Limits left open

- **The cost ceiling bounds only measured spend.** An unreported cost never
  triggers it, and a single call can overshoot a cost ceiling because cost is
  known only after a turn completes. A pre-turn cost reservation is not modelled.
- **An override lifts the ceiling for the whole plan**, not one extra call. That
  is the honest reading of "the operator accepted the spend"; per-call override
  accounting was deliberately not built.
- The budget is set on the framework build path; the free-form command/
  coordinator path does not set one yet.
- Per-project memory index and the opt-in Laya router remain.

## First recommended action next session

Either give the command/coordinator plan path the same optional budget, or
browser-verify a Direct and a Manual-parity run end to end and persist a bounded
screenshot artifact for the browser-check runner.
