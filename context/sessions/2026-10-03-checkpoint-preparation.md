# October 3 — checkpoint review and preparation

Active implementation: `C:/Users/madha/projects/review-workspace-next`.
Branch `codex/t3-foundation`, HEAD `48e06510d43e95290bf4e48aeb48311e1496c9a3`.
Read the project context and October 1 handoff before implementation inspection.
The user-supplied bounded review-workspace scope governs. Sources, registered
worktrees, live state, global tools/configuration and private auth fixtures were
preserved. No subagents, provider calls or browsers were used.

## Result and limits

The checkout has 69 modified tracked files and four new source/test files.
Four other untracked files are temporary pointer/proof material and excluded.
The index is empty; no commit, push, PR or publication has occurred.

Reviewed the substantive pending diffs and prepared three whole-file groups.
Core execution, review and usage changes share ProductRun/ProductStore, HTTP,
schema migrations and one behavioral regression suite; splitting their hunks
would create an unnecessary intermediate contract mismatch. The GUI follows
the core wire changes. Claude/distribution is a separate concern.
Validation covers the combined working tree; intermediate commits have not been
created or independently checked. Recheck the allowlists and diff before staging.

The only successor edit in this session is
`docs/internals/review-workspace-local-beta.md`: removed the blanket claim that
all documented paths were exercised, replaced stale Codex/quota/missing-GUI
claims with the October 1 recorded evidence and pending gates, distinguished
historical server timing from browser performance, and corrected the recovery
instruction to use a new approved plan after terminal failure/cancellation.
No production logic changed in this session.

## Fresh automated evidence

Portable Node 24.13.1; existing local dependencies; no installation performed.

| Scope | Files | Tests | Result |
| --- | ---: | ---: | --- |
| product-domain, product-store, harness, harness-t3 | 26 | 255 | passed |
| Selected server safety/verification/Git/review/usage/SDK and HTTP integration | 9 | 58 | passed |
| Workspace/adaptive workspace/provider-settings web unit tests | 8 | 112 | passed |
| Desktop artifact and CLI external-dependency packaging tests | 2 | 84 | passed |
| Total, distinct files in this run | 45 | 509 | passed |

Six scoped typechecks passed (harness, harness-t3, product-domain, product-store,
server and web). Changed-file formatting passed; changed-file lint exited 0
with warnings; `git diff --check` and advisory context validation passed. The
edited startup guide also passed its final formatting check. An initial lint invocation used an
unsupported output-format flag and was rerun successfully without it.
Strict dependency-license inventory: 1228 checked, 1220 allowed, eight review
obligations, zero unresolved, exit 0. Artifact-specific obligations remain open.
These test counts overlap October 1 and are not cumulative evidence.

No fresh live-provider, visual/keyboard, performance or installer proof was
collected. The server tests use deterministic providers/HTTP fixtures; the web
tests are unit tests. No clean root-lock installation or native installer is
claimed. Neither repository contains `graphify-out/graph.json`; review used
source diffs rather than constructing a new graph or making extra model calls.

## Proposed local checkpoints — explicit file allowlists

Use the existing branch. No push or PR is authorized by this preparation.
Only commit after the operator authorizes it. No wildcard staging.

### 1. `fix(product): preserve dispatch, review and usage authority` — 49 files

```text
apps/server/integration/harnessDispatch.integration.test.ts
apps/server/integration/productHttp.integration.test.ts
apps/server/integration/realCodexProductRun.integration.test.ts
apps/server/src/orchestration/Layers/ProviderRuntimeIngestion.activity.test.ts
apps/server/src/orchestration/Layers/ProviderRuntimeIngestion.ts
apps/server/src/product/browserChecks.ts
apps/server/src/product/gitEvidence.ts
apps/server/src/product/http.ts
apps/server/src/product/projectReview.ts
apps/server/src/product/t3Runtime.ts
apps/server/src/product/verification.test.ts
apps/server/src/product/verification.ts
apps/server/src/product/reviewSafety.test.ts
packages/harness-t3/src/T3Harness.ts
packages/harness-t3/src/backend.ts
packages/harness-t3/src/createSession.test.ts
packages/harness-t3/src/streamEvents.test.ts
packages/harness-t3/src/translate.test.ts
packages/harness-t3/src/translate.ts
packages/harness/src/contract.test.ts
packages/harness/src/event.ts
packages/harness/src/fake.ts
packages/harness/src/service.ts
packages/harness/src/session.ts
packages/product-domain/src/browserCheck.ts
packages/product-domain/src/executionTarget.ts
packages/product-domain/src/framework.ts
packages/product-domain/src/frameworkPresets.test.ts
packages/product-domain/src/frameworkPresets.ts
packages/product-domain/src/frameworkRouting.test.ts
packages/product-domain/src/frameworkRouting.ts
packages/product-domain/src/humanAcceptance.ts
packages/product-domain/src/leases.test.ts
packages/product-domain/src/leases.ts
packages/product-domain/src/planFingerprint.ts
packages/product-domain/src/planValidation.ts
packages/product-domain/src/structuredPlan.ts
packages/product-domain/src/verificationEvidence.ts
packages/product-store/src/PipelineSchedulerLive.ts
packages/product-store/src/ProductDispatch.ts
packages/product-store/src/ProductDispatchLive.ts
packages/product-store/src/ProductRun.ts
packages/product-store/src/ProductRunLive.ts
packages/product-store/src/ProductStore.ts
packages/product-store/src/ProductStoreLive.ts
packages/product-store/src/http.ts
packages/product-store/src/migrations.test.ts
packages/product-store/src/migrations.ts
packages/product-store/src/worktreeIdentity.ts
```

### 2. `fix(web): show current review checks and browser artifacts` — seven files

```text
apps/web/src/components/settings/ProviderSettingsForm.test.ts
apps/web/src/features/workspace/productApi.test.ts
apps/web/src/features/workspace/productApi.ts
apps/web/src/features/workspace/reviewDetailPanel.tsx
apps/web/src/features/workspace/reviewDetailState.test.ts
apps/web/src/features/workspace/reviewDetailState.ts
apps/web/src/features/workspace/workspacePanels.tsx
```

### 3. `fix(distribution): load user-supplied Claude SDK and preserve notices` — 17 files

```text
.github/workflows/release.yml
THIRD_PARTY_NOTICES.md
apps/server/package.json
apps/server/scripts/cli.ts
apps/server/src/provider/Layers/ClaudeAdapter.ts
apps/server/src/provider/Layers/ClaudeProvider.ts
apps/server/src/provider/Layers/ClaudeSdk.test.ts
apps/server/src/provider/Layers/ClaudeSdk.ts
docs/internals/licensing.md
docs/internals/review-workspace-local-beta.md
docs/user/install.md
docs/user/providers-claude.md
pnpm-lock.yaml
scripts/build-desktop-artifact.test.ts
scripts/build-desktop-artifact.ts
scripts/lib/cli-external-packages.test.ts
scripts/lib/cli-external-packages.ts
```

### Excluded temporary files

```text
.t3-review-final-pack.json
.t3-review-install-path.txt
.t3-review-provider-tools-path.txt
.t3-review-release-pid.txt
```

Do not stage ignored proof logs, private fixtures, the original repository's
unrelated context backlog, or synced sources. Exclusion means preservation,
not cleanup; the earlier rejected private-fixture deletion was not retried.

## Next action

Obtain authorization for the three concrete local checkpoints, then stage only
the exact group, inspect the staged diff, check the intermediate state as needed,
commit, and update CURRENT/NEXT/this handoff after each coherent checkpoint.
Push and PR require separate explicit scope. Integrated authenticated workspace
visual/keyboard validation follows once browser permission is answered; the
successor AGENTS requires explicit agreement before browser/computer use.
Live three-provider/two-project safety, installer prerequisites/artifact,
affordability/privacy/performance, and release identity remain the later gates.
