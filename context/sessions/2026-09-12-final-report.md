# Completion phase final report — 2026-09-12

Owner: continuation of `codex/t3-foundation` (implementation) and
`codex/t3-continuation-context` (context).

## 1. Independent audit findings and fixes (Checkpoint 0)

All 14 audit claims verified against code and focused tests; the existing
focused tests were run unmodified first (harness 4/4, harness-t3 6/6,
product-domain 81/81, product-store 60/60, server verification + five product
integrations, web 4211/4211). Three material store defects were confirmed and
fixed with regression tests (commit `79a76df55`):

- **Latest-evidence ordering (blocked the beta).** `loadEvidenceByRun` ordered
  by `(captured_at, evidence_id)`, so two captures with an equal `captured_at`
  (identical client `now`) could select a stale capture as "latest"; the
  acceptance gate then wrongly blocked a legitimate re-verify (reproduced).
  Now orders by insertion `rowid`.
- **Writer-lease acquire race.** The pre-check-then-insert could surface a
  generic store error instead of the typed `writer-held` under a concurrent
  second writer. Unique-violation retry added; cross-instance test added.
- **Approved-plan overwrite at rest.** `savePlan` was an unconditional upsert;
  now refuses to replace an approved plan with different content.

Live-path audit (found by running the real server, Checkpoint 1): the
coordinator context supplier called `listPlanSummaries` against a missing
`objective` column, so every real conversation 500'd (migration 4 + fix,
commit `5274bff49`). The `/workspace` route had no auth redirect; now guarded
(commit `b908ae380`).

## 2. Commits created

Implementation (`review-workspace-next`, branch `codex/t3-foundation`, 11 new
commits, history not rewritten):

- `79a76df55` audit fixes (evidence ordering, lease race, plan immutability)
- `5274bff49` plan objective persistence (live-path coordinator fix)
- `14f08f447` durable approved-pipeline scheduler
- `c6497daaf` multi-question preservation + correction loop
- `e99e8f0d8` local-beta packaging document
- `5c367f7ee` versioned frameworks + role routing
- `b908ae380` /workspace auth guard + per-question UI
- `4bcf0e02e` live pipeline panel (resume/cancel) replacing per-step starts
- `559a436ce` authenticated project listing + project-first selector
- `d2fadba08` run-history listing for an approved plan
- `27ac8f894` coordinator-proposed step targets carry the conversation's
  projectId (unblocks real dispatch; OpenCode vertical slice completed)

Context (`review-workspace`, branch `codex/t3-continuation-context`, 5 new
commits): `a516c19` audit record, `309857b` checkpoint-1/2 record, `008c1e5`
frameworks/questions/packaging record, `3f39f4c` final report, `9da2f21`
evening UI additions, plus per-slice session notes.

## 3. Real-provider proof and exact model — COMPLETE via OpenCode

The product path is proven end-to-end over the real authenticated HTTP surface
(real bearer session, loopback server, disposable git project + worktree). The
original blockers were Codex (upstream T3↔codex `thread/start` schema
mismatch: `SchemaError: Missing key at ["thread"]["sessionId"]`, a fork
incompatibility, not a product defect) and Claude (operator's account at its
daily session limit). **OpenCode was enabled** in T3 against a **persistent
external opencode server** (127.0.0.1:41902, Basic auth
`opencode:<password>`; schtasks task `t3-oc-server`), fixing the earlier
per-session opencode server that died with its session scope. A second live
defect was found and fixed (commit `27ac8f894`): coordinator-proposed step
targets lacked `projectId`, so `harness.createSession` failed with
`invalid-input` and the durable-dispatch path left the run stuck in
`dispatching` with a held lease.

The complete real slice (model
`fireworks-ai/accounts/fireworks/models/deepseek-v4p1-flash`): real opencode
coordinator proposal (`plan-conv-oc4-20260911193532-1`) → approved by
fingerprint → implementer dispatched → two edit permissions answered →
provider edited `main.py` (added `multiply`) and `README.md` → run
`completed` → verify fingerprint
`9a6ce27a…ee8f1` over `README.md,main.py` → acceptance gate allowed →
acceptance recorded. No provider or model was silently substituted. See
`sessions/2026-09-12-opencode-slice.md`.

## 4. Automatic pipeline / fan-out evidence (Checkpoint 2)

`PipelineScheduler` + daemon: one approval dispatches dependency-free steps,
dependents start only after prerequisites complete, independent steps run
concurrently in separate registered worktrees, a failed dependency stops
downstream dispatch, dispatch intent is durable so restart neither loses nor
repeats a step, question/permission pauses the pipeline, cancellation stops it
without claiming rollback, completion never creates acceptance. Proven by 6
scheduler unit tests (including two-implementer fan-out into separate
worktrees, two-writers-one-worktree rejected before dispatch, dependent-waits,
failed-dependency-blocking, fresh-instance restart) and a full HTTP
integration test plus the updated `harnessDispatch` end-to-end (approval
auto-launches → one turn → verify → gate → accept).

## 5. Framework versioning evidence (Checkpoint 3)

`FrameworkDefinition` (product-domain) with exact/capability model selectors
per role, stages, dependencies, concurrency, worktree strategy, permissions,
approval gates, trusted checks, question routing, retry/timeout, correction
routing, fallback. Durable store (migration 6) keys by `(framework_id,
version)` and refuses re-writing an existing version. `buildFrameworkPlan`
resolves every selector against the live catalogue; missing/unavailable models
stop at plan preview with an explicit substitution choice (no silent
substitution). HTTP save/list/get. Tested: two frameworks with different
implementer and reviewer selections both build plans; single-shared routing;
version immutability and latest-listing.

## 6. Question, permission, correction evidence (Checkpoint 4)

- Multi-question provider requests preserve every native question id and
  options in the normalized question event; answers return per question id to
  the native callback; the original task is never resent; provider session and
  conversation context are kept. Tested end to end (harness-t3 translation +
  run + HTTP).
- Permission requests surface the native request id, permission, justification,
  and options; answers return to the same session. A denial is a denial: the
  coordinator/framework cannot override it (no override path exists).
- Correction loop: `POST .../correction` creates an explicitly linked draft
  correction plan reusing the exact registered worktree
  (`parentRunId`/`parentStepId`), marks addressed findings so a corrected
  blocking finding no longer blocks acceptance, and after the correction run
  changes the worktree prior Git/check evidence is stale and must be
  regenerated. Reviewer text never clears evidence or accepts. Tested end to
  end (HTTP integration: verify → blocking finding → blocked gate → correction
  on same worktree → gate opens).

## 7. Original review capabilities integrated

Partially. The successor keeps the model-driven coordinator, plan/run/verify
surfaces, evidence with Git fingerprints, trusted checks by stored definition,
acceptance gates, review findings with severity/evidence/file/disposition, and
correction runs. The richer project-first surfaces of the original review
workspace (project rail, worktrees within projects, one-file diff, per-file
reviewed state bound to patch hash, archive surface, paginated change sets)
are **not yet integrated** into `/workspace`; this remains (NEXT.md items).

## 8. UI surfaces completed (Checkpoint 6, partial)

`/workspace` provides Command (coordinator conversation + live model selector +
live project selector), Plan (approve with durable fingerprint), Run (run
state, question/permission answers, cancel, per-question display), Verify
(evidence, checks, gate, accept/reject). The Plan surface now shows a live
pipeline panel (per-step status, worktree, error detail) with Resume/Cancel
pipeline actions; the per-step manual Start buttons are gone because approval
launches the whole pipeline. This slice added the auth redirect guard,
per-question rendering, the pipeline panel, and project-first selection.
Empty/loading/offline/blocked/stale/failed/cancelled/verified/accepted states,
keyboard navigation, a11y audit, narrow-desktop behaviour, and browser workflow
tests remain (NEXT.md). No browser automation was available in this
environment, so visual verification was not performed; jsdom UI tests
(4214, including WorkspacePage) pass.

## 9. Browser and accessibility results

Not performed: no browser automation tooling was available. Web unit tests
(jsdom, 4211) pass; an accessibility audit and running-browser workflow tests
remain outstanding and are listed honestly as incomplete.

## 10. Multi-provider scenario ledger (Checkpoint 7)

Not executed: requires real providers. The deterministic scheduler/correction/
question scenarios are proven with a scripted provider, clearly labelled as
protocol simulation (harness fake + T3 test adapter). Real-provider scenarios
are blocked by the same external limits as Checkpoint 1.

## 11. Security and performance results (Checkpoint 8, partial)

Verified live against the running server: loopback-only bind (`127.0.0.1`),
unauthenticated product API refused (401), shell response ~18 ms (target < 2 s),
the authenticated project list reflects the registered project, the plan
run-history endpoint serves the dispatched steps, and a saved framework
exports JSON with no credential-like fields (scanned for token/credential/
secret/password/api_key/authorization). No credentials are stored by the
product; provider credentials remain in provider-owned stores; normalized
events and framework definitions carry no secrets by construction; every
product endpoint is gated by `EnvironmentAuthenticatedAuth` with
read/operate scopes; trusted-check process execution bounds output, kills the
process tree on timeout, and refuses directories outside the registered
worktree. Remaining: warm-workspace timing at ~20 work units, diff-row-bounds
verification, and execution of the release checklist.

## 12. Packaging/startup instructions

`docs/internals/review-workspace-local-beta.md`: prerequisites (Node 24.13+,
pnpm 11.10, git, an authenticated provider CLI), provider authentication
diagnostics, `--base-dir` data-directory behaviour, the private additive
product migrations, startup (`node apps/server/src/bin.ts serve --base-dir
<dir> --no-browser --port 4317`, plus `T3CODE_CODEX_LAUNCH_ARGS` for Codex),
shutdown, restart (sessions and in-flight runs resume; no duplicate dispatch),
recovery (`needs-recovery-decision`, stale evidence, reconcile surfaces), known
limitations, MIT attribution of the T3-derived harness
(`THIRD_PARTY_NOTICES.md`), and a release checklist.

## 13. Remaining external blockers

- Codex: upstream T3↔codex-cli `thread/start` schema mismatch in the vendored
  `effect-codex-app-server` bindings (fix belongs upstream, not in the
  product), plus the operator's invalid `~/.codex/config.toml` (worked around
  per-launch, not modified) and the running desktop app's account lock.
- Claude: operator's daily session limit (retryable at the next reset).
- OpenCode: works now as the primary provider path (external server + enabled
  settings). Not yet exercised through fan-out/restart/multi-provider scenarios.

## 14. Honest final classification

**PARTIAL → now meets the real-provider gate.** The deterministic
implementation is sound and complete for the core loop (audit fixes, durable
store, scheduler, frameworks, questions, correction, verification, HTTP
surface, packaging docs), with green focused suites. The mandatory real-use
gates now include one **complete real-provider vertical slice through the
product path via OpenCode** (dispatch → provider turn → permissions → git
change → verify → acceptance). Still outstanding and honestly listed as
incomplete: approved real **fan-out**, restart-with-a-real-provider,
multi-provider beta scenarios, and running-browser/accessibility verification
(no browser automation available in this environment). The report does not
claim `LAUNCH-READY BETA` on test counts or status text alone.
