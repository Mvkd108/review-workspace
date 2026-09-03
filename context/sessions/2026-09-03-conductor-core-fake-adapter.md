# Session handoff — 2026-09-03 (conductor-core)

## Outcome

Created `packages/conductor-core` at `0.1.0` with the `AgentAdapter` contract
and a scripted, deterministic `FakeAdapter` for testing orchestration without a
vendor call. Six vitest cases cover every fake mode and the call log.

## Files changed

- `packages/conductor-core/package.json` — `@review-workspace/conductor-core`,
  `0.1.0`, depends on `@review-workspace/conductor-schema` (workspace), vitest
  devDependency, `test: vitest run`, `build` on a test-excluding tsconfig.
- `packages/conductor-core/tsconfig.json` — extends `../../tsconfig.base.json`,
  `rootDir: src`, `outDir: dist`, declarations and source maps, mirrors
  `packages/adapter-api`.
- `packages/conductor-core/tsconfig.build.json` — extends the dev tsconfig,
  excludes `src/**/*.test.ts` so `dist` never ships compiled tests (the host
  uses the same pattern).
- `packages/conductor-core/vitest.config.ts` — scopes tests to `src` so a built
  tree cannot run every suite twice.
- `packages/conductor-core/src/adapter.ts` — the `AgentAdapter` contract
  (`id`, `capabilities`, `createSession`, `resumeSession`, `send`, `cancel`),
  importing `AgentCapabilities` and `NormalizedEvent` from the schema package.
- `packages/conductor-core/src/fake-adapter.ts` — scripted replies keyed by
  message, per-event `delayMs` defaulting to 0, terminal modes
  `question`/`failed`/`never-finishes`, and an ordered call log. Cancellation
  aborts a per-session `AbortController`, so an in-flight `send()` stops and
  returns without throwing.
- `packages/conductor-core/src/index.ts` — re-exports the contract and the fake
  adapter plus its script/option types.
- `packages/conductor-core/src/fake-adapter.test.ts` — six vitest cases:
  scripted reply + finished terminal, per-event delay (lower-bound timing),
  question, failed, never-finishes cancelled cleanly, and exact call-log order.
- `pnpm-lock.yaml` — the new importer only.
- Context: `CURRENT.md`, `NEXT.md`, `DECISIONS.md`, and this note.

## Checks run

- `pnpm install` — lockfile updated, supply-chain policy passes (220 entries).
- `pnpm --filter @review-workspace/conductor-core typecheck` — passes.
- `pnpm --filter @review-workspace/conductor-core test` — 6/6 pass.
- `pnpm --filter @review-workspace/conductor-core build` — passes; `dist`
  contains only adapter, fake-adapter, and index artifacts.

## Decisions made

- Terminal events are synthesized by the adapter, not scripted, because the
  terminal marker is the adapter's statement about completion.
- Cancellation uses a per-session `AbortController` so a cancel interrupts an
  in-flight delay instead of waiting it out.
- Tests live in `src` with vitest; a build-only tsconfig and a scoped vitest
  config keep compiled tests out of `dist` and out of the run.
- Recorded in `DECISIONS.md`.

## Continuation point

Stage 1 next: the deterministic policy engine in `packages/conductor-core`.
Prove framework versioning and compilation into a typed action plan, plan
approval (final acceptance never pre-approvable), routing (named target wins,
substitution never silent), worktree writer leases, restart recovery with
duplicate-send protection, cancellation, and the question policy — all against
the fake adapter before any vendor call.
