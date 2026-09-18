# Current state

Last updated: 2026-09-17

## September 17 — review-surface correctness, Codex diagnosis, security and schema gates

Commits in `review-workspace-next`, in order. Full detail:
`sessions/2026-09-17-review-surface-security-gates.md`.

- **`d1487d849` — one merge-readiness truth, and the review surface is mounted.**
  `reviewDetail` previously computed a weaker verdict than `canAccept`: it only
  looked for a check result explicitly marked `failed` and ignored evidence
  staleness, run state, and required checks that never ran, so the surface could
  offer an acceptance the gate would refuse. Both now come from one
  `readinessReasons` computation and are asserted equal by test. The review
  payload also carries the step's `requiredCheckIds` and current per-file
  working-tree status.
  On the web side the review-detail panel existed but **was never mounted**, and
  an older panel of the same exported name shadowed it. The real panel is now
  the single review surface in the Verify tab, driven by `useReviewDetail` over
  the selected run; the duplicate is gone. Required/advisory now follows the
  step contract rather than a global definition flag, a required check with no
  result reads `not run`, rejection is no longer disabled when the change is not
  merge ready, "Re-verify" re-runs verification against Git, and the file list
  has working-tree status, filtering, arrow-key navigation, and per-row
  accessible names.
- **`9d2095a1a` — the recorded Codex `thread/start` schema mismatch does not
  exist.** Probing the installed `codex app-server` (codex-cli 0.125.0) with the
  exact params the product builds returns a valid reply that decodes into the
  runtime's metadata. The real failure is the host's `~/.codex/config.toml:8`
  (`service_tier = "default"`, which 0.125.0 rejects); the app-server then
  refuses every thread operation with `-32600 failed to load configuration`.
  Supplying a valid `service_tier` made the same request succeed. The config
  file was not modified — it is the developer's environment. `openCodexThread`
  now reports what happened, that no model was contacted, and the exact position
  and reason to correct.
- **`2d35bfed7` — a product database written by a newer build is refused.** The
  migrator only applies migrations it is missing, so an older build opening a
  newer database proceeded silently against a schema it does not understand.
  Opening now fails closed naming the offending migration ids.
- **`f1c66d925` — non-loopback bind refused; auth coverage gated.** `host` came
  from flags/env/bootstrap unvalidated, so a non-loopback value would serve
  approvals, dispatch, worktree writes, and human acceptance on a reachable
  interface. The product surface now refuses to start and names the configured
  host; a wildcard bind counts as reachable. Scoped to the product surface, so
  the T3 foundation's own remote capabilities are untouched. A separate test
  walks the declared API and asserts all 46 endpoints — and all state-changing
  endpoints — carry `EnvironmentAuthenticatedAuth`.

- **`a3d24a76d` / `504776221` — the workspace had never been loaded in a real
  browser, and four defects were hiding there.** `/workspace` did not render at
  all (a type re-exported in a value position throws at runtime). The workspace
  polled a hardcoded `project-1` that cannot exist, 404ing every 4 s. The
  identity frame named a different run than the evidence beneath it. And every
  void-returning endpoint — approval, acceptance, cancel, recovery decisions,
  question/permission answers, reviewed markers, worktree archive/restore —
  threw *after* succeeding, because the client treated an empty successful body
  as a failure. Also: verification refusals returned 500 instead of 400/404, the
  Verify tab could not open a completed or failed run, and the selected file's
  diff was never fetched until clicked.

### Verified in a real browser on 2026-09-17

Against a purpose-built scratch repository, an isolated `--home-dir`, and real
Git evidence:

- The review surface renders summary, merge readiness with concrete reasons,
  changed files with working-tree status and filtering, one-file-at-a-time diff
  with an explicit full-diff view, checks, findings, activity, and acceptance
  history — at 900px and desktop width with no horizontal scroll.
- `reviewDetail.mergeReadiness.reasons` equals `acceptanceGate.reasons`, before
  and after evidence went stale.
- Editing a reviewed file reset its hash-bound marker automatically.
- Diff traversal and out-of-change-set paths refused with 400; no content leaked.
- Accept disabled with an accessible reason; Reject and Re-verify stay enabled.
- Approval fails closed without the server-computed plan fingerprint; the
  browser never computes it.
- Projects, runs, and evidence survived a server restart.
- The server binds `127.0.0.1` only.

- **`bbfe184af` — both performance risks closed, measured against real
  repositories.** `projectOverview` over 21 worktrees and 20 work units went
  6992 ms → **2859 ms**; `verifyRun` over a 500-file change set went 23495 ms →
  **1001 ms** and `reviewDetail` 23027 ms → **1056 ms**. Worktree inspection and
  staleness now run concurrently and are computed once per worktree, and
  `changedFileIdentities` takes the whole change set from one `git diff HEAD`
  instead of a process per file. Both budgets are committed as benchmarks.
- **`2a79b0343` / `95c271e4a` — trusted-check gating could not actually be
  used.** `PlanStepWire` carried no check contract, so a plan saved through the
  product's own API had `requiredChecks` silently stripped and acceptance gated
  on nothing. Advisory checks did not exist at all: only the required list was
  ever executed, so the review surface's Advisory section could never populate.
  Both fixed, and a wire round-trip guard then caught a second instance of the
  same class (`timedOut`/`durationMs` dropped from check results). A check's
  captured `stdout`/`stderr` stay off the wire deliberately, now asserted.

- **`6332ad3cc` — a silent run was invisible.** A dispatched run whose provider
  stops reporting stayed `running` indefinitely with no terminal transition, no
  error, and no attention item, so a stuck run looked exactly like a working
  one. Reproduced on two independent server instances. The run state stays
  `running` deliberately — the product cannot prove the agent stopped — but the
  overview now reports a `stalled` attention item with how long it has been
  silent and that cancelling is available.
- **The documented local-beta path is proven end to end**: `serve` on a fresh
  `--base-dir` (loopback only), `pair`, the OAuth token exchange, `project add`,
  the authenticated product API, and project/plan/run/evidence surviving a
  restart onto a different port. Codex reports `ready` with 5 models when
  started with `T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"`.

### Still unproven after this session

The real multi-agent pipeline (one approval → two implementers in separate
worktrees → dependent reviewer → trusted checks → restart → human acceptance)
was **not** exercised: Codex is blocked by the operator's own
`~/.codex/config.toml:8`, Claude hit a ~13-day usage limit mid-run, and the
OpenCode server is not running. Trusted checks were never run against real
evidence, and no run reached `completed` with current evidence, so a genuine human
acceptance was never performed. Trusted checks are covered against real
processes at the service level but have not run in a browser session, a
500-file change set has not been rendered in a browser, and clean local-beta
packaging startup was not re-verified.

## September 13 (evening) — adaptive workspace integration and review-detail backend

Commits in `review-workspace-next`, in order:

- **`d032a0616` — framework-to-plan HTTP construction.** `POST
  /api/product/frameworks/:frameworkId/build` turns the latest framework
  version plus the live catalogue into an approval-gated draft plan (implementer
  writer steps with isolated or shared worktrees and a reviewer dependent on
  them), saves it, and returns it with its server-computed fingerprint. This is
  the construction path the real fan-out scenario and the framework-builder
  surface use. Tests cover the build over HTTP, the 64-char fingerprint, and a
  missing model stopping the build (no silent substitution).
- **`cbb91aa5a` — unique isolated branches/worktrees per step.** `harness-t3`
  `createWorktree` now creates the branch (newRefName) from HEAD instead of
  passing an unborn ref, and the run's isolated-worktree resolution passes a
  unique, ref-safe branch per step (`<planId>-<stepId>`), so parallel
  implementers never collide on a branch or worktree path.
- **`121daed6b` — reconciliation regression tests** independently verifying the
  two commits above: deterministic ref-safe per-step branches, a
  worktree-creation failure holding no writer lease and never contacting the
  provider, real-git proof that `git worktree add -b` refuses to overwrite an
  existing branch, porcelain parsing, and the framework-plan build over HTTP.
  The fake harness gains a `failCreateWorktree` injection; `HarnessError`
  gains a `worktree-creation-failed` kind.
- **`deee883af` — review-detail backend.** The authenticated review surface for
  a run: `GET /api/product/runs/:planId/:stepId/review` returns the latest
  evidence, per-file reviewed state (current/stale), and a merge-readiness
  verdict (conflicts, failed required checks, unresolved blocking findings);
  `POST .../diff { path }` serves one file's unified diff and refuses any path
  outside the verified change set (traversal-proof), with untracked files as a
  new-file diff; `POST .../files/reviewed { path, reviewed }` marks a file as
  reviewed bound to the current patch hash (migration 10 `review_reviewed_files`)
  and reconciles on re-verification — a marker whose patch changed, or that left
  the change set, is reset. Tests cover diff path-escape refusal and
  reviewed-marker reset/re-stick/unmark.
- **`322cfe758` — adaptive workspace integration (Slice 1).** The adaptive
  workspace V2 module was cherry-picked onto `codex/t3-foundation` (four commits
  `d76e1b4fe` → `74a61c1a7`, new files only; the isolated adaptive worktree is
  preserved at `74a61c1a7`). The fail-closed `factsAdapter` stub is replaced by
  a real mapping from the authenticated product wire types into
  `AdaptiveWorkspaceFacts`; the recipe and policy engine stay wire-type free.
  `AdaptiveWorkspaceSurface` is mounted as the principal `/workspace` surface
  with adaptive/standard modes, resettable overrides, a fixed safety frame
  (identity, authoritative status, verified-evidence vs agent-claim separation,
  required next action, screen-reader live status) and submission-guarded
  approval/cancel/recovery/verify/acceptance callbacks. Awaiting-approval
  attention items now carry a **server-computed plan fingerprint** so the
  operator approves the exact plan they reviewed. Panels are extracted into
  `workspacePanels.tsx`; the page stays composition. Baseline adaptive tests
  remain at 60/60; web workspace suite 11/11.

## T3 successor continuation

New product development now targets `C:\Users\madha\projects\review-workspace-next`
on `codex/t3-foundation`. The original implementation below is historical and
remains preserved at `07e3c3f`; its backup is
`C:\Users\madha\projects\backups\review-workspace-20260907.bundle`.
The successor has the T3 foundation, the provider-neutral harness boundary,
durable product storage, production dispatch, a model-driven coordinator, a
background event consumer, a verification service, a custom `/workspace`
interface, and a **durable approved-pipeline scheduler** (Checkpoint 2). The
**real-provider vertical slice (Checkpoint 1) is COMPLETE via OpenCode**:
a real opencode agent produced a coordinator proposal, the approved plan was
dispatched, edit permissions were answered, and the provider's git change was
verified and accepted end-to-end through the product path. The UI is a
functional prototype. Do not describe it as a shipped cockpit or a completed
migration.

## September 13 — Phase 1: deterministic failed-dispatch recovery and env-only credentials

Commit `b0f071c80` in `review-workspace-next`. Phase 1 removes the
launch-blocking failure modes:
- **No run is ever stranded in `dispatching`.** A known pre-delivery failure —
  session creation failure (window 1), failure after session creation but
  before delivery (window 2), or a confirmed message rejection — now
  transitions the run to a durable terminal **failed** state, marks the
  dispatch outcome, and **releases the writer lease**. This applies both on
  uninterrupted `startRun` and after restart (window 1/2 retry reaches the
  same decision). No path requires manual SQLite edits.
- **Ambiguous delivery is never resent.** When the product cannot prove
  delivery (window 3), the run enters `needs-recovery-decision` and keeps the
  lease. A new `POST /api/product/runs/:planId/:stepId/recovery` endpoint
  (`{decision: resume|fail|complete|cancel, reason}`) lets the operator confirm
  delivery (resume, records message-accepted and continues the same session) or
  terminate the run; every decision is persisted as a `recovery-decision`
  event with the reason and is visible through the API and the `/workspace` UI
  (a dedicated recovery-decision block in the run panel).
- **Tests for every delivery window.** 32 `ProductRun` unit tests plus a
  product-HTTP integration test: pre-delivery failure durability + lease
  release, confirmed-rejection terminal failure, ambiguous → recovery +
  lease-held, recovery decisions (resume/fail and refused-when-not-pending),
  provider-session-disappearance → recovery, and a fresh-store restart that
  resolves a stranded dispatch to the same terminal failure with duplicate-send
  assertions.
- **OpenCode credentials moved out of settings and rotated.** The external
  opencode server password is loaded from the `OPENCODE_SERVER_PASSWORD`
  environment variable (a local secret file outside the repo; the settings
  field is only a legacy fallback). The previous credential is invalidated.
  `redactSensitiveText` scrubs authorization headers, bearer tokens, and
  password-like values from provider diagnostics. Regression tests prove
  framework exports, normalized events (including `recovery-decision`),
  provider payloads, and diagnostics carry no credentials.
- **Test results.** product-store + product-domain + harness + harness-t3 +
  server product integration + credential redaction + web workspace: 154
  passed, 1 skipped. One unrelated pre-existing orchestration checkpoint-revert
  integration test (`orchestrationEngine.integration.test.ts`) times out on
  this machine both with and without the Phase-1 changes (git-ref trimming on
  Windows); it is not a regression.
- **Environment note.** Processes launched from a terminal session are killed
  when that session ends, so a full real-server verification (external opencode
  server + T3 server + probe) must run in a single shell invocation. Verified
  in one invocation: rotated password accepted, old password rejected, and
  `opencode status=ready` through the product providers API with the env-loaded
  credential.

## September 13 — Phase 2 (backend): project-first review surface

Commit `216fa3f20` in `review-workspace-next`. A new `ProjectReview` service
(server-owned, over the harness + durable store) gives `/workspace` a
project-first surface:

- **Worktrees + live Git state.** For a registered project it lists the
  repository's worktrees (native `git worktree list --porcelain`) with current
  branch, short HEAD, dirty count, and ahead/behind (native git, `shell:
  false`). Paths are canonicalized (forward slashes) so comparisons are
  Windows-safe.
- **Runs linked to each worktree** with evidence staleness (latest evidence
  fingerprint vs the current Git fingerprint) and acceptance outcomes.
- **Attention items** derived per run/plan: awaiting-approval, blocked-on-
  question/permission, needs-recovery-decision, failed, stale-evidence,
  completed-but-unaccepted, and awaiting-approval plans.
- **Archive/restore** are persisted read-and-restore flags (migration 9,
  `review_archived_worktrees`) that never delete, reset, clean, or overwrite a
  worktree. Archive validates the worktree belongs to the project's repository.

HTTP: `GET /api/product/projects/:projectId/overview`,
`POST .../worktrees/archive` and `.../worktrees/restore`, all authenticated.
Tests: 3 ProjectReview integration tests over a real temp Git repo + worktree
(list/state/linkage/attention, archive/restore never-touch-disk, blocked +
awaiting-approval attention), plus route-layer smoke assertions in the product
HTTP integration test. Focused suites green; the interface integration (Phase 2
UI / Phase 3) is next.

The **interface integration** followed in commit `e89dc1bd1`: a **Projects tab**
in `/workspace` gives project-first navigation — a project rail (workspace root
+ id) and, for the selected project, a review surface built on the overview API:
attention items with clear next-action labels, worktrees with live Git state
(branch, short HEAD, dirty count, ahead/behind, archived flag), runs with
evidence-staleness and acceptance badges, and an Archive/Restore flag toggle
that never deletes or cleans a worktree. Three `ProjectsPanel` tests cover the
rail, git-state badges, attention, archive labeling, and the empty state. This
completes the Phase 2 backend + interface integration at the current prototype
level; per-file diff and merge-readiness surfaces remain on the Phase 3 list.

The September 12 session progressed Checkpoints 1 through 4 and cleared the
live-provider block:

- **Checkpoint 1 (real-provider vertical slice) is COMPLETE via OpenCode.**
  The earlier provider blocks were worked around and fixed. Codex turns still
  fail on an upstream T3↔codex `thread/start` schema mismatch (fork
  incompatibility, not a product defect). Claude was session-limited. **OpenCode
  was enabled in T3** against a **persistent external opencode server** on
  127.0.0.1:41902 (schtasks task `t3-oc-server`; Basic auth
  `opencode:<password>`). The external-server password is **rotated and loaded
  from the `OPENCODE_SERVER_PASSWORD` environment variable** (a local secret
  file outside the repo, never in settings.json, context, logs, or exports; see
  the Phase-1 entry below). The root cause of the implementer stall was found:
  T3 spawns a per-session opencode server bound to the session scope that dies,
  and coordinator-proposed plan step targets lacked `projectId`, so
  `harness.createSession` failed with `invalid-input` and the durable-dispatch
  path left the run stuck in `dispatching` with a held lease. Fixed in commit
  `27ac8f894`: `proposalToStructuredPlan` now pins the conversation's
  `projectId` on every step target (matching the framework-routing path). The
  full slice then completed: real opencode coordinator proposal
  (`plan-conv-oc4-20260911193532-1`) → approved by fingerprint → implementer
  dispatched on `fireworks-ai/accounts/fireworks/models/deepseek-v4p1-flash` →
  edit permissions answered (`acceptForSession`) → provider edited `main.py`
  (`multiply`) + `README.md` → run `completed` → verify fingerprint
  `9a6ce27a…ee8f1` over `README.md,main.py` → acceptance gate allowed →
  acceptance recorded. The self-contained slice script `run-slice-opencode.ps1`
  now auto-answers run permission requests.
- **Phase 1 (recovery + credentials) is COMPLETE** (commit `b0f071c80`). See the
  September 13 entry below for the deterministic failed-dispatch recovery model
  and the env-only opencode credential handling.
- **Checkpoint 2 (automatic approved pipeline execution) is complete.**
  A `PipelineScheduler` + daemon dispatches every dependency-free step on
  approval, starts dependents only after prerequisites complete, runs
  independent steps concurrently in separate worktrees, records a dispatch
  failure as a failed step so downstream is blocked, persists the plan-level
  pipeline lifecycle (migration 5), survives restart without losing/repeating a
  step, waits on question/permission gates, cancels without claiming rollback,
  and never creates human acceptance (commit `14f08f447`). Endpoints:
  `POST /api/product/plans/:planId/start`, `GET .../pipeline`, `POST
  .../cancel`; `saveApproval` auto-starts the pipeline. Six scheduler unit
  tests + a full HTTP integration test prove fan-out, dependency waiting,
  failed-dependency blocking, restart safety, cancellation, and one-approval
  launch.
- **Checkpoint 3 (versioned frameworks) is complete.** `FrameworkDefinition`
  (product-domain) pins exact or capability-based model selectors for planner,
  prompter, implementers, reviewer plus stages, worktree strategy, permissions,
  approval gates, trusted checks, question routing, retry/timeout, correction
  routing, and fallback. `buildFrameworkPlan` turns a framework into an
  approval-gated draft plan against the live catalogue; missing/unavailable
  models stop at plan preview (no silent substitution); single-shared
  frameworks route every writer to one worktree. Durable store migration 6
  (`review_frameworks` keyed by framework_id+version; re-writing a version is
  refused). HTTP: `POST/GET /api/product/frameworks`,
  `GET /api/product/frameworks/:id`. Definitions carry no credentials by
  construction (commit `5c367f7ee`).
- **Checkpoint 4 (questions + correction loop) is complete at the backend.**
  Multi-question provider requests now preserve every native question id and
  options in the normalized question event; answers return per question id to
  the native callback (no more single generic answer; the original task is
  never resent). `POST .../runs/:planId/:stepId/correction` creates an
  explicitly linked draft correction plan reusing the exact registered
  worktree (`parentRunId`/`parentStepId`) and links the addressed findings, so
  a corrected blocking finding no longer blocks acceptance; after the
  correction run changes the worktree, prior Git/check evidence is stale and
  must be regenerated; reviewer text never clears evidence or accepts (commit
  `c6497daaf`).
- **Checkpoint 8 packaging doc is written.** `docs/internals/
  review-workspace-local-beta.md` covers prerequisites, provider auth
  diagnostics, data-directory behaviour, migrations, startup/shutdown/restart/
  recovery, known limitations, MIT attribution, and a release checklist. Live
  checks recorded: loopback-only bind (127.0.0.1), unauthenticated product API
  refused (401), shell response ~18 ms (commit `e99e8f0d8`).
- **UI and project-first additions (evening).** `/workspace` guards on auth
  (`b908ae380`), surfaces every native question, shows a live pipeline panel
  with resume/cancel in place of per-step start buttons (`4bcf0e02e`), and now
  lists authenticated projects and selects the project from the live catalogue
  (`559a436ce`). Web 4214/4214, server 11/11.

The September 12 **independent audit** (Checkpoint 0) independently verified
the claimed implementation and ran the existing focused tests before any
extension. All audit claims passed; three material defects in the durable
product store were confirmed and fixed in commit `79a76df55`: (1) latest
evidence could resolve to a stale capture when `captured_at` tied
(`loadEvidenceByRun` now orders by insertion `rowid`, fixing a reproduced
acceptance-gate failure on legitimate re-verify); (2) the writer-lease
pre-check/insert race surfaced a generic store error instead of the typed
`writer-held` (unique-violation retry added); (3) `savePlan` could overwrite
an approved plan at rest (now refused; a stale-approval test now simulates a
mismatched approval fingerprint). The Codex config problem (`service_tier =
"default"`) is confirmed still present; T3's `T3CODE_CODEX_LAUNCH_ARGS` / codex
`launchArgs` allow the `-c service_tier="fast"` override per launch without
touching the operator's config. Claude Code 2.1.263 and opencode 1.18.29 are
installed alternatives. See `sessions/2026-09-12-independent-audit.md`.

The September 11/12 slice adds the **model-driven coordinator, background run
processing, verification with acceptance gates, and a custom Review Workspace
interface**. The deterministic parser is no longer the production coordinator:
`Coordinator` (product-store) runs through the harness with the exact
user-selected provider/model, produces a versioned structured proposal parsed
deterministically (self-approval, raw-command, and prompt-injection attempts
rejected), and converts it into an approval-gated draft plan with the durable
conversation stored separately from the immutable approved plan.
`RunEventConsumer` advances runs from the harness event stream without UI
refreshes (idempotent, restart-resuming, lease-releasing on every terminal
path). The host `Verification` service records git evidence, diff fingerprints,
conflicts, and trusted-check results (safe process handling), and gates human
acceptance on terminal completion, current evidence, passed required checks,
and no unresolved conflicts or blocking findings. A `/workspace` route in
`apps/web` provides Command, Plan, Run, and Verify surfaces. Deterministic
integration tests prove the full stack over the real engine, SQLite, a real Git
worktree, the harness boundary, and authenticated HTTP with a scripted
provider. The live-provider criterion remains blocked by the machine's
`~/.codex/config.toml`. See
`sessions/2026-09-11-coordinator-workspace.md`. Remaining in the active plan:
independent review, then a live vertical slice, then multi-provider work.

The September 11 (second) slice adds the **provider-neutral harness boundary**
and **production dispatch execution**. Two new packages — `@review-workspace-next/
harness` (the provider-neutral contract, zero T3 imports) and
`@review-workspace-next/harness-t3` (the T3 implementation translating T3
services/contracts onto the contract) — make the product depend on a harness
contract instead of T3 orchestration types; `product-domain` imports its
catalogue from the harness and still has no T3 imports. `ProductRun` is the
production execution service: validated stored approved plan → server-derived
catalogue/dependency checks → durable writer lease → durable dispatch intent →
harness session → exact approved message with a stable operation id →
normalized events → ten-state run machine → terminal outcome and lease release,
with atomic approval writes and restart-window reconciliation that never
resends a delivered turn. The authenticated HTTP surface gains run endpoints,
and an integration test runs the full path over T3's real engine, SQLite, a
real Git worktree, the harness boundary, and HTTP with a scripted provider,
proving exactly one provider turn. The live-provider criterion remains blocked
by the machine's `~/.codex/config.toml`. See
`sessions/2026-09-11-harness-dispatch.md`. Remaining in the active plan: the
operator UI, then a live vertical slice, then independent review.

The September 11 slice composes that durable store into the running server and
exposes the plan/approval/dispatch flow through a real HTTP surface:
`packages/product-store/src/http.ts` defines the wire contract (`ProductHttpApi`,
13 endpoints under `/api/product/*`, all gated by `EnvironmentAuthenticatedAuth`)
and typed product HTTP errors; `apps/server/src/product/http.ts` implements the
handlers against the store with the host's orchestration scopes; and
`apps/server/src/server.ts` wires the product branch into `makeRoutesLayer`
(requirement-self-contained via `PersistenceLayerLive`, so no leak into the CLI
command tree). An end-to-end HTTP integration test proves save plan → approve →
prepare dispatch → duplicate-409 → reconcile over a real ephemeral server. The
`saveApproval` handler transitions the stored plan through the domain state
machine (`applyApproval`, new, with tests) so dispatch validates the embedded
approval. See `sessions/2026-09-11-product-http-surface.md`. Remaining in the
active plan: the operator UI, then a live vertical slice, then independent
review.

The September 10 slice adds the **durable product store** as a new package
`@review-workspace-next/product-store` composed into the T3 host: plans,
approvals, check definitions, evidence, human acceptances, canonical-path
worktree leases, and dispatch records all persist in the host's SQLite via the
store's own migration table (`review_migrations`). Dispatch validates the
stored approved plan, holds a durable writer lease, pins the exact
provider/model, and records the dispatch so replay and duplicate-command
behavior are provable. See `sessions/2026-09-10-durable-host.md` and `NEXT.md`.

The September 8 slice adds actual trusted-check process execution and binds
results to their approved definition as well as their diff. The integration
test now executes a Git check instead of constructing a passing result.
Durable host integration, a plan/review UI, and a live provider run through that
UI remain required. See `sessions/2026-09-08-t3-verification.md` and `NEXT.md`.

The product pivoted to a **multi-agent command center** on 2026-09-01. The
architecture is frozen by `LAUNCH_CONTRACT.md` (pivot freeze), the control
design is in `CONDUCTOR.md`, and the reasoning is in `DECISIONS.md`.

**Everything below is the review half, and all of it still works.** It is now
the verification side of a two-half product rather than the whole of it. The
control half — conductor schema, core, adapters, command interface — is
**designed and frozen, and seven slices are implemented**: the
`@review-workspace/conductor-schema` package exists at `0.2.0` with its types,
JSON Schema, and contract tests; `@review-workspace/conductor-core` (0.1.0)
defines the `AgentAdapter` contract, the scripted `FakeAdapter`, the
SQLite-backed `ConductorStore`, the policy engine, the **controller**, and a
**twelve-point provider contract** checklist; the host composes
`ConductorService` behind `--conductor` and can wire the real Codex provider
(`--codex`); the web application has an **operator cockpit** plus the review
half as its Verify surface; `@review-workspace/codex-adapter` drives the
official `codex app-server`; and `@review-workspace/claude-adapter` +
`@review-workspace/opencode-adapter` are **contract-complete adapters proven
by protocol simulation** (their real backends are blocked on this machine —
documented). **The provider-diversity slice is the seventh slice; the beta
gate report is in `context/BETA_GATE.md`, and the canonical real-run record is
`docs/dogfood-ledger.json`**, machine-derived by `scripts/dogfood-matrix.mjs`:
30 real provider runs across Codex/OpenCode/Claude recorded on 2026-09-06 (see
the provider-diversity handoff). The pre-upgrade 7-run Codex record was
superseded by this JSON ledger.
cell, which the ledger records as unverified because no raw output was
retained).

The pre-pivot product is preserved at tag `pre-pivot-checkpoint` (`29ca8d1`) and
remains independently buildable.

Published at `https://github.com/Mvkd108/review-workspace`. The GitHub prerelease
`v0.4.0-beta.0` is the last published artifact; nothing is on npm, and the
`@review-workspace` scope is still unreserved.

## Working behavior

- Apache-2.0 pnpm/TypeScript workspace with public schema, adapter API, Node
  daemon/CLI, React desktop application, OpenAPI document, and JSON Schema.
- Unmanaged worktree registration for Codex, Claude Code, Cursor, or other tools.
- Native Git inspection for branch/base identity, dirty state, committed and
  untracked changes, ahead/behind counts, diffs, fingerprints, and non-mutating
  merge-tree conflict checks.
- Deterministic reason-first risk ranking. The internal numeric score is never
  rendered by the web application.
- Host-owned SQLite gate definitions, structured `shell: false` execution,
  environment allowlisting, output limits, timeouts, definition hashing, exact
  diff fingerprint binding, stale-result detection, and unchanged-result reuse.
- `.review-workspace-gates.json` is read only as a hash-stamped proposal. A user
  must explicitly approve it before the host persists or executes the gate.
- Ranked queue, evidence panels, unified diff, reviewed-file tracking, trusted
  gate management and logs, ordered SSE snapshots, and watched reconciliation.
- The HTTP server starts before the first Git pass, so the shell is available
  almost immediately; reconciliation runs in the background and publishes
  ordered partial snapshots as each work unit completes.
- Filesystem changes reinspect only the affected worktree, coalesced and
  debounced by path. Git inspection is bounded to four concurrent processes.
  Agent activity re-derives on a periodic timer from cached Git evidence, so
  `working` decays to `stalled` without reinspecting every worktree.
- Snapshots expose `status` (`fresh`/`inspecting`/`stale`) plus `inspectedAt`
  and `staleReason`. A change awaiting reinspection, a degraded watch path, or
  a failed inspection marks the workspace `stale` so readiness is never
  presented as current on stale evidence. Degraded watch paths fall back to
  periodic Git polling.
- Review detail has five tabs — Summary, Files, Diff, Checks, Activity — with a
  fixed header and tab bar while the content region scrolls independently.
- The Files tab paginates large change sets (100 per page) and filters by
  reviewed status, file status, directory, and risk surface. The Diff tab shows
  one file at a time with previous/next navigation and an explicit Unified diff
  secondary view; per-file diffs are loaded on demand through
  `GET /work-units/{id}/diff?file=<path>`, which refuses anything outside the
  change set, so traversal is impossible and no Git operation mutates the repo.
- A reviewed marker is valid only while the patch it reviewed is unchanged: the
  host hashes each changed file during inspection and resets the marker when the
  content changes or the file leaves the change set.
- The web app is decomposed into feature directories under `apps/web/src/features`
  (workspace-queue, review, gates, activity, registration) with shared components
  under `components/`, a fixture registry under `fixtures/`, and styles split
  into tokens, layout, shared components, and per-feature stylesheets. `App.tsx`
  is primarily composition and data connection; the api is injectable through
  `ApiContext` so fixtures and tests substitute a stub.
- A fixture-driven development page (`?harness` URL) serves contract-state
  snapshots through an in-memory api, code-split out of the main bundle.
- React component tests run in jsdom with Testing Library, covering render,
  error, loading, selection, tabs, the registration dialog, and fixture
  integrity.
- The queue is attention-first: compact rows grouped by repository, five views
  with live counts (Needs attention, In progress, Ready, All active, Archived),
  keyboard search across task/branch/repo/agent/file paths, and one primary state
  plus one recommended next action per row. Archived work is hidden by default,
  never deleted, and browsable through `GET /api/v1/work-units/archived`, which
  builds lightweight views without Git inspection. Archive, restore, bulk archive,
  and an explicit Unregister (files untouched) are available from the queue and
  the detail pane. First-run onboarding and per-view empty states guide a fresh
  workspace.
- The trusted-check experience is guided and evidence-backed: per-repository setup
  with a pre-approval preview of the exact command, directory, timeout, and
  requirement; repository proposals are promoted but inert until approval and
  never auto-run; "Run required checks" runs each approved required gate in order;
  check results render five visually distinct states (missing, running, passed,
  failed, stale) with a controlled output drawer; and a blocked merge readiness
  always states the next required action. Merge ready is shown only from the host's
  readiness verdict, which requires Git and every required current check to agree;
  internal numeric risk scores never reach the UI.
- CLI refuses `--lan`; LAN access remains closed until Phase 0b security exists.
- CLI accepts pnpm's standalone `--` argument separator, so the documented
  root-level start command forwards host options correctly.
- Storage defaults to the OS application-data directory. A relative `--data-dir`
  resolves against the directory pnpm was invoked from (`INIT_CWD`), so the root
  `pnpm start -- --data-dir .review-workspace` command lands in the repository
  root rather than `apps/host`.
- The SQLite database carries an explicit schema version (`PRAGMA user_version`)
  with ordered migrations. A legacy 0.2.0 database upgrades in place without
  losing registrations, gates, runs, or reviewed state.
- Host-owned storage is refused inside an observed worktree, both when a
  registration would enclose the data directory and when the data directory is
  moved into an already-registered worktree. Paths are canonicalised through the
  native `realpath` before any containment or identity comparison, so a Windows
  8.3 short alias or a symlinked path cannot make the same directory compare
  unequal to itself. Before this, that guard could fail open and one repository
  could take two `repositoryId` values, orphaning its approved gates.
- Work units persist operator-controlled visibility (`active`/`archived`).
  Archive and unarchive hide or restore a registration without touching the
  worktree; bulk archive and a lightweight `GET /api/v1/work-units/archived`
  view complete the read surface.
- Read-only agent channel. Codex and Claude Code transcripts are discovered under
  `~/.codex/sessions` and `~/.claude/projects`, bound to a worktree by the `cwd`
  each session reports, and reduced to `working`, `stalled`, `idle`, or
  `unknown`. Only the file tail is read, results are cached by mtime, and the
  state is re-derived every pass so `working` decays to `stalled` on time alone.
  Privacy boundary (M7): sessions expose no message content, tool output, or raw
  transcript path — `sourcePath` was removed from the public `AgentSession` (a
  breaking schema change to `0.4.0-beta.0`), and a changed or unrecognized
  transcript format degrades to `unknown` rather than a guess.
- Agent activity is advisory and legible (M7). The web UI renders all four states
  as distinct pills, including a muted `no signal` pill instead of hiding the
  unknown state; `idle` is worded as a turn that *ended*, never as finished or
  correct; and the activity panel carries a standing note that a transcript only
  reports what the agent says it did, never affects merge readiness, and that
  Cursor is not observed because it does not write transcript files. The web
  shows only a bounded session id, never a transcript path. Codex and Claude Code
  reader fixtures cover realistic full turns, aborts, tool output, and unreadable
  formats.
- A worktree whose agent is mid-turn drops to the bottom of the queue; one whose
  agent stopped mid-turn is raised. Activity never affects merge readiness.
- The watcher survives an unreadable path instead of taking the host down.
- Open-source project surface: README covering both channels, a security policy
  with a threat model, contributing guide, code of conduct, changelog, issue and
  pull request templates, and CI running typecheck, tests, build, a packed-build
  smoke test, and the strict context check on Linux and Windows.
- `--version` and full `--help` on the CLI, both of which run without opening a
  database; the smoke test asserts this by pointing `--data-dir` at an empty
  directory and confirming no database file appears.
- Integration and negative-security suites (M8). End-to-end HTTP scenarios cover
  a clean first run, registration, archive/restore, gate-proposal approval,
  check execution and failure, stale results after an edit, reviewed-file
  invalidation, SSE streaming with disconnect and reconnect, an unavailable
  worktree, database migration plus restart, and a 500-file review. Negative
  tests cover CORS loopback-only enforcement, static and API path traversal,
  never-running unapproved commands, transcript leakage through the snapshot
  API, unsafe data locations, and the one-megabyte request cap.
- Accessibility and keyboard flow (M8). The web app is scanned with axe across
  key fixtures (color-contrast and layout rules are disabled under jsdom); the
  dialog manages focus — it traps Tab, closes on Escape, and returns focus to
  the trigger. Keyboard-flow tests drive search, queue rows, views, detail tabs,
  bulk-archive checkboxes, and the dialog entirely by keyboard.
- Release hardening (M8): the host builds with `tsconfig.build.json` (test files
  excluded) after wiping `dist`, and `copy-assets.mjs` clears the web bundle
  before copying, so a packed tarball contains only the CLI, its assets, and the
  schema documents — verified by `pnpm pack --dry-run` in the smoke test.

## Verification evidence

- TypeScript checks pass for the schema, adapter API, host, and web app.
- One hundred and seven host tests pass, covering CLI argument forwarding, risk
  evidence, exact gate binding, native Git inspection, clean-branch merge
  checks, unchanged gate reuse, stale invalidation, untrusted repo gate
  proposals, the store migration, the work-unit archive API including the
  archived listing endpoint, incremental reconciliation, the per-file diff
  endpoint with path-traversal refusals, reviewed markers that reset when a
  patch changes or a file leaves the change set, fourteen agent activity cases,
  the eleven end-to-end integration scenarios, nine negative-security
  scenarios, and the **operator cockpit loop** (controller plan endpoints,
  approval-before-dispatch, two dependent steps completing with Verify
  registration and linkage, human acceptance, correction runs, restart
  recovery) plus the **manual acceptance scenario** end to end over real Git
  worktrees.
- Observed live against eighteen registered worktrees: the workspace correctly
  reported the Claude Code session editing it as `working` with an open turn,
  demoted it to the lowest queue tier, and raised the matching attention item.
- Registering the worktree that previously killed the daemon now logs
  `Watch degraded to polling for one path` and the host keeps serving.
- The schema/OpenAPI version contract test passes.
- The production web build succeeds.
- A compiled-daemon smoke test returns HTTP 200 for the app, workspace API,
  JSON Schema, and OpenAPI document.
- Browser QA with a temporary real Git repository verified ranked evidence,
  corrected checkbox sizing, unified diff rendering, gate approval/execution,
  reviewed-file persistence, and live updates. Temporary QA data was removed.
- Strict context validation passes.
- Windows integration-test cleanup guarantees service shutdown, retries removal
  of temporarily locked SQLite directories, and uses a 15-second timeout.
- One hundred and thirty-three web tests pass, covering empty, healthy, blocked,
  working/stalled agent, no-signal, archived, unavailable, 500-file, all four
  check-state fixtures, pending proposals, running checks, the 19-unit
  multi-repository dataset, plus global error, loading, queue selection, view
  filtering and grouping, search, per-view counts, archive/restore/bulk archive,
  diff-tab switching, the registration dialog, queueMeta derivations, the four
  distinct agent state labels, the advisory and Cursor copy, the agent-privacy
  guarantee, trusted-check setup and preview, inert proposals,
  run-required-checks order, the five distinct check states, the output drawer,
  blocked-readiness next actions, evidence-gated "Merge ready", the fixture
  harness, axe scans with no critical or serious violations, and keyboard-flow
  coverage of search, queue rows, views, tabs, bulk selection, and dialog focus
  management. The command-center suite adds plan preview rendering, approval
  gating (a run refuses to start until every outstanding approval is granted,
  and a partially granted start is refused at the surface), refusal surfacing,
  answering a blocked run in the same vendor session with exactly the
  plan-required approvals, cancellation, restart-recovery surfacing with no
  resend action, live card updates from the conductor event stream, conductor
  availability detection against both a 404 and the SPA-shell response a built
  host returns, plan-model derivations, and axe scans of the approval and
  blocked-question surfaces. The command-center lifecycle suite (5 tests) pins
  the corrected run-timeline lifecycle: the empty-state node stays connected
  across the post-loading settle, loading precedes the empty state, the
  conductor event subscription and its timers clean up on unmount, and a run
  added to one stub never leaks into the next. This suite was added with the
  fix for the release-gate flake: `RunList` was defined inside `CommandCenter`'s
  render body, so every settle re-render remounted the run-timeline subtree and
  detached the "No runs yet" node mid-assertion; hoisting it to module scope
  keeps the subtree stable. The web suite passes 10/10 consecutive runs and the
  root `pnpm test` gate passes 5/5 consecutive runs under default parallelism.
- The M8 packed-install smoke test passes: `--version`/`--help` open no database,
  the compiled daemon serves the workspace API, the SPA shell, the JSON Schema
  and OpenAPI documents, unknown GET routes degrade to the SPA shell, and
  `pnpm pack --dry-run` for the host contains the CLI and its assets with no
  test artifacts.
- Shutdown is now race-free (M8 fix): `WorkspaceService.stop()` awaits any
  in-flight reconciliation before closing the store, so a background refresh can
  no longer touch a closed database during shutdown.
- The `@review-workspace/conductor-schema` package (0.1.0) typechecks, builds,
  and passes its three contract tests: the JSON Schema const matches the
  exported `CONDUCTOR_SCHEMA_VERSION`, the npm version matches it, and the
  approval vocabulary includes `final-acceptance`.
- The `@review-workspace/conductor-core` package (0.1.0) typechecks, builds,
  and passes six vitest cases covering the scripted-reply, per-event delay,
  question, failed, never-finishes, and call-log behaviors of the fake adapter,
  plus the executor's routing of `permission-request` events. Its build excludes
  test files, and vitest is scoped to `src` so compiled test copies never run
  twice.
- The `@review-workspace/codex-adapter` package (0.1.0) typechecks, builds, and
  passes 57 vitest cases: the five-test lifecycle contract run against both
  the FakeAdapter and the Codex adapter over the protocol test server; protocol
  simulation covering model discovery, exact selection, session start/resume,
  event streaming, permission and user-input requests, cancellation,
  disconnect-and-reconcile, malformed lines, unsupported capabilities and
  provider errors, the four restart windows (before dispatch, after dispatch
  before ack, after ack before completion, after completion), duplicate-event
  handling, and timeout diagnostics; plus unit coverage of the event mapping,
  approval answer mapping, diagnostics classification, and redaction.
- The `ConductorStore` registry follows the host store's conventions exactly:
  `node:sqlite` `DatabaseSync`, a `DATABASE_SCHEMA_VERSION` constant, an
  ordered `MIGRATIONS` array applied with `PRAGMA user_version`, prepared
  statements, and synchronous methods. Five vitest cases cover migration from
  an empty database, framework versioning (a new version is written rather than
  overwriting, an old version stays readable, re-writing a written version is
  refused as immutable), agent upsert/remove, and close-and-reopen persistence.
- The web application has a **command center** behind a topbar toggle, composed
  beside the review layout exactly as the host composes the conductor beside
  review: review keeps working when the conductor is absent, and the command
  center says so. Detection is robust against both absences a built host can
  produce — a JSON 404 in the test environment and the SPA shell (200 + HTML)
  a compiled host serves for unknown routes — so a host without `--conductor`
  is never mistaken for a broken one. The command center previews a plan with
  targets, messages, dependencies, worktrees, and approvals; renders the policy
  decision with structural rejections no approval can override; asks for exactly
  the outstanding approvals and starts only when every one is granted; shows a
  blocked run's question and continues the same vendor session on answer; cancels
  a running run; surfaces restart recovery decisions without ever offering to
  resend a dispatched step; and advances live run cards from the conductor event
  stream. The answer path re-grants exactly what the plan requires, derived from
  the plan's shape the same way the policy engine derives it, so continuing a run
  can never sneak past the approvals it needs. The web consumes the conductor
  packages by type only, so the browser bundle carries no `node:sqlite`.
- The root `pnpm build` chains the conductor packages and `pretest` builds
  `conductor-core`, so a fresh clone typechecks, tests, and builds without a
  pre-existing `dist` for the control half.
- The **`@review-workspace/codex-adapter`** package (0.1.0) is the first real
  adapter, driving the official `codex app-server --listen stdio://` JSON-RPC
  surface. The protocol bindings are generated with `codex app-server
  generate-ts --experimental` from codex-cli 0.125.0 and vendored under
  `src/protocol` (relative imports normalized to `.js` for NodeNext). It
  discovers models dynamically with exact provider ids and aliases; starts a
  thread with exactly the verified model and reasoning effort; persists the
  thread (non-ephemeral) so a restart can resume it; streams lifecycle events;
  turns command/file/permissions approvals into `permission-request` events and
  `requestUserInput` into `question` events, answered back into the same
  vendor session through the blocked-run answer flow; cancels via
  `turn/interrupt`; and reconciles after restart with `inspectSession`,
  `hasDelivered`, and `decideRestart` — which never resends a dispatched step
  whose outcome is unproven and asks the operator when it cannot prove whether
  the message landed. Diagnostics classify disconnected, unauthenticated,
  unsupported-model, timeout, malformed-event, and configuration failures, and
  `redact` strips credentials from anything that reaches logs.
- The executor routes `permission-request` events through the same question
  policy as `question` events, so a provider permission request can block a
  run for the operator or be settled by the framework's reviewer/prompter.
- The same lifecycle contract suite runs against the scripted `FakeAdapter`
  and against the Codex adapter speaking to an in-process **protocol test
  server** that replays the app-server wire protocol (model discovery, exact
  selection, threads, streaming, permission/user-input requests, reroutes,
  warnings, malformed lines, disconnects, and a durable state file for restart
  tests). This is the layer-A/layer-B test structure the launch contract's
  adapter strategy requires.
- A real-provider run was executed with the operator's authenticated Codex
  account: discovery listed `gpt-5.5, gpt-5.4, gpt-5.4-mini, gpt-5.3-codex,
  gpt-5.2` (plus hidden `codex-auto-review`), the requested model
  `gpt-5.4-mini` resolved exactly after dispatch, a harmless read-only prompt
  completed, and a simulated host restart resumed the same thread and proved
  `hasDelivered` true with a completed turn. The thread remains in the
  operator's own session store, as a managed session should.
- Session identity is durable for every adapter. `createSession` returns a
  serialized `SessionIdentity` — provider, local operation id, vendor session
  id, exact worktree, exact model, configuration, timestamps, dispatch state,
  and capability version — persisted to a `SessionStore` keyed by the operation
  id; the conductor run store keeps it as the step's `sessionId`. A fresh
  adapter instance, or a genuinely separate Node process, reloads the identity
  and resumes the SAME provider session (`--session`/`--resume`). Unknown,
  malformed, missing, or foreign-provider identities fail safely and never
  start a new provider session; a missing worktree is a diagnostic failure,
  never a `process.cwd()` fallback; and an ambiguous dispatch is never resent.
  The OpenCode and Claude adapters declare `session-resume-inspection` and
  `restart-reconciliation` **unsupported** — the installed opencode 1.15.3
  breaks resume and the claude CLI is absent — so those paths are implemented,
  protocol-simulated (including across a real process boundary), and never
  advertised as real proof. Codex is the only real-verified restart-safe
  adapter (`restartSafe`). The dead `ClaudeAdapter.sendToVendor` path was
  removed. The policy engine now rejects a plan step that requires
  `restartSafe` or `operatorQuestions` against an agent that cannot prove it
  (conductor-schema 0.3.0). The lifecycle suite loads vitest lazily, so a
  plain-Node consumer of `conductor-core` no longer loads vitest at runtime.
- The operator's `~/.codex/config.toml` currently fails to load
  (`service_tier = "default"` is invalid), and the provider rejects the `flex`
  tier on this account. The adapter accepts explicit `-c` config overrides and
  the live check uses `service_tier="fast"`; nothing edits the operator's
  config.
- The **controller** (`conductor-core/controller.ts`) converts an operator
  request into a validated typed plan: it parses role clauses ("Use Astra to
  plan, two Terra workers to implement separate parts, and Opus or Fable to
  review: <objective>"), resolves each named model to exactly one registered
  agent (ambiguity and offered `X or Y` choices stop with a question; unknown
  names are rejected with the catalogue), assigns one isolated worktree per
  writer, and returns the plan plus its policy decision. A plan only reaches
  the executor after `evaluatePlan` accepts it, and the executor re-checks
  authorisation, so free-form or malicious controller output never executes.
- The **operator cockpit** (`apps/web`, behind the topbar "Cockpit" toggle) is
  the product loop: a general-purpose composer sends a request to the
  controller, the plan preview shows the objective, every step's agent profile,
  provider, exact model, capabilities, worktree/session policy, dependencies,
  and requested permissions with approve/reject/revise, runs are grouped into
  Needs your input / Failures and stalled / Active / Recent with a clear next
  action on every card, each run card carries a **phase timeline** (controller
  planning → model resolution → approval → worktree assignment → session
  creation → dispatch → provider events → questions and permissions → check
  execution → review findings → retries/correction → completion → human
  acceptance), a **providers and models** panel shows connected providers,
  health, auth, discovered models, and default planner/implementer/reviewer
  policies, and a complete run offers explicit **human acceptance** (`Accept
  the result`) that no policy can pre-approve. Every review detail shows a
  **RunLinkage** panel naming the exact run, session, worktree, commit/base,
  and diff fingerprint that produced it, with a **Request correction** action
  that creates an explicit correction run on the same worktree.
- The host now **connects Drive to Verify**: every worktree a run assigns is
  registered as a Verify work unit, `GET /api/v1/conductor/linkage` maps work
  units to their run and session, `POST /runs/:id/accept` records human
  acceptance (`acceptedAt` on the run; schema 0.2.0, store migration 4),
  `POST /runs/correct` creates a correction run linked by `parentRunId`,
  `GET /conductor/providers` serves the providers panel, and `--codex` wires
  every discovered Codex model into the conductor as a routable agent with its
  own `codex app-server` adapter.
- The **supported minimum viewport is 900px** (documented in
  `styles/tokens.css`): the fixed `min-width: 1120px` clipping is gone, the
  rail and paddings tighten below 900px, headings and empty states are smaller,
  the generated "Why this order" rationale is hidden by default, and the
  duplicated agent panel was removed from the Summary tab (Activity is the
  single activity surface). Tests pin both the 900px minimum and normal
  desktop widths.

## Run locally

The canonical working copy is `C:\Users\madha\projects\review-workspace`.
Open PowerShell in that directory before running the commands below.

```powershell
cd C:\Users\madha\projects\review-workspace
pnpm install --frozen-lockfile
pnpm build
pnpm start -- --data-dir .review-workspace
```

Open `http://127.0.0.1:4317`, choose **Observe worktree**, and register existing
worktrees. Gate arguments are entered one argument per line.

## Intentionally gated

- No ACP/AHP, managed agents, isolated-worktree creation, chat, steering,
  usage reporting, phone access, or generated UI. The command center drives
  agents only through the conductor's typed plans and approvals — the agent
  channel in the review half still observes only, and it does not control.
- Only the Codex adapter exists; Claude, Cursor, OpenCode, and Copilot
  adapters are not started. Every non-Codex orchestration test still goes
  through the scripted `FakeAdapter`.
- Cursor activity is not observable through transcripts.
- The seven-day kill test started 2026-08-24; day 1 is recorded in
  `kill-test/2026-08-24.md` (nineteen real worktrees, no incorrect merge-ready
  claim, readiness verified against manual Git inspection, queue-first
  demonstrated). Six days remain and require real operator usage — recording is
  governed by an explicit anti-fabrication rule. The AHP reducer spike has no
  definition anywhere in this repository.

## Known limitations to observe during the kill test

- `stalled` cannot distinguish an interrupted agent from one inside a long tool
  call. The threshold is a fixed three minutes of transcript silence. Record
  false positives before tuning it.
- Transcript formats are undocumented and may change without notice. The reader
  degrades to `unknown` rather than guessing, so a format change looks like an
  absent agent. Watch for a work unit that reports no agent while one is clearly
  running.
- The pre-M2 forty-second first snapshot is gone. On the reference benchmark
  dataset (twenty worktrees, five with five-hundred-file diffs) a cold start
  serves the shell in about 130 ms, the first useful partial snapshot in about
  1.6 s, and a fully fresh snapshot in about 4.4 s. Run
  `pnpm benchmark:startup` to re-measure.
- Node's `node:sqlite` experimental warning is filtered in the CLI. It is
  emitted while the import graph links, before user code runs, so the store,
  service, and server are imported dynamically after the filter is installed.
  Anything that imports the store directly will still see the warning.
- Risk scope matching is deterministic and intentionally conservative; record
  false positives rather than adding model judgment during Phase 0a.
- Automatic post-turn gates do not exist without the managed-agent channel.
- The CLI is npx-ready in shape and now carries publish metadata, but the
  `@review-workspace` npm scope has not been reserved and nothing is published.
  The GitHub repository is renamed to `review-workspace`; the npm scope remains
  the only outstanding publication action.
- The contract's `needs review` and `clean` review states still have no single
  serialized schema value; they are derivable from review state, change presence,
  and gate results. This is a follow-up, not a contradiction.
