# Checkpoint 1 blocked; Checkpoint 2 complete — 2026-09-12 (afternoon)

Continuation of `2026-09-12-independent-audit.md`.

## Live server slice (Checkpoint 1) — BLOCKED by external providers

- Started the T3 server headless on loopback 4317 with a temp home dir and
  `T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"`.
- Minted a real bearer session (`/oauth/token` token exchange from a startup
  pairing token) and exercised the authenticated `/api/product/*` surface.
- Live catalogue: **codex** (ready, gpt-5.5/5.4/5.4-mini/5.3-codex/5.2) and
  **claudeAgent** (ready, sonnet-5 default, opus-5, fable-5-1, haiku-4-5, …).
  opencode/cursor/grok disabled in T3 settings.
- Registered a disposable git project + isolated worktree
  (`272d771d-…` at `<tmp>\review-workspace-slice\worktree`, base `11567fb`).
- **Claude coordinator turn worked through the product path** (a real Claude
  reply came back: the account's session-limit message), proving the model-
  driven coordinator + authenticated HTTP + live provider chain. The operator's
  Claude account resets at 21:10 Asia/Kolkata.
- **Codex turns fail on an upstream schema mismatch.** Server trace:
  `CodexAppServerRequestError: Invalid payload for method 'thread/start' …
  SchemaError: Missing key at ["thread"]["sessionId"]`. T3's generated
  `effect-codex-app-server` bindings and codex-cli 0.125.0 disagree; the
  operator's desktop Codex app also holds the account. Not a product defect.
- Fixed a live-path defect found by the slice: the coordinator context
  supplier calls `listPlanSummaries`, which selected a non-existent
  `objective` column on `review_plans`; every real conversation 500'd. Added
  migration 4 (`AddReviewPlanObjective`) + persistence + regression test
  (commit `5274bff49`).

## Checkpoint 2 — automatic approved pipeline execution (complete)

New `PipelineScheduler` (`packages/product-store`), a daemon, HTTP endpoints,
and store support (migration 5: plan `pipeline_state` / `pipeline_started_at`
/ `pipeline_terminal_at`; `listRunsByPlan`, `listPlanIds`,
`setPipelineState`/`loadPipelineState`). `saveApproval` auto-starts the
pipeline. Behaviors proven by 6 scheduler unit tests + a full HTTP integration
test (`pipelineScheduler.integration.test.ts`): one approval dispatches two
independent implementers concurrently into separate worktrees; two writers
targeting one canonical worktree are rejected before dispatch with zero
sessions; a dependent reviewer waits for both implementers; a failed dependency
prevents downstream dispatch; a fresh scheduler instance over the same database
neither repeats nor loses an in-flight step; cancellation stops the pipeline,
never dispatches downstream, and never creates acceptance. The pre-existing
`harnessDispatch` integration test was updated because approval now auto-starts
the run (the test reads the run instead of manually starting it).

Commit: `14f08f447`.

## Verification

- product-store 70/70 (6 files, incl. 6 scheduler tests).
- Server focused: verification 4/4 + productHttp + durableDispatch +
  harnessDispatch + coordinatorHttp + verticalSlice + pipelineScheduler = 10/10.
- product-store and server typechecks pass; lint clean on changed files;
  `git diff --check` clean.

## Next

- Retry the Claude vertical slice after 21:10 Asia/Kolkata.
- Checkpoint 3 (frameworks), Checkpoint 4 (questions/permissions/correction),
  then the review-workspace integration + UI passes.
