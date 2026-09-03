# Session handoff — 2026-09-03 (conductor store)

## Outcome

Added a SQLite-backed registry to `packages/conductor-core`: `ConductorStore`
stores agent entries and immutable framework definitions, copying the host
store's conventions exactly. Five vitest cases cover migration, framework
versioning, old-version readability, and close-and-reopen persistence.

## Files changed

- `packages/conductor-core/src/store.ts` — `ConductorStore` with
  `DATABASE_SCHEMA_VERSION = 1`, a single ordered `MIGRATIONS` entry applied
  under `PRAGMA user_version` in transactions, prepared statements, and
  synchronous methods throughout (mirrors `apps/host/src/store.ts`). Methods:
  `listAgents`, `upsertAgent`, `removeAgent`, `listFrameworks` (most recent
  version per id), `getFramework(id, version)`, `putFramework`, and
  `listFrameworkVersions`. Frameworks are keyed by `(id, version)` and
  `putFramework` refuses to re-write an existing version, enforcing immutability
  in the store so a pinned historical run can never be silently changed.
- `packages/conductor-core/src/store.test.ts` — temp-directory vitest cases:
  fresh database at the current schema version, a new version written instead
  of overwriting, an old version staying readable (with re-writing refused as
  immutable), agent upsert/remove, and close-and-reopen persistence.
- `packages/conductor-core/src/index.ts` — exports `ConductorStore`,
  `DATABASE_SCHEMA_VERSION`, and the `FrameworkDefinition` type.
- `packages/conductor-core/package.json` — added `@types/node` (needed for
  `node:sqlite`), matching the host.
- `packages/conductor-core/tsconfig.json` — added `"types": ["node"]`, matching
  the host.
- `pnpm-lock.yaml` — the updated conductor-core importer only.
- Context: `CURRENT.md`, `NEXT.md`, `DECISIONS.md`, and this note.

## Checks run

- `pnpm install` — lockfile updated.
- `pnpm --filter @review-workspace/conductor-core typecheck` — passes.
- `pnpm --filter @review-workspace/conductor-core test` — 11/11 pass (5 store,
  6 fake adapter). Node prints the expected `node:sqlite` experimental warning.
- `pnpm --filter @review-workspace/conductor-core build` — passes; `dist`
  contains no test artifacts.

## Decisions made

- Framework versions are immutable by key `(id, version)`; `putFramework`
  refuses an existing version so editing means writing a new one. Recorded in
  `DECISIONS.md`.

## Continuation point

Stage 1 next: the deterministic policy engine in `packages/conductor-core`,
built on `ConductorStore` and the fake adapter. Prove framework versioning and
compilation into a typed action plan, plan approval (final acceptance never
pre-approvable), routing (named target wins, substitution never silent),
worktree writer leases, restart recovery with duplicate-send protection,
cancellation, and the question policy — all before any vendor call.
