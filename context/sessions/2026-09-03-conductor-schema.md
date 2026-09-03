# Session handoff — 2026-09-03

## Outcome

Created `packages/conductor-schema` at `0.1.0`, mirroring the structure of
`packages/workspace-schema`: `package.json` with `publishConfig`, `tsconfig.json`
extending `../../tsconfig.base.json`, `src/index.ts`, `schema/conductor.schema.json`,
and `tests/schema.test.mjs`. This is the first conductor implementation slice;
the design freeze of 2026-09-01 said no conductor code existed.

## Files changed

- `packages/conductor-schema/package.json` — `@review-workspace/conductor-schema`,
  `0.1.0`, exports `conductor.schema.json`, publish-safe declaration types.
- `packages/conductor-schema/tsconfig.json` — identical to workspace-schema's.
- `packages/conductor-schema/src/index.ts` — `CONDUCTOR_SCHEMA_VERSION = '0.1.0'`
  and the eight types (`AgentCapabilities`, `AgentEntry`, `RunState`,
  `ApprovalKind`, `PlanStep`, `TypedActionPlan`, `NormalizedEvent`, `RunRecord`),
  each with a purpose-scoped JSDoc. `RunState` documents that `complete`
  describes the pipeline only; `NormalizedEvent` documents that raw tool output
  and secrets are never carried.
- `packages/conductor-schema/schema/conductor.schema.json` — draft 2020-12,
  root mirroring `RunRecord`, `additionalProperties: false` on every object.
- `packages/conductor-schema/tests/schema.test.mjs` — three `node:test` cases
  (schema const vs exported version, npm version vs schema version, approval
  vocabulary includes `final-acceptance`).
- `pnpm-lock.yaml` — the new dependency-free importer only.
- Context: `CURRENT.md`, `NEXT.md`, `DECISIONS.md`, and this note.

## Checks run

- `pnpm --filter @review-workspace/conductor-schema typecheck` — passes.
- `pnpm --filter @review-workspace/conductor-schema test` — 3/3 pass.
- `pnpm --filter @review-workspace/conductor-schema build` — passes.

## Decisions made

- The schema's version marker is a document-level `schemaVersion` keyword rather
  than a field on `RunRecord`, because a pinned contract version is metadata
  about the schema, not evidence a run produces. Recorded in `DECISIONS.md`.

## Continuation point

Stage 1 next: `packages/conductor-core`. Prove framework versioning and
compilation into a typed action plan, plan approval (final acceptance never
pre-approvable), routing (named target wins, substitution never silent),
worktree writer leases, restart recovery, cancellation, and the question policy
— all against a fake adapter with deterministic tests before any vendor call.

Also outstanding: the root `pnpm build` script does not yet chain
`conductor-schema`; per-package build plus `pnpm -r typecheck`/`test` already
cover it. Listed under `NEXT.md` smaller follow-ups.
