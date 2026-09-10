# Durable host integration — 2026-09-10

Continuation of `sessions/2026-09-08-t3-verification.md`. The successor still
exists at `codex/t3-foundation`; the previous checkpoint was `7b4a3bdaf`
(`fix(verify): execute checks and bind results to approved definitions`). This
slice adds the durable store and the dispatch gate without editing any T3
file: all new code is in a new package, and the only host change is a
`devDependency` edge from `apps/server`.

## What was built

New package `packages/product-store` (`@review-workspace-next/product-store`):

- `src/migrations.ts` — additive `review_*` tables (plans, approvals, check
  definitions, evidence, acceptances, leases, dispatches) created in a private
  `review_migrations` table, so they never collide with T3's
  `effect_sql_migrations`.
- `src/ProductStore.ts` + `src/ProductStoreLive.ts` — a `ProductStore` Effect
  service over `SqlClient.SqlClient`. Plans, approvals, check definitions,
  evidence, and human acceptances are JSON round-tripped. Worktree leases are
  durable rows keyed by canonical path (the unique partial index enforces one
  active writer per canonical path even across processes). Dispatches are
  recorded with pinned provider/model and lease identity; a second record for
  the same run/step is refused by the primary key.
- `src/ProductDispatch.ts` + `src/ProductDispatchLive.ts` — the durable
  dispatch gate. `prepareDispatch` loads the stored plan, refuses a missing or
  unapproved plan and structural violations, resolves the worktree (pinned
  path for `existing`, host-allocated for `create-isolated`), refuses a second
  dispatch of the same run/step (`already-dispatched` while in flight,
  `duplicate-command` once terminal), acquires the durable writer lease, and
  returns a `PreparedDispatch` with the exact `modelSelection`.
  `completeDispatch` records the outcome and releases the lease; `reconcile`
  is the restart-replay surface (in-flight dispatches + active leases).
- Tests: 16 vitest cases covering plan/approval/check/evidence/acceptance
  round-trips, durable leases (writer held, canonical-path collision, release),
  dispatch records, duplicate-command refusal, and replay from a fresh store
  instance over the same file.

Server integration (`apps/server/integration/durableDispatch.integration.test.ts`,
new): runs the full loop against T3's real engine and SQLite —

1. controller plan stored and approved in the store;
2. `prepareDispatch` validates the stored approved plan, pins
   `codex` / `gpt-5-codex`, acquires the durable writer lease, records the
   dispatch, and refuses a second command for the same run/step;
3. replay: a fresh store instance over the same database reloads the approved
   plan, the approval, the held lease, and the in-flight dispatch, and refuses
   to resend the step;
4. the pinned step is dispatched on the real engine with exactly the prepared
   `modelSelection` and completes; re-dispatching the same `commandId` returns
   the same sequence and does not start a second provider turn;
5. `completeDispatch` records the outcome and releases the lease; evidence, a
   check definition, and human acceptance are persisted;
6. a final fresh store instance reloads evidence, acceptance, the check
   definition, and the completed dispatch record, with the lease released.

## Verification

- `pnpm --filter @review-workspace-next/product-store typecheck` — passes.
- `pnpm --filter @review-workspace-next/product-store test` — 16/16 pass.
- `pnpm --filter t3 typecheck` — passes (the only reported diagnostics are
  pre-existing upstream suggestions).
- `pnpm --filter t3 test -- integration/durableDispatch integration/verticalSlice persistence/Layers/Sqlite.test`
  — 4/4 pass, including the pre-existing vertical slice and sqlite layer tests.
- `pnpm --filter @review-workspace-next/product-domain test` — 66/66 pass.
- `vp lint` on the new package and the integration test — 0 errors, 0 warnings.

## Limits

- The store is composed into the integration-test harness, not yet into the
  running server composition or an HTTP surface. The product loop is still not
  reachable in the running app.
- The dispatch gate records intent; actual engine dispatch is driven by the
  integration test with the prepared `modelSelection`. A real provider run
  through this path still depends on the Codex subscription usage window
  resetting.
- The store's migration table is private to the package; T3 host migrations are
  untouched. No T3 test, script, or assertion was changed, deleted, or weakened.

## Next

- Compose `ProductStoreLive` + `ProductDispatchLive` into the running server
  layer and expose the durable plan/approval/dispatch flow through a real HTTP
  surface (NEXT.md item 2 remainder, then item 3 operator UI).
- Re-run the live Codex scenarios (ambiguous operator-decision recovery,
  correction loop, human rejection/acceptance) after the usage window resets.
- No changes were pushed or published; the fork origin remains the public T3
  repo, and differentiated commits are local only.

Successor checkpoint: worktree is uncommitted at
`7b4a3bdaf` + this slice's files (new package, integration test, package.json
devDependency, pnpm-lock). No commit was made; the next session should review
and commit as one differentiated local commit when authorized.
