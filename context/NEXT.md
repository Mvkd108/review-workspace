# Next steps

## Active plan — September 10, T3 successor

Execute new product work in `C:\Users\madha\projects\review-workspace-next`.
Preserve this repository as the original implementation and context record.

1. Verification foundation: definition-bound check results and actual process
   execution are implemented. Keep regression coverage for changed definitions,
   wrong check identity, nonzero exit, launch failure, timeout, and environment
   isolation. The process runner currently discards output and terminates only
   its direct child; bounded logs and process-tree cancellation remain necessary
   before general build/test commands are exposed to users.
2. Durable server integration: **implemented 2026-09-10 and 2026-09-11.** The
   new `@review-workspace-next/product-store` package persists plans, approvals,
   check definitions, evidence, human acceptances, canonical-path worktree
   leases, and dispatch records in the T3 host's SQLite (own migration table).
   Dispatch validates the stored approved plan, acquires a durable writer
   lease, pins the exact provider/model, and records the dispatch. Replay
   (fresh store instance over the same database) and duplicate-command
   behavior (second prepareDispatch refused; engine returns the same sequence
   for the same commandId) are proven by package tests and server integration
   tests. The store is composed into the running server, and the durable flow
   is exposed through a real HTTP surface (`ProductHttpApi`, endpoints under
   `/api/product/*`, authenticated via `EnvironmentAuthenticatedAuth` and the
   host orchestration scopes) with an end-to-end HTTP integration test. See
   `sessions/2026-09-10-durable-host.md`,
   `sessions/2026-09-11-product-http-surface.md`, and
   `sessions/2026-09-11-harness-dispatch.md`.
3. Harness boundary and production dispatch: **implemented 2026-09-11 (second
   slice).** The product now depends on the provider-neutral harness contract
   (`@review-workspace-next/harness`) with a T3 implementation
   (`@review-workspace-next/harness-t3`); `product-domain` has no T3 imports.
   `ProductRun` connects an approved stored plan to a real T3 provider turn
   through the harness: server-derived validation, durable intent, session
   identity persistence, normalized events, ten run states, atomic approvals,
   and restart reconciliation that never resends. An integration test proves
   the full path over the real engine, SQLite, a real Git worktree, the harness
   boundary, and HTTP with a scripted provider. Remaining: re-run the live
   Codex scenario through this exact product dispatch path once the
   subscription usage window resets and the operator's config is fixed.
4. Coordinator, background events, verification, and workspace:
   **implemented 2026-09-11/12.** The deterministic parser is no longer the
   production coordinator: `Coordinator` runs through the harness with the
   exact user-selected provider/model, produces a versioned structured
   proposal parsed deterministically (injection/self-approval/raw-command
   attempts rejected), and converts it into an approval-gated draft plan.
   `RunEventConsumer` advances runs from the harness stream without UI
   refreshes. The `Verification` service records git evidence and trusted-check
   results and gates human acceptance. A `/workspace` interface in `apps/web`
   provides Command, Plan, Run, and Verify surfaces. Deterministic integration
   tests prove the full stack. Remaining: a live-provider vertical slice
   through the product path once the operator config is fixed, and independent
   review.
5. Operator UI: the custom `/workspace` surface is a functional prototype
   (Command, Plan, Run, Verify). Polish, the provider settings surface, and
   deeper offline/recovery states remain.
6. Live vertical slice: exercise the full flow using an authenticated provider
   in an isolated worktree, with actual Git checks. Record any unavailable
   model or configuration issue accurately; do not substitute CLI-only evidence.
7. Independent review, then multi-provider planning/review/correction and the
   existing beta scenario gate. Keep upstream Windows failures distinct from
   product regressions and keep differentiated commits local until authorized.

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
