# Affordable framework presets — 2026-09-25

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Backend slice for `docs/oss-reuse-launch-pack.md` item 3/4 (affordable
templates). It builds on the existing versioned-framework model; it does not add
a parallel workflow system.

## What changed

- `buildFrameworkPlan` now treats a framework's declared `stages` as
  authoritative for which stages run. A framework that declares stages and omits
  the reviewer no longer gets a reviewer step or a reviewer model call. A
  framework with no declared stages keeps the previous shape, so existing
  definitions are unchanged.
- New `packages/product-domain/src/frameworkPresets.ts`:
  - `manualParityPreset` — one prompt-generation (coordinator) call + one
    implementer, `retryLimit: 0`, no reviewer stage. `expectedModelCalls === 2`.
  - `balancedPreset` — one implementer + dependent reviewer
    (`expectedModelCalls === 3`).
  - `fullReviewPreset` — two isolated implementers + dependent reviewer
    (`expectedModelCalls === 4`).
  - `expectedFrameworkCalls(framework)` — deterministic count of the provider
    sessions an approved plan will dispatch, independent of the live catalogue.
  - Presets are ordinary `FrameworkDefinition` values and flow through the
    existing save/version/build endpoints. They take the operator's exact
    selectors, so a preset can never invent or substitute a model.
- Tests: `frameworkPresets.test.ts` (4 cases) plus the unchanged
  `frameworkRouting.test.ts` (5 cases) proving backward compatibility.

## Verification

- `vp test run` in `packages/product-domain` — 91 passed (10 files).
- `vp run --filter @review-workspace-next/product-domain typecheck` — exit 0.
- `vp lint` on the new files — 0 errors; `vp fmt --check` clean.

## Not yet done (next slice)

- No GUI entry point yet. The presets are exported and reachable through the
  existing framework save/build path, but `/workspace` has no framework-builder
  surface that offers the three tiers, per-role model/effort selection, or the
  approval preview's expected-call count. That is the next item.
- Per-role reasoning effort, session-reuse, and max-turn policy are not yet
  fields on `FrameworkDefinition`; `expectedFrameworkCalls` is the first
  operator-visible cost signal. Effort/cache behavior must be measured per
  provider before it is promised (launch-pack item 4).

## First recommended action next session

Build the `/workspace` framework builder over `POST /api/product/frameworks`
and `POST /api/product/frameworks/:frameworkId/build`: choose a preset tier,
pick per-role provider/model/effort, show `expectedFrameworkCalls`, then approve
the built plan. Keep the manual-parity tier free of any automatic extra call.
