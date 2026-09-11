# Checkpoints 3, 4, 8 — frameworks, questions/correction, packaging — 2026-09-12 (evening)

Continuation of `2026-09-12-checkpoint1-blocked-checkpoint2.md`.

## Checkpoint 3 — versioned frameworks (complete, commit `5c367f7ee`)

- `packages/product-domain/src/framework.ts`: `FrameworkDefinition` with exact
  or capability-based model selectors per role (planner, prompter, implementers,
  reviewer), stages/dependencies/concurrency, worktree strategy, permissions,
  approval gates, trusted checks, question-routing rules, retry/timeout,
  correction routing, fallback. `frameworkFingerprint` is a SHA-256.
- `frameworkRouting.ts`: `buildFrameworkPlan` resolves every selector against
  the live catalogue and produces an approval-gated draft plan. Missing,
  ambiguous, or unavailable models stop at plan preview with an explicit error
  (never a silent substitution). Single-shared frameworks route every writer to
  one shared worktree; isolated frameworks give each writer its own.
- Store migration 6 (`review_frameworks` keyed by framework_id+version):
  re-writing an existing version is refused; `listFrameworks` returns the
  latest version per id; `listFrameworkVersions` returns history.
- HTTP: `POST /api/product/frameworks`, `GET /api/product/frameworks`,
  `GET /api/product/frameworks/:frameworkId`. Definitions carry no credentials
  by construction.
- Tests: 5 framework-routing tests (two frameworks with different implementer
  and reviewer selections both build plans; missing/unavailable models stop in
  preview; single-shared routing; stable version fingerprints) + store version
  immutability/latest-listing test.

## Checkpoint 4 — questions, permissions, correction (backend complete, commit `c6497daaf`)

- Multi-question provider requests: the harness `question` event now carries
  every question (native id, prompt, options); the T3 translation populates it
  from `user-input.requested`; answers are sent back as a per-question record
  mapped to the native `answers` map. The run stores the full question event;
  the answer endpoint accepts `answers: [{questionId, answer}]`; the UI sends
  the new shape. The original task is never resent to answer a question.
- Correction loop: `POST .../runs/:planId/:stepId/correction` creates an
  explicitly linked draft correction plan reusing the exact registered
  worktree (`parentRunId`/`parentStepId`), and `store.markFindingsCorrected`
  links the addressed findings so a corrected blocking finding no longer blocks
  acceptance. After the correction run changes the worktree, prior Git/check
  evidence is stale and must be regenerated; reviewer text never clears
  evidence or accepts.
- Tests: harness-t3 multi-question translation test, store finding-link test,
  verification corrected-finding-unblocks test, and a full HTTP correction-loop
  integration test (verify -> blocking finding blocks -> correction created on
  same worktree -> gate opens).

## Checkpoint 8 — local-beta packaging (documented, commit `e99e8f0d8`)

`docs/internals/review-workspace-local-beta.md` records prerequisites, provider
authentication diagnostics (codex launch-arg workaround, claude session limit,
the upstream `thread/start` mismatch), `--base-dir` data-directory behaviour,
the private additive product migrations, startup/shutdown/restart and recovery
instructions, known limitations, MIT attribution of the T3-derived harness, and
a release checklist. Live checks recorded against the running server:
loopback-only bind (`127.0.0.1`), unauthenticated product API refused (401),
shell response ~18 ms.

## Verification

- product-domain 86/86, product-store 72/72, harness 4/4, harness-t3 6/6.
- Server focused: 11/11 across verification, productHttp, durableDispatch,
  harnessDispatch, coordinatorHttp, verticalSlice, pipelineScheduler,
  correctionLoop.
- Web 4211/4211. Typecheck and lint clean on all changed files.

## Next

- Retry the Claude vertical slice at 21:10 Asia/Kolkata (the operator's session
  limit resets).
- Checkpoint 5 (original review workspace integration) and Checkpoint 6 (UI
  pass) remain; then the multi-provider scenario ledger.
