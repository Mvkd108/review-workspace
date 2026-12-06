# 2026-12-06 — shared memory and handoff hardening

## Files changed (in `C:\Users\madha\projects\review-workspace-next`)

- `packages/product-store/src/migrations.ts`: added migration `19_CreateReviewProjectBriefs`.
- `packages/product-store/src/migrations.test.ts`: added `CreateReviewProjectBriefs` to `EXPECTED_MIGRATIONS`.
- `packages/product-store/src/ProductStore.ts`: added `PROJECT_BRIEF_MAX_CHARS` (2,000), `ProjectBriefRecord`, optional `projectId` filter on `listPlanSummaries`/`listRunSummaries`, `listProjectFeedbackSummaries`, `loadProjectBrief`, and `saveProjectBrief`.
- `packages/product-store/src/ProductStoreLive.ts`: implemented project-scoped plan/run summaries, project-scoped rejection notes & unresolved blocking findings (`evidence.reviewFindings`), and bounded per-project brief persistence using `Effect.fn`.
- `packages/product-store/src/Coordinator.ts`: added optional `feedbackSummaries` and `projectBrief` to `CoordinatorContext`.
- `packages/product-store/src/coordinatorPrompt.ts`: rendered `projectBrief` and `feedbackSummaries` strictly inside `UNTRUSTED PROJECT CONTEXT`.
- `packages/product-store/src/ProductRunLive.ts`: fixed false truncation header on short prompter handoffs and cut oversized handoffs on clean line boundaries with explicit `[TRUNCATED: N chars omitted]` marker.
- `packages/product-store/src/http.ts` & `apps/server/src/product/http.ts`: added authenticated `GET/PUT /api/product/projects/:projectId/brief`.
- `apps/server/src/product/coordinatorContext.ts`: passed `input.projectId` into `listPlanSummaries`/`listRunSummaries`, loaded `feedbackSummaries` and `projectBrief`, and replaced `now: input.objective` with `Effect.DateTime.now`.
- `packages/product-domain/src/reviewHandoff.ts` & `reviewHandoff.test.ts`: added `extractChangedFileStatsFromPatch` and compact per-file `(+N/-M)` diff stats when an oversized dependency patch is omitted.
- `packages/product-store/src/sharedMemory.test.ts`: added regression tests for project isolation, feedback summaries, bounded project briefs, and untrusted-fence placement.

## Checks run

- `product-domain`: `reviewHandoff.test.ts` — 6 passed; `typecheck` exited 0.
- `product-store`: `sharedMemory.test.ts` (2), `migrations.test.ts` (4), `Coordinator.test.ts` (13), `ProductRun.test.ts` (48), `httpAuth.test.ts` (4) — 71 passed.
- `apps/server`: `reviewSafety.test.ts` (22), `sessionActivity.test.ts` (1) — 23 passed; `typecheck` reported 0 errors across all server files.

## First recommended action next session

Commit and push these changes in `review-workspace-next`, close any shell/editor locked inside `review-workspace`, run `C:\Users\madha\projects\consolidate-review-workspace.ps1`, rebuild/launch the desktop app, and configure the 5 provider instances (2 Claude, 1 Codex, 1 Gemini, 1 DeepSeek).
