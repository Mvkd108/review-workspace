# 2026-09-30 — full product review and remaining work

**Verdict: BLOCKED. Do not release yet.** Nine focused reproductions expose
execution, review-authority, budget, and browser-evidence defects. The existing
license gate also fails. This is a review, not an implementation slice.

Reviewed successor: `C:/Users/madha/projects/review-workspace-next`, branch
`codex/t3-foundation`, HEAD `48e06510d`. Its production checkout was clean before
and after review. This context checkout is `codex/t3-continuation-context` at
`604589f`; pre-existing modified context and untracked handoffs were preserved.
No production code, provider configuration, live database, or registered
worktree was changed. No commits, pushes, PRs, or provider model calls were made.

The scope is the custom product from framework/coordinator input through
dispatch, persistence, recovery, Git verification, checks, human acceptance,
browser evidence, workspace UI, and release wiring. This is not an audit of all
unrelated upstream T3 features. There was no existing Graphify graph to query;
the evidence below comes from direct source inspection and runnable checks.

## Verification performed

| Check | Current result |
| --- | --- |
| Domain/store/harness/harness-t3 and server product tests, from root | 42 files, 388 passed |
| Workspace/adaptive UI and provider-settings tests, from web package | 8 files, 109 passed, 1 failed |
| Product HTTP integration and two guarded real-Codex suites, from server package | 3 passed, 2 skipped |
| Six scoped typechecks: harness, domain, harness-t3, store, server, web | Passed; advisory Effect suggestions remain |
| Additional review reproductions | 9 failed, 2 control cases passed |
| License inventory | Failed: 1272 production dependencies; 1263 allowed, 8 reviewed obligations, 1 unresolved |
| Successor `git diff --check` | Passed; checkout clean after temporary tests removed |
| Context strict handoff check | Passed after report and queue updates |

Existing tests total **500 passed, 1 failed, 2 skipped**. The existing failure is
`ProviderSettingsForm.test.ts:31`: it expects the obsolete OpenCode password
description. The reproduction failures are additional defects, not failures of
the unchanged existing suites. A real local browser-preview evidence test passed
in the product suite; this does not constitute a full authenticated workspace
walkthrough. No new live multi-agent or account-entitlement proof was attempted.

Reproduction artifacts:

- [Assertions and raw results](assets/2026-09-30-review-audit-results.json).
- [Reproduction source](assets/2026-09-30-review-audit-reproductions.test.ts).

To rerun, copy the source into the successor as
`packages/product-store/src/ReviewAudit.temporary.test.ts`, run
`pnpm exec vp test run packages/product-store/src/ReviewAudit.temporary.test.ts`
from its root, then remove that exact temporary file. The source uses the
existing test helpers, in-memory SQLite, fake providers, and disposable Git
repositories; it does not send real provider prompts. Keep the failures as
regressions when fixing their respective behaviors, rather than shipping this
combined temporary audit fixture as a permanent suite.

## Reproduced defects — fix before the integrated beta gate

All nine are high-priority correctness findings. The first six directly affect
execution authorization or review readiness; the others affect budget accuracy
and evidence truthfulness.

1. **Recovery duplicates an in-progress dispatch.**
   [ProductRunLive.ts:981](/C:/Users/madha/projects/review-workspace-next/packages/product-store/src/ProductRunLive.ts:981)
   treats a persisted run with no session id as proof that no live dispatcher
   owns it and calls `deliverOrFail` again. During `startRun`'s asynchronous
   `createSession`, the consumer/reconcile path can see precisely that state.
   The reproduction interleaves recovery at that boundary and gets **two
   sessions and two sends for one command**. This confirms the September 27
   live finding and identifies the missing ownership boundary. A unique
   dispatch row alone cannot fix this: recovery uses the existing row.
   **Done when:** live start and recovery share an exclusive durable delivery
   claim; concurrent refreshes cannot create/send twice; actual restart windows
   remain recoverable and ambiguous delivery retains its lease.

2. **Evidence for one step is returned for another.**
   [verification.ts:233](/C:/Users/madha/projects/review-workspace-next/apps/server/src/product/verification.ts:233)
   ignores `stepId` and returns the last evidence under the plan-wide run id.
   After evidence A and B are saved, selecting A returns B. The acceptance
   computation compares fingerprints, but never requires matching evidence
   worktree/session identity. This can produce a false refusal, a wrong diff,
   or a false pass where different worktrees have identical fingerprints.
   Reviewed markers and acceptance also use plan-wide keys: the acceptance
   table has one row per `run_id`, and project overview applies that decision
   to every sibling run.
   **Done when:** evidence, findings, reviewed markers, and acceptance are
   selected and stored by the actual step identity, with migration coverage;
   accepting/rejecting one writer does not overwrite or accept its siblings.

3. **Re-verify erases unresolved blocking findings.**
   [verification.ts:220](/C:/Users/madha/projects/review-workspace-next/apps/server/src/product/verification.ts:220)
   creates every evidence record with `reviewFindings: []`. Re-verifying an
   unchanged worktree overwrites the same evidence id and removes its finding.
   The reproduction changes acceptance from blocked to allowed without fixing
   any code. **Done when:** findings survive evidence refresh; an explicit,
   auditable resolution determines whether they still block.

4. **A correction draft clears a blocker before correction runs.**
   [http.ts:1092](/C:/Users/madha/projects/review-workspace-next/apps/server/src/product/http.ts:1092)
   calls `markFindingsCorrected` when a draft is created, and
   [verification.ts:341](/C:/Users/madha/projects/review-workspace-next/apps/server/src/product/verification.ts:341)
   treats any `correctionRunId` as resolved. Merely linking an unexecuted
   correction makes acceptance allowed. **Done when:** linking records intended
   rework, while resolution requires completed, verified correction and an
   explicit review decision. Failed/rejected/unapproved corrections still block.

5. **Changing a required check does not invalidate its old pass.**
   [verification.ts:346](/C:/Users/madha/projects/review-workspace-next/apps/server/src/product/verification.ts:346)
   checks exit code and Git fingerprint, but not the current host-owned
   definition hash. The reproduction runs a passing definition, replaces it
   with a failing definition under the same id, and still gets acceptance
   allowed. The domain already has `statusOf`/`isCurrentResult` for this check.
   **Done when:** acceptance and review compare the current definition hash;
   changed or removed required definitions need a fresh check.

6. **Direct start executes after a failed dependency.**
   [ProductRunLive.ts:276](/C:/Users/madha/projects/review-workspace-next/packages/product-store/src/ProductRunLive.ts:276)
   accepts any terminal dependency, including failed and cancelled. The
   scheduler correctly requires `completed`, but the direct start service/API
   bypasses that rule. The reproduction dispatches the dependent after a failed
   prerequisite. **Done when:** both routes use successful dependency completion
   and refuse execution after failure/cancellation.

7. **Parallel asynchronous allocation exceeds the call ceiling.**
   [ProductRunLive.ts:362](/C:/Users/madha/projects/review-workspace-next/packages/product-store/src/ProductRunLive.ts:362)
   reads budget before asynchronous worktree allocation and records no
   reservation. With two isolated writers and a one-call ceiling, both see zero
   calls, both allocate, and both send. The reproduction yields at allocation
   and observes two sends; the synchronous fake control passes, explaining why
   existing tests miss it. Both dispatch paths also turn a budget-read error
   into permission to continue.
   **Done when:** claims/reservations enforce call limits atomically across
   steps, read failures fail closed, and failed allocation rolls back a
   reservation without releasing an unrelated live writer.

8. **Spend and route totals count the same events once per step.**
   [ProductStoreLive.ts:1627](/C:/Users/madha/projects/review-workspace-next/packages/product-store/src/ProductStoreLive.ts:1627)
   loops through runs, but each `run.runId` is the plan id. Each iteration reads
   every step's events. The same pattern exists in the budget HTTP response and
   route-acceptance token sum. Two sessions costing $1 and $2 are counted as $6,
   incorrectly exhausting a $5 ceiling. Per-step UI usage and prompter handoff
   also read the entire plan's events. **Done when:** per-session/step events
   are scoped, plan totals sum each turn once, and the implementer receives its
   own prompter dependency's output even with concurrent sibling activity.

9. **Edited browser assertions replay an obsolete result.**
   [browserChecks.ts:150](/C:/Users/madha/projects/review-workspace-next/apps/server/src/product/browserChecks.ts:150)
   keys replay on recipe id and diff fingerprint, ignoring recipe content.
   Changing a passing assertion to one that should fail still opens no browser
   and reuses the old pass. The replay can then label it with the new recipe's
   fingerprint. **Done when:** evidence/replay identity includes the executed
   recipe fingerprint; changing actions, assertions, viewport, or target needs
   a new run. Also compare against current Git state, rather than treating the
   last saved verification fingerprint as proof the worktree remains unchanged.

## Additional code-inspected work and risks

These were traced in source but do not have a failing reproduction in this
session. They should be confirmed with narrow tests while fixing the affected
slice; do not describe them as newly proven live failures.

- **Cancellation is not fenced before dispatch.**
  `PipelineSchedulerLive.ts:229` persists cancellation only after waiting for
  provider cancel/refresh calls. Concurrent reconciliation can start a ready
  step while cancellation is waiting, and a reconcile pass uses its previously
  loaded lifecycle state. Persist stop intent first and recheck it at the
  dispatch claim. Keep leases until provider stop is proven.
- **Budget override cannot resume a budget-stopped pipeline.** `startStep`
  converts `budget-exceeded` into a failed run; the scheduler then treats the
  pipeline as terminal. Granting the existing override changes the budget but
  does not remove that failed run or terminal lifecycle. Represent this as an
  actionable budget pause and resume the unsent step after approval.
- **Reviewer input does not contain the implementers' change.**
  `frameworkRouting.ts:262` allocates a fresh isolated worktree for the reviewer
  with only a generic objective. The executor only composes a prompter handoff;
  it does not pass dependency patches/worktree paths/check evidence. A reviewer
  of isolated uncommitted changes therefore starts from unrelated HEAD state.
  Route actual dependency evidence to a read-only review session.
- **Framework version and policies do not survive into execution.** Framework
  definitions are versioned, but `StructuredPlan` carries no framework id/version
  and `buildFrameworkPlan` does not copy them. Stored stages' dependencies/counts,
  retry/timeout, question/correction routing, and approval gates are largely
  configuration without runtime consumers. `single-shared` uses
  `${projectId}-worktree` as a filesystem path and structural validation rejects
  multiple steps using the same existing path even when sequential. Implement
  the bounded supported settings, pin their provenance, or explicitly reject
  unsupported options; avoid presenting them as functioning policy.
- **Filesystem identity is only slash normalization.** `leases.ts:168` does not
  resolve `.`/`..`, case aliases on Windows, or links. Worktree identity must
  converge before lease lookup; otherwise alternative spellings evade the
  unique-writer backstop. Add an OS-aware identity test at the host boundary.
- **Committed changes need a stable review base.** Git verification compares the
  working tree with its current HEAD. A provider committing its work produces a
  clean diff with no changed files. Capture the approved run's baseline and
  include commits since that baseline in review, or explicitly limit supported
  provider behavior. Do not report a clean worktree as proof of no agent change.
- **Git filenames and read failures need honest handling.** Changed paths use
  newline-delimited Git output with default quoting; unusual filenames can be
  misidentified. Untracked reads fall back to empty content on any read error.
  Use Git's unambiguous path output and represent unreadable evidence as an
  error/unknown state. Binary-change identity passed the audit control and is
  not reported as a defect.

## Remaining product, real-use, and release work

### Complete the current review experience

1. Open/serve the already-persisted bounded screenshot artifacts through an
   authenticated UI path. The Verify panel renders results and Run but does not
   expose the artifacts. Bound screenshot generation before transfer as well
   as persistence, and define cleanup/retention for accumulating artifacts.
2. Provide a small recipe-creation/edit path, or a documented host-owned import
   path. The main UI currently cannot create the first recipe. Preserve browser
   evidence as advisory and fix replay identity before making it prominent.
3. Make provider/model setup reachable from the workspace using existing T3
   settings. Complete aliases/default-role preferences and truthfully expose
   unsupported effort/session options. Broader session reuse/max-turn controls
   should only be added when their runtime behavior is implemented.
4. Run a full authenticated `/workspace` walkthrough, at desktop and 900px,
   through framework creation, approval, live activity, multi-question and
   permission decisions, cancel, silent-run quarantine, provider-stop recheck,
   verification, check failure/staleness, correction, rejection and acceptance.
   Verify keyboard access, reconnect/offline/error states and a 500-file change
   set. Existing fixture-gallery screenshots cover only part of this.

### Prove the live workflow after the safety fixes

1. Correct per-launch prerequisites without editing global auth/config stores.
   Read-only recheck on September 30 found Codex **0.125.0**, Claude **2.1.263**,
   OpenCode **1.18.31**, no listener on OpenCode port **41902**, and scheduled task
   `t3-oc-server` in **Ready**, not Running. Installed Node **24.13.0** is below
   the declared **^24.13.1** minimum. The recorded working Codex proof required
   **0.153.4** and an entitled model (`gpt-5.5` then); current auth, quota and
   model entitlement were not tested. Version output is not authentication proof.
2. Rerun Direct and Manual parity to actual successful completion; demonstrate
   restart, cancellation, silent recovery and lost-ack protection without a
   second send. Exercise the real checks and operator acceptance from the UI.
3. Execute the two-project/three-backend gate, including one approval, two
   isolated writers, a reviewer consuming their actual evidence, checks,
   restart, correction and final human decision. Test explicit named-agent
   routing with preserved context and two distinct version-pinned frameworks.
4. Record a non-secret ledger and a criterion-by-criterion verdict. The September
   6 provider CLI ledger and its conditional-go recommendation do not prove the
   current successor integration. Current real-Codex tests were skipped in this
   review, so historical capstone evidence is historical.
5. Compare the five planned manual/app tasks if affordability claims are part
   of launch messaging: correctness, real calls, latency, reported usage and
   cache behavior. Unknown stays unknown. A measured-spend ceiling does not
   guarantee a hard future-dollar cap when providers do not report cost.

### Finish distribution and release validation

1. Resolve the bundled production `@anthropic-ai/claude-agent-sdk@0.3.260` policy
   finding. The existing inventory still refuses it; choose supported external
   user-supplied loading, an excluded provider, or documented distribution
   authorization. A manifest-only optional flag does not remove static runtime
   imports/bundled code. Prove startup and truthful provider availability when
   the SDK is absent. This report makes no new legal determination.
2. Wire the meaningful license gate into release CI and satisfy the eight
   reviewed LGPL/MPL notice/source/relink obligations for the actual artifact.
   Preserve upstream MIT and original Apache notices. The current release
   workflow does not run `licenses:check`.
3. Fix the one stale provider-settings expectation. Run the release build,
   clean frozen-lockfile install, first-run pairing/project/provider setup,
   Windows artifact/installer and restart/migration checks using isolated state.
   None of the clean installation or artifact checks was performed here.
4. Audit the real persistence/export/log/artifact boundaries for secrets and raw
   output, beyond clean fabricated redaction fixtures. Measure shell <2s, useful
   warm workspace <5s near 20 work units, immediate local plan preview with no
   vendor call, and bounded large-diff rendering against the release build.
5. Reconcile product identity and startup documentation before publication:
   user-supplied AGENTS bounds the review workspace, while older launch/product
   docs describe a Drive-and-Verify pivot; this needs an owner decision rather
   than silently overriding instructions. Startup docs still claim no Codex
   protocol mismatch and recommend 0.125.0 despite the later recorded working
   0.153.4 requirement. Consolidate old completed/uncommitted/blocked rows so
   one current queue and gate are authoritative. Set the actual release name,
   version, distribution channel and installation instructions.

## Work already present — avoid rebuilding it

Provider-neutral harness and T3 boundary; stored plans and fingerprint approvals;
framework storage and presets; explicit prompter handoff; scheduler and normalized
events; writer leases and silent-provider quarantine; trusted-check runner;
per-file diff and reviewed markers; adaptive fixed safety frame; project/worktree
navigation and archive/restore; required/advisory display; deterministic route
suggestion/ledger; provider-reported usage; budget wiring; browser recipes,
bounded screenshot persistence and existing review surfaces.

These are substantial foundations, but their multi-step interactions need the
fixes above. Learned Laya routing, large project memory, the 223-pattern catalog,
additional Pi/Hermes providers, new browser engines, and new orchestration
infrastructure can remain deferred. They do not remove the release blockers.

## Ordered continuation and checkpoint

1. Exclusive dispatch/recovery ownership, cancellation fencing and successful
   dependency checks; retain the focused failing cases as regressions.
2. Step-scoped evidence/acceptance/events, durable finding resolution, current
   check-definition gating, and review of the actual produced change.
3. Atomic budget reservations, unique usage aggregation and resumable budget
   pauses; browser replay identity/current-code freshness.
4. Truthful framework settings/version provenance and the small remaining UI
   paths; integrated browser/accessibility/large-diff proof.
5. Provider prerequisites and the complete live gate; resolve distribution in
   parallel, then clean-install/artifact/security/performance release validation.

First recommended action: reproduce the live-start/recovery race with the saved
audit source and fix the shared delivery ownership boundary. Do not expand
fan-out until its no-duplicate assertion passes.

Checkpoint recommendation: preserve the existing dirty context separately from
this review; checkpoint coherent successor fixes one concern at a time. Its
branch is ahead of cached `upstream/main` by 75 commits, which alone does not
establish whether the fork's remote backs them up. No fresh fetch or remote
publication check was performed. Do not stage pre-existing context en masse.
