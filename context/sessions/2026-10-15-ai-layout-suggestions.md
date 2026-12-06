# October 15 — AI-suggested layouts (shadow and suggest modes)

## Request

The operator asked to implement the AI half of the dynamic GUI: shadow mode,
comparison, and showing AI layouts only when they pass the check. Default stays
off; nothing calls a model until the operator picks a mode and a model.

## Implemented scope (active repository `review-workspace-next`)

- `packages/provider-core`: optional `generateLayoutSuggestion` on
  `ProviderTextGeneration`, built once in `fromRunner`, so Claude, Codex and the
  other runner-based providers share it. `buildLayoutSuggestionPrompt` lists
  only registered blocks and their allowed regions, says which blocks are
  required or must sit in critical/primary, and fences the facts as data.
  The reply decodes into `{blocks: [{blockId, region, prominence}]}`, capped at 32.
- `apps/server/textGeneration/TextGeneration.ts`: routes the operation to the
  chosen instance; a provider without it fails cleanly.
- `packages/product-store/http.ts` + `apps/server/product/http.ts`:
  `POST /api/product/adaptive/layout-suggestion` (authenticated, read scope).
  Facts capped at 200 kB and 64 blocks; the model runs in the OS temp folder so
  a project's own agent instructions are not loaded. Failures return 400 with
  the provider detail.
- `provider-opencode`: operation literal list extended (type only).
- Web `adaptive-workspace-v2/aiLayout.ts`: request payload, candidate wrapper,
  agreement scoring (share of blocks in the same region, same lead block), and
  a tally over logged proposals.
- `recipeSchema.validateCandidate` now rejects a candidate whose fingerprint
  does not match the current facts (a proposal for an earlier screen).
- Surface: `candidate` and `adoptCandidate` props. A valid candidate renders
  only in suggest mode and Adaptive layout; its sentence is templated
  ("AI-suggested layout, checked against the safety rules.") and no model text
  reaches the screen. Operator pins still apply on top.
- State: `aiLayout` settings (`rw.ai-layout.v1`, default off), one request per
  facts fingerprint, at most once a minute, never while a run is streaming.
  Each reply is evaluated and logged as `candidate-evaluated` (valid, fallback
  reason, agreement, same lead, adopted).
- Toolbar: "AI layout: off / log only / use when safe", a model picker from
  installed providers, a tally ("N proposed · N passed · N same lead"), status.

## Verification

- Web: `tsc` clean; 15 files, 164 tests pass (new `aiLayout.test.tsx`: adopt
  only when asked, demoted failed check falls back, stale fingerprint
  rejected, unknown block rejected, scoring/tally). provider-core prompt test
  passes. Server `tsc` clean; lint clean on new code.
- Live end-to-end on a sandbox server (`%TEMP%/rw-home3`): Claude Haiku 5.5
  answered the failed-required-check state in 7 s with HTTP 200. The real reply
  passed `evaluateCandidate` (outcome adopted), agreed with the rules on 83% of
  placements, and led with the same block (required checks).
- Server `src/textGeneration` tests: 80 pass, 6 fail, all in
  `GrokTextGeneration.test.ts`. The Windows `.cmd` mock agent prints
  "Terminate batch job (Y/N)?", which is not JSON. That is environmental, not
  this change. `provider-opencode` has a type error in
  `OpenCodeRuntime.environment.test.ts`, also unrelated.
- Rebuilt web and server; client and server bundle both carry the endpoint.

## Not done / limits

- Not exercised inside the desktop window or against a live run.
- Codex instance reported status "error" in the sandbox (no models), so only
  Claude was tried live.
- No automatic promotion: the operator reads the tally and chooses suggest mode.
- Each proposal is a model call on the operator's subscription; the one-a-minute
  limit and the no-streaming rule are the only budget controls.
