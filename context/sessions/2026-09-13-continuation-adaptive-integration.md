# Continuation — adaptive workspace integration + review-detail backend — 2026-09-13

Owner: `codex/t3-foundation` (implementation) and `codex/t3-continuation-context`
(context). This note covers the evening continuation after Phase 2: the
adaptive workspace V2 integration and the review-detail backend.

## Coordination note

The adaptive branch (`codex/adaptive-workspace-v2`, worktree
`review-workspace-next-adaptive-ui`, head `74a61c1a7`) was integrated by
cherry-picking its four commits (`d76e1b4fe` → `74a61c1a7`) onto
`codex/t3-foundation` in order; all are new-file-only, none was an ancestor, and
the isolated adaptive worktree is preserved. Concurrent launch-lane commits were
reconciled rather than overwritten (`121daed6b`, `deee883af`).

## What landed

- `d032a0616` — `buildFrameworkPlan` HTTP endpoint (framework → approval-gated
  draft plan + fingerprint; missing model stops the build).
- `cbb91aa5a` — isolated-worktree steps create a unique ref-safe branch from
  HEAD; `121daed6b` — reconciliation regression tests (branch determinism,
  worktree-creation failure holds no lease, real-git `worktree add -b` refusal,
  framework build over HTTP).
- `deee883af` — review-detail backend: `GET .../review` (evidence + per-file
  reviewed state + merge readiness), `POST .../diff` (one file, change-set
  scoped, traversal-proof), `POST .../files/reviewed` (hash-bound markers,
  migration 10).
- `322cfe758` — adaptive workspace integration: real `factsAdapter` mapping
  product wire types into `AdaptiveWorkspaceFacts`, `useAdaptiveWorkspace`
  state hook (live data, submission guard, resettable overrides),
  `workspacePanels.tsx` extraction, and `AdaptiveWorkspaceSurface` as the
  principal `/workspace` surface. Awaiting-approval attention items carry a
  server-computed plan fingerprint so approval is fingerprint-correct.

## Files changed (Slice 1)

- `apps/web/src/features/adaptive-workspace-v2/factsAdapter.ts` (real adapter)
- `apps/web/src/features/workspace/adaptiveWorkspaceState.ts` (new; state hook)
- `apps/web/src/features/workspace/workspacePanels.tsx` (new; panels extracted)
- `apps/web/src/features/workspace/WorkspacePage.tsx` (composition + adaptive mount)
- `apps/web/src/features/workspace/WorkspacePage.test.tsx` (event fixtures widened)
- `apps/web/src/features/workspace/productApi.ts` (new endpoints + wire types)
- `apps/server/src/product/projectReview.ts` (attention plan fingerprint)
- `packages/product-store/src/http.ts` (AttentionItemWire planFingerprint)

## Checks run

- Web typecheck `tsgo --noEmit`: clean.
- product-store: 81 passed. server projectReview + credentialRedaction: 9
  passed. productHttp integration: 2 passed (full surface suite).
- Web adaptive baseline: 60 passed; workspace suite: 11 passed.
- `git diff --check`: clean.

## Next recommended action

Slice 2 UI: build the review detail interface (summary, files, one-file
diff, secondary full diff, required/advisory checks, activity, findings,
acceptance/correction history, conflict/merge-readiness explanations) over the
`deee883af` review endpoints, then Phase 3 state coverage + browser
verification.
