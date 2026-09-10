# Product HTTP surface — 2026-09-11

Continuation of `sessions/2026-09-10-durable-host.md`. The successor is at
`codex/t3-foundation`; this slice composes the durable product store into the
running server composition and exposes the durable plan/approval/dispatch flow
through a real HTTP surface, still without editing any T3 decider/projector.

## What was built

Wire contract (`packages/product-store/src/http.ts`, new):

- Wire schemas mirroring the product-domain shapes (`StructuredPlanWire`,
  `PlanApprovalWire`, `TrustedCheckConfigWire`, `VerificationEvidenceWire`,
  `HumanAcceptanceWire`, `PrepareDispatchRequestWire`, `PreparedDispatchWire`,
  `CompleteDispatchRequestWire`, `ReconcileResultWire`), so a client (or the
  future operator UI) imports one typed contract.
- Product HTTP errors (`ProductHttpValidationError` 400,
  `ProductHttpNotFoundError` 404, `ProductHttpConflictError` 409,
  `ProductHttpInternalError` 500) using `Schema.TaggedErrorClass` with
  `HttpServerRespondable`, plus `EnvironmentScopeRequiredError`.
- `ProductHttpApi` (`HttpApi.make("product")`): 13 endpoints under
  `/api/product/*` — save/load plan, save/load approval, save/list check
  definitions, save evidence / load evidence by run, save/load acceptance,
  prepare/complete dispatch, reconcile — every endpoint gated by
  `.middleware(EnvironmentAuthenticatedAuth)`.
- `packages/product-store/package.json`: added the `./http` export and the
  `@t3tools/contracts` dependency.

Handlers (`apps/server/src/product/http.ts`, new):

- `productHttpApiLayer` implements all 13 handlers with `HttpApiBuilder.group`,
  using `annotateEnvironmentRequest` + `requireEnvironmentScope`
  (`AuthOrchestrationOperateScope` for writes, `AuthOrchestrationReadScope`
  for reads) from the host's `auth/http.ts`.
- Dispatch failures map to typed HTTP errors: missing/unapproved/invalid plan
  and worktree-required → 400; lease-held / already-dispatched /
  duplicate-command → 409; unknown → 500.
- `saveApproval` now also transitions the stored plan through the domain
  state machine and re-saves it, so `prepareDispatch` validates against the
  embedded approval state (the durable integration test had done this manually).

Host composition (`apps/server/src/server.ts`, modified):

- `makeRoutesLayer` gains a product branch:
  `HttpApiBuilder.layer(ProductHttpApi)` provided with `productHttpApiLayer`,
  `ProductStoreLive.pipe(Layer.provide(PersistenceLayerLive))`,
  `ProductDispatchLive.pipe(Layer.provide(ProductStoreLive.pipe(Layer.provide(PersistenceLayerLive))))`,
  and `environmentAuthenticatedAuthLayer`.
- The `ServerSelfUpdate` chain already self-contained `SqlClient` inside its
  provides; the product branch does the same, so `makeRoutesLayer`'s
  requirement surface is unchanged (no leak into the CLI command tree or
  `server.test.ts`).

Domain addition (`packages/product-domain/src/planLifecycle.ts`):

- `applyApproval(plan, approval, now)` drives a client approval through the
  state machine (draft → awaiting-approval → approved, or rejection), refusing
  out-of-order transitions (`already-approved`, `not-awaiting-approval`,
  `immutable`). Covered by two new tests in `plan.test.ts`.

Integration test (`apps/server/integration/productHttp.integration.test.ts`,
new):

- Serves the product `HttpApi` on an ephemeral port with the real
  `ProductStoreLive` + `ProductDispatchLive` over the host SqlClient, with
  `EnvironmentAuthenticatedAuth` replaced by a test middleware that always
  authenticates an operator holding both orchestration scopes.
- Runs the durable loop over real HTTP: POST plan → POST approval → POST
  prepare dispatch (asserts pinned `providerModelId`) → duplicate prepare
  refused with 409 → GET reconcile shows exactly the one in-flight dispatch.
- Uses the `bin.test.ts` live-server pattern (`HttpRouter.serve` +
  `NodeHttpServer.layer` + `FetchHttpClient.layer`); the whole HTTP program runs
  under one `appLayer` provide so the ephemeral port stays live.

## Verification

- `pnpm --filter @review-workspace-next/product-store typecheck` — passes.
- `pnpm --filter @review-workspace-next/product-domain typecheck` — passes.
- `pnpm --filter @review-workspace-next/product-domain test` — 68/68 pass
  (two new `applyApproval` tests).
- `pnpm --filter @review-workspace-next/product-store test` — 16/16 pass.
- `pnpm --filter t3 typecheck` — passes (0 errors; pre-existing upstream
  suggestions remain).
- `pnpm --filter t3 test -- integration/productHttp.integration.test.ts integration/durableDispatch.integration.test.ts integration/verticalSlice`
  — 3/3 pass.
- `vp lint` on the new/changed files — 0 errors, 0 warnings.

## Composition notes (requirement-leak debugging)

- `Layer.provideMerge(ProductDispatchLive)` alone leaked `ProductStore` into
  `makeRoutesLayer`; `Layer.provide(ProductDispatchLive.pipe(Layer.provide(ProductStoreLive)))`
  resolves the sibling requirement.
- `ProductStoreLive` requires `SqlClient`, which is not in scope at the
  `makeRoutesLayer` boundary; providing `PersistenceLayerLive` inside the
  product branch self-contains it exactly like the `ServerSelfUpdate` chain
  self-contains `SqlitePersistenceLayerLive`.

## Limits

- The product surface is reachable in the running server composition, but the
  operator UI (NEXT.md item 3) is still not connected; the live Codex scenarios
  still wait on the subscription usage window.
- `saveApproval` validates against the stored plan via the domain state
  machine; a rejected/draft approval record is persisted without touching the
  plan.
- No T3 decider/projector was edited. No changes were pushed or published;
  differentiated commits remain local only.

## Local checkpoint — September 11

Committed the durable store and authenticated HTTP surface together as
`2e5c99b0e` on `codex/t3-foundation` in the successor repository, as requested
by the operator. Focused verification immediately before committing: 87 tests
passed across 12 files (domain, store, and three server integration scenarios),
both product packages passed type checking, focused lint passed, and
`git diff --check` passed. The commit hook formatted staged files. Nothing was
pushed and no PR was created. This is an implementation checkpoint, not release
approval; the operator UI and real-provider full flow remain pending.

## Next

- Operator UI: connect composer, preview, approval/revision, run timeline,
  Verify, and final acceptance to the product HTTP surface (NEXT.md item 3).
- Re-run the live Codex scenarios after the usage window resets.
- Continue from local successor checkpoint `2e5c99b0e`.
