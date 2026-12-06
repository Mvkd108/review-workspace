# 2026-09-27 — Browser-check runner and durable evidence

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Launch-pack item 4, second half (September 26 plan): the browser-check recipe and
evidence core is now a working vertical — durable recipes, a host-owned runner,
replay on unchanged code, and a Verify surface. This complements
`sessions/2026-09-26-browser-check-core.md` (the pure model).

## What changed

- **Domain runner.** `packages/product-domain/src/browserCheck.ts` gains a
  provider-neutral `BrowserCheckSession` port (`navigate` / `click` / `fill` /
  `press` / `pageUrl` / `assertVisible` / `assertText` / `captureScreenshot`) and
  `runBrowserCheck(recipe, session, context)`. Actions run in order, then
  non-visual assertions; the first failure stops the check. A thrown session
  error is `error`, never a pass. A `visual` assertion cannot be decided without
  a model or a human, so a recipe containing one always ends `error` with a
  reason and the screenshot is captured for review. `browserCheckSummary` /
  `browserCheckSummaries` build the Verify view (latest result, or `not-run`,
  plus staleness against the current diff fingerprint).
- **Store.** Migration 12 `CreateReviewBrowserChecks` adds
  `review_browser_recipes` and `review_browser_evidence`. `ProductStore` gains
  `saveBrowserRecipe` / `loadBrowserRecipe` / `listBrowserRecipes` /
  `saveBrowserEvidence` / `listBrowserEvidence`. Evidence is keyed by recipe and
  diff fingerprint; no secrets (URLs sanitized before storage).
- **HTTP.** `product-store/http.ts` declares `BrowserCheckRecipeWire`,
  `BrowserCheckSummaryWire`, and `browserChecks` on `ReviewDetailWire`; two
  authenticated endpoints: `POST /api/product/runs/:planId/:stepId/browser-checks`
  (save recipe) and `POST .../browser-checks/:recipeId/run`.
- **Server service.** `apps/server/src/product/browserChecks.ts` defines
  `BrowserChecks` and the `BrowserCheckExecutor` port. `run` reuses prior
  evidence on the same diff fingerprint and returns it marked `replayed` without
  opening a browser — no model call and no second interaction. The service is an
  **optional** group dependency (`Effect.serviceOption`), so the product surface
  still serves without it.
- **Preview adapter.** `apps/server/src/product/previewBrowserCheckExecutor.ts`
  maps locators/actions onto the existing `PreviewAutomationBroker`
  (`navigate` / `click` / `type` / `press` / `waitFor` / `evaluate`) under a
  synthetic host-owned scope. **Known limit:** a screenshot is base64 page data,
  not a durable artifact path, so `captureScreenshot` returns null until bounded
  artifact persistence is added. This adapter is **not browser-verified**.
- **Verify surface.** `verification.reviewDetail` now returns `browserChecks`;
  `reviewDetailPanel.tsx` renders a "Browser checks" section with result, stale,
  replay, and failure reason, plus a **Run** control wired through
  `productApi.runBrowserCheck` and a detail refresh. A browser result informs
  review only — it never changes Git evidence or the acceptance gate.

## Verification

- `packages/product-domain` — **118 passed** (runner, summary, replay marking,
  error/visual handling).
- `packages/product-store` — **102 passed**, including migration 12 in the
  ordered gate and a recipe/evidence persistence round trip.
- Server `productHttp.integration.test.ts` — **3 passed**, including a new case:
  save evidence, save recipe, run (fake executor opened once), replay on
  unchanged code (still one open, marked replayed), and a refused recipe as 400.
- Web `productApi.test.ts` 11, `WorkspacePage.test.tsx` 17,
  `reviewDetailState.test.ts` 7. Typecheck exit 0 for product-domain,
  product-store, server, and web. Targeted lint: **0 errors** (5 warnings, some
  pre-existing). `vp fmt` applied to the changed files.

## Limits and decisions left open

- **No browser-verified run.** The preview adapter is typechecked only; a real
  desktop preview has not executed a recipe.
- **Screenshots are not persisted.** `captureScreenshot` returns null, so a
  failed visual check has no artifact yet.
- **No recipe authoring UI.** Recipes are saved through the API; the GUI only
  runs and displays them.
- **A browser result is advisory.** It does not feed `readinessReasons`, so it
  can never block or unblock acceptance. That is deliberate.

## First recommended action next session

Browser-verify one Direct and one Manual-parity run end to end (per the
prompter-handoff note), and add bounded screenshot artifact persistence so a
failed visual check has evidence. Then wire a small recipe-authoring control if
real use needs one.
