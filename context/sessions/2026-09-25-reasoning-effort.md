# Per-role reasoning effort — 2026-09-25

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

The product promises "the exact provider, model, and reasoning effort for each
role". Provider and model were pinned; effort was not. This slice threads effort
from a framework definition to the provider session and surfaces it in the
builder.

## What changed

- **Domain.** `FrameworkRole` gains optional `effort`. `buildFrameworkPlan`
  writes it into the step's `ResolvedExecutionTarget.reasoning` (implementers and
  reviewer). `FrameworkPresetSelectors` gains per-role `efforts`, and the three
  presets pin them.
- **Harness contract.** `ModelSelection` gains optional `reasoning`.
- **T3 translation.** `T3Harness.createSession` sends
  `modelSelection.options = [{ id: "reasoningEffort", value }]` when an effort is
  set, and omits it otherwise. This uses T3's existing `ModelSelection.options`
  shape; no new provider surface.
- **Production run.** `ProductRun` passes the pinned effort to `createSession`.
  At dispatch it comes from the approved step; on a restart resend (window 1/2)
  it is re-derived from the immutable stored plan, so a resumed dispatch uses the
  exact effort the operator approved. Nothing is stored on the run record, so no
  migration was needed.
- **Wire.** `FrameworkDefinitionWire` roles carry optional `effort`; the preset
  request carries optional `efforts`. The plan wire already carried `reasoning`.
- **GUI.** The Frameworks builder offers an effort select per role, populated
  from the selected model's `supportedReasoningSettings` (or a plain statement
  that the model reports none, and "provider default" when unset). The preset
  preview shows `· effort <value>` per resolved role.

## Verification

- `packages/harness-t3/src/createSession.test.ts` (new, 2 cases): the option is
  `[{ id: "reasoningEffort", value: "high" }]` when set and `undefined` otherwise.
- `packages/product-domain` — 93 passed, including a preset-effort case asserting
  `plan.steps[0].target.reasoning === "low"`.
- `packages/product-store` `ProductRun.test.ts` — 40 passed, including "the
  approved reasoning effort reaches the provider session"; full package 99 passed.
- Server `productHttp.integration.test.ts` — 2 passed, including effort surviving
  the preset wire into the definition.
- Web workspace 29 passed. Typecheck exit 0 for harness, harness-t3,
  product-domain, product-store, `t3`, and web. Lint 0 errors; fmt clean.

## Honest limitation

Effort **behaviour** (whether a given effort preserves a provider cache or
session continuity, and its cost) is **not measured**. The coding shows the
pinned effort reaches the provider; it makes no claim about cache or savings.
Launch-pack item 4 requires measuring that per provider before promising it. A
value an unsupported model rejects is the provider's error, never silently
dropped.

## First recommended action next session

With a live provider, run the same task at two efforts and record cache/token
behaviour per provider, then decide whether effort belongs in any preset default.
