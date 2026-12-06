# 2026-09-27 — Task 2: browser checks produce bounded screenshot artifacts and real evidence

Owner: `codex/t3-foundation` at `C:\Users\madha\projects\review-workspace-next`.
Commit `924f7183e`. No workspace UI was edited; no other worker's edits touched.
(Only one checkout was in use and it was clean at HEAD `49385c2e7` before this
slice, so no separate worktree was needed.)

## What changed

- **Bounded screenshot persistence.** `previewBrowserCheckExecutor.captureScreenshot`
  no longer returns `null`. It invokes the broker's `snapshot`, reads the base64
  PNG, enforces `BROWSER_SCREENSHOT_MAX_BYTES` (2 MB decoded) via
  `screenshotWithinLimit`, and writes a filesystem-safe, secret-free artifact
  under `<stateDir>/browser-artifacts/`. Oversized or failed captures stay a
  null artifact — never written, never a silent pass. Only the artifact path
  enters evidence (`browserEvidenceRecord` still sanitizes it).
- **Adapter failures fixed.** An `environment-port` recipe now navigates through
  the host's native `target {kind:"environment-port",port}` instead of a raw
  loopback URL (which the desktop preview broker does not honor), and the
  recipe viewport is applied once via `resize` (best-effort).
- **New pure helpers** in `packages/product-domain/src/browserCheck.ts`:
  `BROWSER_SCREENSHOT_MAX_BYTES`, `base64DecodedByteLength`,
  `screenshotWithinLimit`, `screenshotArtifactFileName`.
- **Secret stripping / stale / replay** were already implemented and remain:
  `sanitizeBrowserUrl` on every URL/artifact, `browserEvidenceIsStale`,
  `replayRecipeFingerprint`.

## One real evidence record

`apps/server/src/product/browserCheckReal.test.ts` runs a real local preview
(`node:http` page) through real Chromium/Edge via `playwright-core`
(`apps/server` now declares `playwright-core@1.60.0` as a devDependency). It
skips when no Chromium browser is installed. Recorded this session:

```json
{"recipeId":"real-preview","runId":"plan-real","stepId":"impl-0","result":"passed",
 "diffFingerprint":"real-fp-1","browserVersion":"154.0.4258.37",
 "capturedAt":"2026-09-28T14:43:50.785Z",
 "artifacts":["...\\browser-check-real-preview-<uuid>.png"]}
```

A real screenshot file was written and asserted `> 0` and `<= 2_000_000` bytes.

## Replay proof (no browser session, no model call)

The existing HTTP integration test
(`apps/server/integration/productHttp.integration.test.ts`) counts executor
`open` calls: first run `opens === 1`; the replay on the same diff fingerprint
returns `passed` with a `replayRecipeFingerprint` and `opens` stays **1**. The
browser check is wired only into the review payload — it never appears in
`ProductRun` or the acceptance gate, so it stays advisory.

## Checks run

- product-domain **126 passed** (was 124; +2 helper tests).
- product-store **108 passed**.
- server `src/product` + `integration/productHttp`: **39 passed** (includes the
  real Edge run and the executor unit tests).
- `previewBrowserCheckExecutor.test.ts`: 2 passed (bounded artifact + oversize
  refusal, environment-port target mapping, resize).
- typecheck exit 0 for product-domain and server; targeted lint 0 errors; fmt
  clean.

## Limits left open

- `snapshot` has no provider-side byte cap (only a 1280px width bound), so the
  bound is enforced at persistence; a very large in-memory snapshot is still
  received before being refused.
- No UI opens or serves the artifact path yet (the workspace UI worker owns
  surfacing it); `reviewDetailWire.browserChecks[].artifacts` carries the path.
- The real test needs Edge/Chrome locally; CI without either skips it.
