# 2026-09-27 — Per-run usage capture at the harness boundary

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Launch-pack item 3 / Week 2 "affordability and review evidence", the missing
prerequisite for whole-task cost: provider token usage is now captured per run
instead of being dropped at the provider-neutral boundary.

## What changed

- **Harness.** `NormalizedUsage` (`packages/harness/src/event.ts`) carries
  `status` (`complete`/`partial`/`unavailable`) plus optional input/output/cached/
  cache-creation/reasoning tokens and `totalCostUsd`. It is attached to the
  `completed` and `cancelled` normalized events — never fabricated: a provider
  that reports nothing yields no `usage`. `summarizeRunUsage(events)` sums a
  run's terminal usage; any partial or cost-less turn makes the total `partial`.
- **harness-t3.** `normalizeProviderRuntimeEvent` now maps
  `turn.completed`/`turn.aborted` `tokenUsage` and `totalCostUsd` into
  `NormalizedUsage` (`packages/harness-t3/src/translate.ts`). The T3 adapters
  already produced this data (Codex/Claude/OpenCode); only the boundary dropped
  it.
- **Wire.** `NormalizedUsageWire` and optional `usage` on the `completed`/
  `cancelled` variants in `packages/product-store/src/http.ts`; the web mirror
  adds `RunUsageWire` and a `runUsageFromEvents` helper.
- **Ledger.** The acceptance handler now sums provider-reported tokens across
  the plan's runs (from their persisted events) and records them on the route
  outcome alongside calls and latency. Unknown stays unknown.
- **GUI.** The Run panel shows `Usage: N in / M out · cached · $cost`, labelled
  partial when the provider did not report everything, or "the provider reported
  no token counts" for a terminal run with none. Recent routes show tokens too.
- **Fix.** Annotated an implicit-`any` parameter in the previously untracked
  `packages/harness-t3/src/createSession.test.ts` so harness-t3 typecheck is
  green.

## Verification

- harness — 5 passed (incl. `summarizeRunUsage` sums, partial labelling, and
  undefined-not-zero).
- harness-t3 — 8 passed (incl. `turn.completed` token usage → normalized usage,
  and no-usage stays absent).
- product-store — 106 passed (incl. terminal-event usage persisted and summed
  through the real consumer + store).
- server `productHttp.integration.test.ts` — 3 passed (route-to-run outcome link
  unchanged).
- web productApi 12 / WorkspacePage 17 / frameworkBuilder 1.
- Typecheck exit 0 for harness, harness-t3, product-store, server, and web;
  targeted lint 0 errors; `fmt` clean.

## Limits left open

- **No spend ceiling yet.** The launch pack asks for an operator-set extra-call/
  turn/API-spend limit requiring approval to exceed; that is still to build.
- **ACP providers report no usage** (Grok/Cursor/Antigravity): their
  `usage_update` is discarded by the ACP runtime, so those runs show "not
  reported" rather than a number. Pricing unpriced models via the LiteLLM table
  is a separate transcript-scan feature.
- **Cost is provider-reported when present**, not app-priced. Cache and
  subscription accounting are not modelled.
- Per-project memory index and the opt-in Laya router remain.

## First recommended action next session

Add the operator-set per-run spend ceiling (calls/turns, and cost when the
provider reports it) with an explicit approval to exceed — the other half of
Week 2 item 3 — or browser-verify a Direct/Manual-parity run.
