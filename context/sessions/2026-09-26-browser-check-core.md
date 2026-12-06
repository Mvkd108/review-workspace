# 2026-09-26 — Browser-check recipe and evidence core

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

First buildable piece of September 26 plan item 4 (browser verification
evidence). This is the pure, host-owned model the runner will use; it reuses the
existing Playwright preview surface only at the runner boundary, which is not
wired yet.

## What changed

- `packages/product-domain/src/browserCheck.ts`:
  - `BrowserLocator` (`role` / `text` / `testId` / `css`), `BrowserAction`
    (`goto` / `click` / `fill` / `press`), `BrowserAssertion` (`visible` / `text`
    / `url` / `visual`), `BrowserViewport`, `ScreenshotPolicy`.
  - `BrowserCheckRecipe` tied to `recipeId` / `runId` / `stepId` /
    `worktreePath`, a start target (environment port or URL), viewport, actions,
    assertions, and screenshot policy.
  - `sanitizeBrowserUrl` strips userinfo and secret query values
    (`token`, `key`, `apikey`, `secret`, `password`, `access_token`).
  - `browserRecipeFingerprint` — stable SHA-256 over behavior only (not run
    identity), with URLs sanitized.
  - `locatorIsDeterministic` and `browserRecipeIssues` — flag CSS locators, an
    empty assertion set, and a visual assertion under `never` screenshots.
  - `shouldCaptureScreenshot` — `always`, `never` (except when a visual
    assertion forces it), or `on-failure`.
  - `BrowserCheckEvidence` bound to the diff fingerprint, with
    `browserEvidenceIsStale` and `browserEvidenceRecord` (bounded; artifact paths
    sanitized; replay marked with the recipe fingerprint).
- Exported from `packages/product-domain/src/index.ts`.

## Verification

- `packages/product-domain` `vp test run` — **110 passed** (8 new browser-check
  cases: URL sanitizing, stable run-agnostic fingerprint, CSS-locator warning,
  empty assertions, visual-under-never, screenshot policy, staleness, and a
  secret-free replay-marked evidence record).
- Typecheck exit 0; lint 0 errors; fmt clean.

## Not yet done

- **No runner.** The Playwright-backed preview surface
  (`apps/server/src/mcp/toolkits/preview` + `PreviewAutomationBroker`) is not yet
  called. The next step is a host-owned runner that executes a recipe through
  that surface, captures the bounded evidence, and replays without a model call
  on unchanged code — then surfaces it in Verify as a trusted check that cannot
  override Git or trusted checks.
- No persistence of recipes/evidence yet (product-store migration pending).
- No real-browser execution; only the pure model is tested.

## First recommended action next session

Wire a host-owned `BrowserCheckRunner` over `PreviewAutomationBroker` (navigate,
locators, structured snapshot, screenshot-on-policy, recording artifact), store
recipes and evidence durably, mark evidence stale by diff fingerprint, and show
it in the Verify tab.
