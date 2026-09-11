# Coordinator, background events, verification, and workspace — 2026-09-11/12

Continuation of `sessions/2026-09-11-harness-dispatch.md`. The successor is at
`codex/t3-foundation`; this slice replaces the deterministic parser's production
use with a model-driven coordinator, adds server-owned background run
processing and a verification service with acceptance gates, and builds a
custom Review Workspace interface.

## What was built

### Model-driven coordinator

- `packages/product-domain/src/coordinatorProposal.ts`: the versioned
  structured proposal schema (`CoordinatorProposal`, `schemaVersion: "1"`), a
  deterministic parser (`parseCoordinatorOutput`) that rejects unknown
  envelope/proposal keys and strips fenced code blocks, and
  `proposalToStructuredPlan` that resolves every step's exact provider/model
  against the server catalogue (never silent substitution) into an
  approval-gated draft `StructuredPlan`. Model output is untrusted: malformed,
  self-approving, raw-command, and prompt-injection outputs are rejected or
  neutralized deterministically (tested).
- `packages/product-store/src/Coordinator.ts` + `CoordinatorLive.ts`: the
  coordinator service. Each turn runs as a harness session with the exact
  user-selected coordinator provider/model (validated against the live
  catalogue). The durable conversation (messages + planning state) persists
  separately from the approved immutable plan. A `CoordinatorContextSupplier`
  seam supplies server-derived context (project, git status, check
  definitions, plan/run summaries, catalogue).
- `apps/server/src/product/coordinatorContext.ts`: the live supplier.
- HTTP: `POST /api/product/conversations/start`, `POST
  /api/product/conversations/message`, `GET
  /api/product/conversations/:conversationId`, `GET /api/product/providers`.

### Background run processing

- `packages/product-store/src/RunEventConsumer.ts`: a server-owned consumer
  that catches up in-flight runs (restart windows), subscribes to the harness
  event stream per active run, persists normalized events idempotently (event id
  primary key), advances the run state machine durably, and releases leases on
  every terminal outcome. It never resends a completed operation and recovers
  from temporary stream failure by re-subscribing. `RunEventConsumerDaemonLive`
  is composed into the server.

### Verification service

- Improved `runTrustedCheck` (product-domain): bounded stdout/stderr, timeout
  kills the complete process tree (taskkill on Windows, process group on POSIX),
  a traversal guard refuses a check directory outside the registered worktree,
  and a timed-out or failed check never passes.
- `apps/server/src/product/gitEvidence.ts` + `verification.ts`: the
  `Verification` service inspects the exact worktree, records current HEAD, a
  deterministic diff fingerprint, changed files, conflicts, and runs only
  server-owned trusted check definitions by ID. `canAccept` gates human
  acceptance on terminal completion, evidence current to the Git state, passed
  required checks, and no unresolved conflicts or blocking review findings.
  Technical completion never creates acceptance.
- HTTP: `POST .../runs/:planId/:stepId/verify`, `GET .../evidence`, `GET
  .../acceptance-gate`, `POST .../review-findings`; `saveAcceptance` enforces
  the gate for acceptance and always allows rejection with a note.

### Custom interface

- `apps/web/src/routes/workspace.tsx` + `features/workspace/`: a dedicated
  `/workspace` route with a custom Review Workspace shell (not a T3 chat
  clone): Command (coordinator conversation, model selector, project id),
  Plan (approve/reject/revise with the durable fingerprint), Run (start steps,
  run state, question/permission answers, cancel), and Verify (evidence,
  changed files, checks, conflicts, acceptance gate, accept/reject). Uses the
  authenticated product HTTP endpoints; the design system uses the app tokens
  and dense, calm layout.

## Verification (focused)

- harness 4/4, harness-t3 6/6, product-domain 81/81 (68 + 13 new coordinator/
  trusted-check), product-store 60/60 (26 run + 11 coordinator + 7 consumer +
  existing).
- Server integration (real engine, SQLite, git, harness, authenticated HTTP,
  scripted provider): productHttp, durableDispatch, verticalSlice,
  harnessDispatch (plan → approve → one turn → completion → verify → gate →
  accept), coordinatorHttp (coordinator → draft plan → self-approval rejected),
  verification (fingerprint, staleness, unregistered checks, conflicts,
  acceptance gates) — 9/9 pass (run with `--no-file-parallelism`; a parallel
  run occasionally flakes on shared temp dirs and re-passes).
- Web: WorkspacePage tests 4/4; `@t3tools/web` typecheck passes.
- Server and all changed-package typechecks pass; `git diff --check` clean.

## Evidence classification

- Unit: coordinator proposal/service tests, background consumer tests,
  verification tests, trusted-check process tests, interface render tests.
- Protocol simulation / local integration: the six server integration
  scenarios including the full-stack harnessDispatch chain.
- Real authenticated provider: BLOCKED — `~/.codex/config.toml` still fails
  `codex app-server` config parsing; not fabricated.

## Limits

- The custom UI and AI coordinator exist but the interface is a functional
  prototype, not a finished product; the coordinator remains a deterministic
  interpreter + model-proposal path (no fully autonomous model controller).
- Real-provider proof through the product path remains blocked by the operator
  config; re-run once fixed.
- The `/workspace` client uses cookie auth (same-origin browser primary);
  cross-origin/bearer environments are not yet wired to the product API.
- Question answering sends a single generic answer value for native callbacks;
  per-question id mapping is not yet surfaced in the UI.

## Next

- Independent review by a different frontier model (do not self-clear).
- Fix the operator `~/.codex/config.toml` and re-run the real-provider
  vertical slice through the product path.
- Continue from the local successor checkpoint to be recorded on commit.
