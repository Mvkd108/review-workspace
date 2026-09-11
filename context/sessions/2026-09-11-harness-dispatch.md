# Harness boundary and production dispatch — 2026-09-11

Continuation of `sessions/2026-09-11-product-http-surface.md`. The successor is
at `codex/t3-foundation`; this slice adds the provider-neutral harness boundary
(Phase 1) and connects an approved stored plan to a real T3 provider turn
(Phase 2), still without editing any T3 decider/projector.

## What was built

### Phase 1 — harness boundary

- `packages/harness` (new, `@review-workspace-next/harness`): provider-neutral
  types (`Provider`, `Model`, `HarnessSession`, `HarnessSessionSnapshot`,
  `NormalizedEvent`, `DeliveryStatus`) and the `Harness` service contract
  (discover providers, discover models, create/inspect session, send message,
  stream normalized events, answer question, answer permission, cancel,
  inspect delivery/terminal outcome, create worktree). Zero T3 imports; the
  package typechecks and tests with only `effect`.
- `packages/harness-t3` (new, `@review-workspace-next/harness-t3`): the T3
  implementation. Defines a minimal T3-typed seam (`T3Runtime`) and translates
  T3 shapes into the harness contract: `ServerProvider` → `Provider` (exact
  provider model ids survive; capabilities derive from the snapshot; an
  unavailable provider is visibly `unknown` with no capabilities), provider
  runtime events → distinct normalized events (question, permission,
  completion, failure, cancellation, warning, assistant message, tool
  activity), and `OrchestrationThread` → `HarnessSessionSnapshot` (terminal
  state, pending approval/user-input from thread activities, exact worktree).
  Raw payloads never enter a normalized event by construction.
- `apps/server/src/product/t3Runtime.ts` (new): the live `T3Runtime` over the
  host's `ProviderRegistry`, `ProjectionSnapshotQuery`, `OrchestrationEngineService`,
  `ProviderService`, and `GitWorkflowService`. Composed into the server's
  product branch (`apps/server/src/server.ts`).
- `product-domain`: `modelSelection.ts` now re-exports its catalogue types from
  the harness contract; the domain still has no T3 imports. Added
  `computePlanFingerprint` (order-insensitive plan fingerprint) and
  `validatePlanTargetsAgainstCatalogue`.

### Phase 2 — production dispatch

- `packages/product-store/src/ProductRun.ts` + `ProductRunLive.ts` (new): the
  dispatch execution service. `startRun` validates the stored approved plan
  (approval state, approval-fingerprint match, structural validation with
  server-derived capabilities, exact target against the harness catalogue,
  dependency readiness), resolves the worktree (pinned by the approved plan for
  `existing` steps; server-allocated for isolated steps), acquires a durable
  writer lease, records the dispatch intent, creates the harness session,
  persists the session identity, and sends the exact approved message with a
  stable operation identity. `refreshRun`/`reconcile` pull current harness
  state into durable run state across every restart window; the lease is
  released only after a proven terminal state. Questions/permissions/cancel
  target the original session. Run states cover prepared, dispatching,
  accepted, running, blocked-on-question, blocked-on-permission,
  needs-recovery-decision, completed, failed, cancelled.
- Store: new migration `2_CreateReviewRuns` (`review_runs`, `review_run_events`),
  run-state/event accessors, and `saveApprovalAtomic` (plan transition + approval
  record in one transaction; `ApprovalError` typed failures). `markDispatchOutcome`
  now also accepts `cancelled`.
- HTTP: `ProductHttpApi` gains run endpoints (start, read, question answer,
  permission answer, cancel, reconcileRuns) with separate wire schemas
  (`StartRunRequestWire`, `RunStateWire`, `NormalizedEventWire`, `RunSummaryWire`).
  `saveApproval` is atomic and validates the review fingerprint and current
  catalogue targets.
- Server: the product branch now provides `ProductRunLive` + `T3HarnessLive` +
  `T3RuntimeLive`.

## Verification (focused)

- `pnpm --filter @review-workspace-next/harness typecheck` / `test` — 4/4 pass.
- `pnpm --filter @review-workspace-next/harness-t3 typecheck` / `test` — 6/6 pass.
- `pnpm --filter @review-workspace-next/product-domain typecheck` / `test` —
  68/68 pass.
- `pnpm --filter @review-workspace-next/product-store typecheck` / `test` —
  42/42 pass (16 existing + 26 new `ProductRun` behavioral tests covering all 25
  Phase 2 behavioral criteria at the unit level with a deterministic fake
  harness and the real durable store).
- `pnpm --filter t3 typecheck` — passes (only pre-existing upstream
  suggestions).
- `pnpm --filter t3 test -- integration/productHttp.integration.test.ts
  integration/durableDispatch.integration.test.ts integration/verticalSlice
  integration/harnessDispatch.integration.test.ts` — 4/4 pass. The new
  `harnessDispatch.integration.test.ts` uses T3's real orchestration engine,
  SQLite event store, a real temporary Git repository, the harness boundary,
  the authenticated product HTTP surface, and a scripted provider; it proves
  the exact approved provider/model reaches T3, exactly one provider turn,
  completion persistence, lease release, no human-acceptance on completion,
  and no resend on a repeated command.
- `vp lint` on the changed packages/files — 0 errors, 0 warnings in changed
  files.
- `git diff --check` — clean.

## Evidence classification

- Unit: harness contract tests, harness-t3 translation tests, product-domain
  tests, ProductRun behavioral tests (fake harness + memory/file SQLite).
- Protocol simulation / local integration: the four server integration
  scenarios, including `harnessDispatch` (real engine + scripted provider).
- Real authenticated provider run: BLOCKED — the machine's
  `~/.codex/config.toml` still fails `codex app-server` config parsing
  (`service_tier = "default"`), and the Codex usage window is limited. Not
  fabricated; the product dispatch path is proven to the engine boundary.

## Limits

- The custom UI and AI coordinator do not exist in this slice; nothing here
  claims a shipped cockpit or a model-based controller. The controller remains
  the deterministic interpreter from the domain.
- Question answering sends a single generic `answer` value; native callback
  question ids are not yet mapped per question.
- Run events are persisted via a pull-based `refreshRun`/`reconcile` surface,
  not a background subscription; the harness `streamEvents` contract exists and
  is translated, but the run service does not yet consume it.
- A live provider run through this exact path remains blocked by the operator's
  config; re-run once unblocked.

## Next

- Operator UI connected to the run endpoints (NEXT.md item 3).
- Re-run the live Codex scenario through the product dispatch path after the
  config/usage window clears.
- Continue from the local successor checkpoint to be recorded on commit.
