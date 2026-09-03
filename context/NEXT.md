# Next steps

The pivot freeze of 2026-09-01 is recorded. Implementation has not started.
`LAUNCH_CONTRACT.md` governs; `CONDUCTOR.md` is the design.

## Stage 1 — mechanism first, with a fake adapter

`packages/conductor-schema` (0.1.0) and `packages/conductor-core` (0.1.0) exist.
The core package defines the `AgentAdapter` contract, a scripted deterministic
`FakeAdapter` (six vitest cases), and a SQLite-backed `ConductorStore` registry
for agent entries and immutable framework versions (five vitest cases). Next,
build the policy engine on the store and prove:

- Framework versioning and compilation into a typed action plan.
- Plan approval, including which side effects are protected and which standing
  policies may pre-approve them. Final acceptance can never be pre-approved.
- Agent routing: a named target always wins; an unnamed one is selected from
  declared capabilities and justified in the preview; substitution never happens
  silently.
- Worktree writer leases — one writer, enforced.
- Restart recovery with duplicate-send protection.
- Cancellation.
- The question policy: implementation-agent questions route to the framework's
  planner or reviewer first; only unresolved scope decisions reach the operator.

Deterministic tests throughout. A fake adapter is used deliberately: the
mechanism must be provably correct before a real vendor call makes failures
expensive and non-deterministic to reproduce.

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
