# Next steps

## Active plan — September 13, T3 successor completion phase

Execute new product work in `C:\Users\madha\projects\review-workspace-next`.
Preserve this repository as the original implementation and context record.

**Adaptive workspace integration (Slice 1) is COMPLETE** (commit `322cfe758`):
the adaptive-workspace-v2 module is cherry-picked onto `codex/t3-foundation`
(preserving the isolated adaptive worktree), the real product facts adapter is
wired, and `AdaptiveWorkspaceSurface` is the principal `/workspace` surface with
adaptive/standard modes, resettable overrides, fixed safety frame, and
submission-guarded approval/cancel/recovery/verify/acceptance. Approval uses a
server-computed plan fingerprint exposed on awaiting-approval attention items.
Baseline adaptive tests 60/60; workspace suite 11/11.

**Review-detail backend is COMPLETE** (commit `deee883af`): per-file diff
endpoint (traversal-proof), hash-bound reviewed markers (migration 10) that
reset on patch change, and a merge-readiness verdict over the review endpoint.
Corrected `d1487d849`: that verdict was weaker than the acceptance gate and is
now one shared computation, plus the step's `requiredCheckIds` and per-file
working-tree status.

**Review-detail UI is COMPLETE and mounted** (`b9086dbb8`, `ed9a4401e`,
`78f53c86e`, `d1487d849`). Earlier notes calling this future work were stale:
the panel had landed but was never mounted and was shadowed by an older
same-named panel. It is now the single review surface in the Verify tab.
Remaining gap: it has **not** been browser-verified.

**The workspace is browser-verified** (`a3d24a76d`, `504776221`). It had never
been loaded in a real browser before 2026-09-17, and four defects were hiding
there: the route did not render at all, the workspace polled a hardcoded
`project-1`, the identity frame named a different run than its evidence, and
every void-returning endpoint threw after succeeding. All fixed and tested.

**Codex reports `ready` with 5 models** when the server is started with
`T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"` — no edit to the
operator's config file needed. Claude reports `ready` but is quota-limited for
~13 days; OpenCode's `t3-oc-server` task is not running.

**A stuck run blocks its worktree permanently, and that is the top defect.**
Cancellation asks the provider to interrupt and waits for an acknowledgement
that never comes when the provider is silent; the run stays `running` and its
write lease is never released, so every later run on that worktree is refused
`lease-held`. The operator is now told this clearly (`6332ad3cc`, `b978e3f80`),
but **the lease is still not releasable without a restart**. Deciding how an
operator breaks a held lease — forced terminal transition, recovery-decision
handoff, or an acknowledged steal — is the next design decision and was
deliberately not taken.

**Phase 4 is still blocked, but for a different and narrower reason.** A
dispatched Codex run reaches `message-accepted` / `session-created` and then
never opens a provider thread and never reports again. The product now surfaces
that as a `stalled` attention item (`6332ad3cc`) instead of leaving it
invisible, but the underlying Codex non-start is undiagnosed. The `CodexAdapter` launch-args lead was real and is fixed
(the session path resolved the override from a curated environment while the
probe falls back to `process.env`), but whether it caused the stall is **not**
established. The other "lead" recorded earlier — a spawned app-server without
the override — was measuring the operator's Codex desktop app and is withdrawn.

**The documented local-beta path is proven**: `serve`, `pair`, token exchange,
`project add`, authenticated product API, loopback-only binding, and state
surviving a restart onto a different port with the same `--base-dir`.

**Codex is NOT blocked by a protocol mismatch** (`9d2095a1a`). The recorded
"T3↔codex `thread/start` schema mismatch" does not exist — the installed
codex 0.125.0 accepts the product's exact params. The blocker is the host's own
`~/.codex/config.toml:8` (`service_tier = "default"`, invalid for 0.125.0),
which makes the app-server refuse every thread operation. Correcting that one
line in the operator's environment should unblock real Codex turns; the product
now explains the failure instead of surfacing an opaque RPC error.

**Performance budgets are met and benchmarked** (`bbfe184af`): the overview over
21 worktrees and 20 work units runs in 2859 ms (budget 5000 ms), and a 500-file
change set verifies in ~1 s where it previously took ~23 s.

**Trusted-check gating works now** (`2a79b0343`, `95c271e4a`): a plan saved
through the API used to lose its `requiredChecks` entirely, so acceptance gated
on nothing; advisory checks were never executed at all. Both fixed, with a wire
round-trip guard to stop the same class of silent field drop recurring.

**Schema and security gates landed** (`2d35bfed7`, `f1c66d925`): a newer unknown
product schema is refused, a non-loopback bind of the product surface is
refused, and auth coverage across all 46 endpoints is asserted by test.

Checkpoint 0 (independent audit) is **complete**: claims verified, three store
defects fixed (evidence ordering, lease race typing, approved-plan immutability
at rest) with regression tests, focused suites re-run. See
`sessions/2026-09-12-independent-audit.md` and commit `79a76df55`.

Checkpoint 1 (real-provider vertical slice) is **COMPLETE via OpenCode**:
Codex turns failed at the time (later diagnosed in `9d2095a1a` as the host's own
codex config, **not** a schema mismatch) and Claude was session-limited, so
OpenCode became the primary provider path.
OpenCode is enabled in T3 against a persistent external server (`serverUrl`
http://127.0.0.1:41902; schtasks task `t3-oc-server`; the server password is
loaded from the `OPENCODE_SERVER_PASSWORD` environment variable, never from
settings.json or the repo). The implementer stall was diagnosed and fixed in
commit `27ac8f894` (coordinator-proposed step targets now carry the
conversation's `projectId`). A full real slice completed (coordinator proposal
→ approval → dispatch → permissions → git change → verify → acceptance). See
`sessions/2026-09-12-opencode-slice.md`.

**Phase 1 (recovery + credentials) is complete** (commit `b0f071c80`): no run
is ever stranded in `dispatching` — pre-delivery failures become durable
terminal failures that release the lease; ambiguous delivery enters an explicit
recovery-decision state resolved via `POST /runs/:planId/:stepId/recovery`;
opencode credentials moved to the environment and rotated; diagnostics redact
secrets. No manual database editing is required for normal recovery anymore.
Tests: 154 passed / 1 skipped (the single skip and the unrelated
`orchestrationEngine` checkpoint-revert timeout are pre-existing). See
`sessions/2026-09-13-phase1-recovery-credentials.md`.

Checkpoint 2 (automatic approved pipeline execution) is **complete**
(commit `14f08f447`): durable scheduler + daemon, one-approval fan-out,
dependency ordering, restart safety, cancellation, no auto-acceptance.

Checkpoint 3 (versioned frameworks and role routing) is **complete**
(commit `5c367f7ee`): durable versioned definitions (migration 6), role
selectors (exact/capability), plan building against the live catalogue,
missing-model stops at preview, no silent substitution.

Checkpoint 4 (questions, permissions, correction loop) is **complete at the
backend** (commit `c6497daaf`): multi-question preservation + per-question
answers, linked correction runs on the same worktree, finding unblocking,
evidence staleness after correction.

Checkpoint 8 (packaging) is **documented** (commit `e99e8f0d8`):
`docs/internals/review-workspace-local-beta.md` plus live loopback/401/timing
checks.

Remaining phases, in order:

1. **Phase 2 — review functionality UI (Slice 2).** The backend is done
   (commit `deee883af`). Build the UI over the review-detail API for the
   selected project/worktree/run: summary, files, one-file-at-a-time diff with
   an explicit secondary full unified diff, required and advisory checks,
   activity, review findings, acceptance and correction history, and concrete
   conflict/merge-readiness explanations. Per-file reviewed state binds to the
   current patch hash and resets on change; paginate or virtualize large file
   sets; a 500-file change must not create hundreds of rows; selecting and
   reviewing a file must be keyboard accessible. Commit backend and interface
   work separately.
2. **Phase 3 — launch-quality interface and state coverage.** All surfaces
   (command/coordinator, plan preview and revision, framework builder, projects
   and worktrees, live pipeline, questions and permissions, delivery recovery,
   verify and diff review, provider/model settings, aliases and default role
   preferences, run history, attention and pending decisions, correction,
   human acceptance). Every nonterminal state has one clear next action. Empty/
   loading/offline/reconnecting/awaiting-approval/running/blocked/failed/
   ambiguous/needs-recovery/cancelled/unverified/failed-check/stale/conflicted/
   verified/accepted/rejected. Professional desktop density, ~900px usable,
   keyboard + a11y, **browser-verified with screenshots** (not jsdom).
3. **Phase 4 — Real approved multi-agent pipeline (BLOCKED on a provider).** One approval
   launches coordinator + two independent implementers (separate worktrees) + a
   dependent reviewer + trusted checks + final human acceptance; real restart
   proof; non-secret ledger.
4. **Phase 5 — Provider-neutral beta scenarios.** Codex is diagnosed and
   regression-tested (`9d2095a1a`); what remains is one real Codex turn, which
   needs `~/.codex/config.toml:8` corrected in the operator's environment first
   (`service_tier` must be `fast` or `flex`). Then one Claude diagnostic (no
   retry on quota) and the scenario gate where providers are available.
5. **Phase 6 — Security, performance, release gate.** Loopback-only and auth on
   every endpoint are **done and gated by test** (`f1c66d925`); migrations in
   order, restart preservation, and newer-schema refusal are **done**
   (`2d35bfed7`). Still open: no credential in persistence/exports/logs
   re-verified, bounded diff rendering measured, plan preview performs no
   provider call, shell < 2 s, warm ~20 worktrees useful < 5 s, restart
   survival, local-beta startup from clean docs, T3 attribution preserved;
   execute the release checklist.
6. **Final report + classification** (`LAUNCH-READY BETA` / `PARTIAL` /
   `BLOCKED`).

## Historical pre-T3 roadmap

The following stages describe the original implementation; they are reference
material rather than the current execution queue.

## Stage 1 — mechanism, with a fake adapter

`packages/conductor-schema` (0.1.0) and `packages/conductor-core` (0.1.0) exist.
Built and proven against deterministic tests, 54 in the core package:

- `AgentAdapter` contract and a scripted `FakeAdapter`.
- `ConductorStore`: agent registry and framework versions as store-allocated
  ordinals, allocated inside one transaction so two processes cannot collide.
- `policy.ts` — the only component permitted to authorise execution. Structural
  rejections no approval can override (unknown agent, dependency cycle, two
  steps writing one worktree); standing pre-approval that a denial always beats;
  fan-out derived from the plan's shape rather than trusted from the compiler;
  `final-acceptance` never pre-approvable, in the type and at runtime.
- `leases.ts` — one writer per worktree, keyed on the canonical path so two
  spellings cannot both hold one. A lease breaks only when its heartbeat lapsed
  *and* its process is gone, so a slow live holder keeps it and a dead one does
  not block forever.
- `pipeline.ts` — the run state machine with illegal transitions throwing,
  dependency ordering that does not release a dependent whose dependency failed,
  and restart recovery that refuses to resend a dispatched step with no recorded
  outcome.

Also built and proven, 83 tests in the core package:

- `run-store.ts` — durable runs, steps, and events (migration 3). `recordDispatch`
  is deliberately separate and synchronous so a caller cannot batch it behind the
  send it must precede.
- `compiler.ts` — a saved framework plus a command becomes a `TypedActionPlan`,
  pinning the version it read. Stages run in order, executors within a stage in
  parallel, each with its own worktree. An unmatched or ambiguous selector stops
  compilation rather than substituting an agent.
- `questions.ts` — implementer questions go to the framework's reviewer, then its
  prompter; scope changes, escalations, and questions from the planner or
  reviewer reach the operator. Only an operator question blocks a run.
- `executor.ts` — drives adapters through the state machine, re-checking
  authorisation, taking a lease before touching a worktree, recording the
  dispatch before sending, and releasing the lease in a `finally`.

The host API is built, behind `--conductor` and off by default. `ConductorService`
is composed beside `WorkspaceService`, sharing only a data directory, and the
routes live in their own module returning `false` for anything they do not own,
so review is untouched and a host without the flag carries none of the code.
Routes cover agents, diagnostics, frameworks, preview, runs, cancel, recovery,
and an SSE stream. Nine end-to-end tests, including that posting a plan is not
approving it and that review still serves with no conductor composed.

Answering a blocked run is implemented. `Executor.answer` sends the operator's
answer into the session the step already holds, so the agent keeps its context
and nothing is dispatched twice; a second question re-blocks rather than looping.
Exposed as `POST /api/v1/conductor/runs/:id/answer`.

The command center in `apps/web` is implemented and wired into the topbar
beside the review layout: a command timeline, immediate plan preview and
approval with exactly the outstanding approvals, live run cards updated from
the conductor event stream, routed operator questions with answer, cancellation,
restart-recovery surfacing, and conductor-availability detection that handles
both the 404 and the SPA-shell response a built host returns without
`--conductor`. The web consumes the conductor packages by type only, so no
`node:sqlite` reaches the browser bundle.

Stage 1 remaining:

- Deciding what a restart does with an ambiguous step beyond surfacing it. The
  options are to ask the agent's own session what it saw, or to ask the
  operator; this is a product decision, not an engineering one. The command
  center surfaces `needsDecision` runs with their ambiguous steps and never
  offers to resend. Note the blocked case is now distinct and needs no such
  decision: a blocked step's outcome is known, so it resumes without asking.

## Stage 2 — Codex and Cursor vertical slices

Interpret a natural-language command, address either a named agent such as
GPT-5.6 Sol or a controller-selected one, relay the exact reply, send follow-ups,
stream activity, and resume after a host restart.

The **Codex vertical slice is implemented**: `@review-workspace/codex-adapter`
(0.1.0) drives the official `codex app-server` over JSON-RPC with generated
protocol bindings, discovers models dynamically, starts sessions with the exact
verified model and reasoning effort, streams lifecycle events, surfaces
permission and user-input requests through the blocked-run answer flow,
cancels, and reconciles after restart without ever resending an unproven
dispatch. The same lifecycle suite runs against the scripted `FakeAdapter` and
against the Codex adapter speaking to an in-process protocol test server, and a
real authenticated run completed a harmless read-only prompt with restart
reconciliation recorded.

The **operator cockpit slice is implemented**: request → validated plan →
approval → dispatch → monitor → Verify → human acceptance, with run phase
timelines, providers and models, Drive-to-Verify linkage, correction runs, and
a 900px minimum viewport. The host wires the real Codex provider behind
`--codex`.

Next in Stage 2:

- **Cursor**. Verify `@cursor/sdk` before building against it. The earlier claim
  that Cursor could not be driven came from the editor launcher's `--help` and
  could not have shown an SDK either way. It is unproven in both directions.
- **Controller**: the cockpit composer is a deterministic structured
  interpreter. A model-based controller, when one is wired, must produce the
  same typed plan and is validated identically — the acceptance guarantee is
  the policy engine, not the interpreter. Per-agent reasoning settings and
  aliases could surface in the providers panel.

## Stage 3 — approved fan-out

Fan out to two isolated implementer worktrees from one approval. When runs
finish, trigger Git inspection and trusted checks rather than trusting completion
text.

Implemented: the controller fans out N writers to N isolated worktrees in one
plan; the host registers every assigned worktree with Verify at dispatch; the
manual acceptance scenario dispatches two dependent steps and Verify observes
the real change. Remaining: automatic check execution on run completion
(checks currently run when the operator presses Run, the honest default).

## Stage 4 — framework builder and review loop

Route Git, diff, and check evidence to the framework's reviewer. Its advice is
advisory; the operator accepts or requests rework.

Partially implemented: review findings surface on the run timeline, and
**Request correction** creates an explicit correction run on the same worktree
linked by `parentRunId`. Remaining: a framework builder surface, and routing
the reviewer's advice into the run's review phase before acceptance.

## Stage 5 — remaining adapters

Claude Code, then OpenCode, then Copilot, behind the same contract. Unsupported
capabilities degrade visibly rather than being emulated.

## Stage 6 — real-use pivot test

At least two projects, at least three backends. Record incorrect routing,
duplicate execution, lost resumes, unsafe permissions, and any disagreement
between an agent's claim and Git. The completion and failure criteria in
`LAUNCH_CONTRACT.md` decide the verdict.

## Carried over from the review half

- **Trusted checks were never exercised in real use.** Kill-test day 1 had no
  repository with checks configured, so missing/running/passed/failed/stale
  states are unproven against real work. Configure one real check early in the
  pivot test.
- **The `stalled` threshold is a fixed three minutes** and cannot distinguish an
  interrupted agent from a long tool call. Record false positives before tuning.
- **Transcript formats are undocumented.** The reader degrades to no signal
  rather than guessing, so a format change looks like an absent agent.
- **Cold start against real data is slower than the benchmark suggests.** Roughly
  40 seconds to first units and around 70 to fully populate nineteen worktrees,
  against a benchmark figure of 4.4 seconds on synthetic data. Warm response is
  ~4ms and well inside the contract target, which scopes to a warm daemon.
- **The npm scope `@review-workspace` is unreserved and nothing is published.**
  The README's `npx` instruction does not resolve. Owner account action.
- **The GitHub release is `v0.4.0-beta.0` while the schema is ahead of it.**
  Resolve before anyone installs from either.

## Smaller follow-ups

- The root `pnpm build` script now chains `@review-workspace/conductor-schema`
  and `@review-workspace/conductor-core`, and `pretest` builds `conductor-core`
  so host tests resolve its runtime entry on a fresh clone.
- Unknown GET routes fall through to the SPA shell by design. This now matters
  for the command center: a host without `--conductor` answers
  `/api/v1/conductor/*` with the shell (200 + HTML), and the web treats a
  non-JSON body exactly like a 404. If a router is added, make the `/api/*`
  prefix explicit first so it never serves the shell.
- A framework builder is still absent; the command center's composer lists
  whatever frameworks the store has, and there is no surface to create one
  yet. That belongs to Stage 4's framework builder.
- Cursor has no readable transcript. Its VS Code SQLite store is undocumented and
  version-fragile; treat reading it as a separate spike from driving it.
- Bulk unarchive is not exposed; the host has single-unit unarchive only.
- Advisory checks render and run, but merge readiness reflects only required
  ones. Decide from usage whether advisory failures belong in the attention panel.
- New UI modules own a directory under `apps/web/src/features/` and register in
  `App.tsx`, extending `src/fixtures/workspaces.ts` when a new contract state
  needs a development surface.
- The release-gate test flake is fixed and the dogfood records are reconciled:
  the run-timeline `RunList` is hoisted out of `CommandCenter`'s render body
  (it remounted on every settle and detached the empty-state node mid-assert),
  the command-center lifecycle suite pins the corrected behavior, and
  `docs/DOGFOOD_LEDGER.md` is the canonical run record that `BETA_GATE.md` and
  the provider-neutrality handoff both derive from (7 real Codex runs = 5
  completed, 1 unavailable, 1 unverified — the cancellation cell is unverified
  because the two records disagreed and no raw output was retained).
- Session identity is durable and capabilities are truthful (see
  `context/sessions/2026-09-06-session-durability.md`): OpenCode and Claude
  persist a `SessionIdentity` per session and resume the same provider session
  from a fresh process, while declaring `session-resume-inspection` and
  `restart-reconciliation` unsupported (1.15.3 regression / absent CLI). The
  policy engine rejects plan steps that require `restartSafe` or
  `operatorQuestions` against agents that cannot prove them. Real-provider
  proof for OpenCode/Claude resume remains blocked and must be recorded in the
  ledger when it clears.
- Provider diversity (see `context/sessions/2026-09-06-provider-diversity.md`):
  with the operator's authorization, opencode was upgraded to 1.18.29 (the
  `run` regression cleared), Claude Code 2.1.263 was installed and
  authenticated, and 30 real provider runs across three providers were recorded
  in `docs/dogfood-ledger.json`. Remaining: the conductor-host scenarios that
  need the live Codex adapter (ambiguous operator-decision recovery, correction
  loop, human rejection/acceptance, live-session restart-before-dispatch) were
  not re-run because Codex hit a subscription usage limit; re-run them after
  the usage window resets, and update the OpenCode/Claude adapters for the
  1.18.29 event shape and the 2.1.263 CLI flags.
