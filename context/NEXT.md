# Next steps

The pivot freeze of 2026-09-01 is recorded. Implementation has not started.
`LAUNCH_CONTRACT.md` governs; `CONDUCTOR.md` is the design.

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

Stage 1 remaining:

- Deciding what a restart does with an ambiguous step beyond surfacing it. The
  options are to ask the agent's own session what it saw, or to ask the
  operator; this is a product decision, not an engineering one. Note the blocked
  case is now distinct and needs no such decision: a blocked step's outcome is
  known, so it resumes without asking.
- The command timeline, plan approval, and run cards in `apps/web`. The host API
  is complete enough to build against.

## Stage 2 — Codex and Cursor vertical slices

Interpret a natural-language command, address either a named agent such as
GPT-5.6 Sol or a controller-selected one, relay the exact reply, send follow-ups,
stream activity, and resume after a host restart.

Codex first, through `codex app-server` JSON-RPC. Generate the protocol bindings
with `codex app-server generate-ts` rather than hand-writing them.

**Verify `@cursor/sdk` before building against it.** The earlier claim that Cursor
could not be driven came from the editor launcher's `--help` and could not have
shown an SDK either way. It is unproven in both directions.

## Stage 3 — approved fan-out

Fan out to two isolated implementer worktrees from one approval. When runs
finish, trigger Git inspection and trusted checks rather than trusting completion
text.

## Stage 4 — framework builder and review loop

Route Git, diff, and check evidence to the framework's reviewer. Its advice is
advisory; the operator accepts or requests rework.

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

- The root `pnpm build` script lists packages explicitly and does not yet chain
  `@review-workspace/conductor-schema` or `@review-workspace/conductor-core`;
  per-package build and `pnpm -r typecheck`/`pnpm -r test` already cover them.
- Unknown GET routes fall through to the SPA shell by design. If a router is
  added, make the `/api/*` prefix explicit first so it never serves the shell.
- Cursor has no readable transcript. Its VS Code SQLite store is undocumented and
  version-fragile; treat reading it as a separate spike from driving it.
- Bulk unarchive is not exposed; the host has single-unit unarchive only.
- Advisory checks render and run, but merge readiness reflects only required
  ones. Decide from usage whether advisory failures belong in the attention panel.
- New UI modules own a directory under `apps/web/src/features/` and register in
  `App.tsx`, extending `src/fixtures/workspaces.ts` when a new contract state
  needs a development surface.
