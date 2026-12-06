# Next steps

## Consolidation, 5-provider setup, and Living map UI — December 6

1. Commit the shared-memory and handoff hardening slice in `review-workspace-next` (see `sessions/2026-12-06-shared-memory-hardening.md`), then run `C:\Users\madha\projects\consolidate-review-workspace.ps1` from a standalone PowerShell window once no terminal/IDE holds `review-workspace` open.
2. Confirm the consolidated folder's desktop app launches and renders.
3. Configure the five target provider instances in Settings -> Providers:
   - Two `claudeAgent` instances with separate `CLAUDE_CONFIG_DIR` paths.
   - One `codex` instance (with `service_tier=fast` override if `~/.codex/config.toml` still has `default`).
   - Gemini via the ACP registry (`gemini` CLI) or `opencode`.
   - DeepSeek via `opencode` (with DeepSeek API key / provider config).
4. Prototype the Living map direction, then build it as a custom layer and
   theme over T3 screens. Use Impeccable, Taste and Emil's motion skills.
5. Prove Claude, Codex, Gemini, and DeepSeek live through the product path.

## UI polish — October 30

Staged, inner tabs included. Next: the 7-day kill test, as below.

## Custody redesign — October 14

Built and staged (web build, then server `cli.ts build`); launcher recreated.
Open Review Workspace in the desktop window to confirm the redesign visually.
Adaptive engine revamp and the mkdir.directory UI polish are built and staged. AI-suggested layouts
(October 15) are built and off by default: during the kill test, turn on "log
only" with a cheap model and compare the tally before choosing "use when safe". Use the app for the 7-day
kill test, then export the layout log from the Layout toolbar ("Export layout
log") and judge whether adaptive layouts beat Standard. AI-suggested layouts stay
off. Keep the custody grammar for
future UI: solid = proven by Git or the operator, hollow = only claimed; never
draw an agent claim as proof. Optional second slice: recompose the inner panels
(Templates builder, Usage form, plan/run/verify) in the same language.
See `sessions/2026-10-14-custody-redesign.md`.

## Taste/shadcn redesign — October 12

The requested relevant skills are installed and the review UI refinement is
implemented, built and desktop-verified. See `sessions/2026-10-12-taste-redesign.md`.
Use the existing shadcn/Base UI components and saved theme choices for future UI
work. The core Taste skill excludes dense product dashboards: apply the app
redesign/minimalist guidance and component documentation, rather than its
marketing motion/imagery rules. Do not change presets or add another design system.

The idle overview must never replace pending approval, attention or evidence.
Keep the existing review safety frame for those states. Continue real account,
affordability and installer gates below; a visual pass is not live-provider proof.
Preserve the private slice snapshots and mixed upstream/custom tree. The source
launcher stages the interface after packing and opens the interactive window
normally; retain both fixes when preparing a checkpoint.

## Corrected source launch — October 12

The blank-window report is resolved by restoring the built interface and making
the local launcher stage it before opening Electron. Future server builds must
stage the client after packing; the canonical server build already does this.
Judge app launch from the rendered screen, not backend HTTP/window title alone.
See `sessions/2026-10-12-blank-launch-fix.md`. Keep existing user data/profile and
registered worktrees; no clearing or reinstall is required for this failure.

## Daily-use continuation — October 12

The daily-use GUI slice is verified and the source desktop is open. See
`sessions/2026-10-12-daily-use-gui.md` for source scope, recovery evidence and
the local shortcut. Project/account/history retry, saved project names,
keyboard submission and cross-project isolation now have focused tests and
isolated Electron coverage. Preserve the private before/after snapshots and
mixed working tree; the index remains empty.

Next, in order:

1. Supply/authenticate a genuinely separate second Codex and Claude profile.
   The authorized search under madha found only one normal authenticated profile
   for each. Do not treat an old temporary Codex test auth file as a second
   account or copy ambient credentials. With the intended profiles, run real
   switch/restart/native-resume/portable-handoff checks in isolated app homes,
   keeping old chats and running turns intact. The personal Codex service_tier
   setting needs a supported value or an explicit launch override for live use.
2. Run the five-category manual/app comparison with operator-attested manual
   receipts and complete app usage. Record all planning, review and correction
   cost; unknown subagent/cache/quota usage stays inconclusive. GUI fixture
   success and shorter handoffs do not prove spending parity.
3. Resolve the three Cursor SDK redistribution findings, then finish clean-start,
   migration/recovery, secret/export, performance and actual Windows installer
   gates. The database backup/restore probe passed, but did not exercise migration
   or a full application restore. Existing release CI already runs the strict
   license audit; do not add a bypass or duplicate guard.

This is still a local alpha. No learned router, automatic effort optimizer,
arbitrary computer-use runtime or new provider family is enabled by this slice.

## Session notification pill — October 11

The requested pill is implemented; see
`sessions/2026-10-11-notification-pill.md` for verification and launch state.
During the next authorized live-use pilot, run two sessions and observe a new
question/permission and terminal transition while another project is selected.
Check that Open session reaches the right existing session, and that completion
does not imply trusted checks or human acceptance. Keep unresolved requests in
the normal session/Needs you surface after the pill disappears. Native chats
keep their existing background OS notifications; workspace-run pills are an
in-app feature, not a new OS overlay.

Preserve the mixed upstream/custom working tree and the private slice backup.
Do not stage the entire repository when preparing an authorized checkpoint.

The legacy plan-preview history rejection is fixed in the October 12 slice.
The preview stays usable and Retry run history recovers without approval;
asynchronous failure and browser outage checks pass.

## Research-led UI — October 11

The review shell has been rebuilt from the operator's local research while
retaining the working controls. See `sessions/2026-10-11-ui-rebuild.md` for
source scope, focused checks, screenshots and launch state. Start with the
actual desktop's Review Workspace entry, then add/select a real project and
exercise its review workflow. Keep live account tests and token measurements
explicit and isolated as described below; visual checks do not prove them.

Do not turn all 223 reference patterns into a feature backlog. Add only the
next operator-confirmed gap, backed by actual state and trusted evidence. Chat
composition retains the existing upstream components; a wholesale composer
rewrite, runtime migration and installer work were not part of this slice.

The original desktop launch on October 10 used backend port 3774 and the
workspace-local `.t3-review-app` data folder. Its owned process exited before
the October 11 rebuild; the current launch is recorded in the new session.
Live account tests remain pending. Source launch does not establish installer
or release readiness.

## Project folders and account continuity — October 10

The account shortcut and folder default pass focused tests, scoped typechecks,
and production builds. Session:
`sessions/2026-10-10-project-account-continuity.md`.
With explicit live/browser authorization, connect separately authenticated
Codex Carnage/Carnage Two and two Claude instances on temporary paths. Verify
project names and old chat history stay visible across selection/restart; verify
the shortcut selects the next message without replaying a running turn. Test
native Codex resume versus isolated Claude handoff, and record actual usage.
Do not read/copy ambient credential stores or claim token/cache parity from mocks.
Keep saved layout choices; use General → Legacy features → Project folder sidebar
to enable folders for an existing flat-layout preference.

## Latest upstream integration — October 10

Upstream `784b5625f9` is applied with the preserved successor changes; active
builds, native runtime tests, typecheck and source-identity verification pass.
Prepare an explicitly authorized
checkpoint that preserves upstream ancestry and the pre-update custom work;
do not simply commit the full mixed working tree. Recovery and integration
objects are recorded in `sessions/2026-10-10-upstream-completion.md`.

Resolve the three Cursor SDK redistribution findings before publishing any
artifact; do not whitelist them. Run browser, isolated live-provider recovery,
real database migration, and installer gates only with the existing explicit
permissions and temporary paths. The affordability pilot still requires real
operator-attested measurements. Source integration does not prove those gates.

## Reviewer handoff payload — October 3

Reviewer patches are no longer mid-sliced at 12,000 characters. An over-budget
identity-only handoff now fails closed. That is a payload-size change, not a
token saving. Compare additional-review before and after with the same task,
Git start, model, effort, and checks; record the review-handoff header's
included/omitted patch characters plus any provider input tokens. Include the
still-untracked `reviewHandoff` files in the next authorized commit. Direct and
Manual-parity comparisons remain the five-category pilot in
`sessions/2026-10-03-safety-and-pilot.md`. Do not enable session reuse or
per-turn effort until a connected send path exposes them and a receipt shows
whole-task usage fell. Session: `sessions/2026-10-03-review-handoff.md`.

## Repeated task text — October 3

The implementer handoff no longer repeats an approved objective that is already
in the bounded prompt. That is a character-count change, not a token saving.
The five-category pilot is still the measurement. Compare Manual parity before
and after only with provider receipts; record the handoff header's omitted
character count as payload evidence. Do not enable session reuse or per-turn
effort until an adapter exposes them and a receipt shows they reduce whole-task
usage. Session: `sessions/2026-10-03-repeated-task.md`.

## Safety, prefill, and the five-task pilot — October 3

Targeted interruption, consumer release, and run-condition prefill are implemented
locally. The five-category procedure is in
`sessions/2026-10-03-safety-and-pilot.md`. Run it only with operator-attested
manual measurements and real app captures; do not invent savings. Session-scoped
providers are still not atomically targeted. Coordinator and subagent usage stay
unknown where the provider does not report them. Browser validation, the private
Codex 0.153.4 live gate, Claude SDK, OpenCode, and the installer remain open.
The October 3 checkpoint allowlists are stale; refresh them before any commit.
No learned router or template optimizer is authorized.

## Harness implementation — October 3

The operation safety and consumption slice passed its focused checks. Prepare a
reviewed local checkpoint when authorized, preserving the previous backlog.
Then run the five-category manual/app experiment through Consumption, with exact
Git/task/check/provider/model/version/effort conditions and all failed/correction
work included. The measurement feature alone does not establish savings.
Coordinator planning and provider subagent accounting remain incomplete where
usage is not exposed; those captures must stay inconclusive.

Real cancellation/restart/lost-ack proof still needs the live gate. Session-based
native interruption is revalidated but not proven atomic against an asynchronous
provider-turn switch. Completed-run event subscriptions need a later lifecycle
check. Whole-file reactor test lint has two inherited manual-runtime errors;
new production code passes lint and all selected interrupt regressions pass.

The Claude SDK/OpenCode environment, integrated browser validation and installer
prerequisites in the queue below remain open. H3–H6 remain evidence-gated. No new
learned router, optimizer or arbitrary computer-use runtime is enabled.
Session: `sessions/2026-10-03-harness-implementation.md`.

## Harness plan — October 3

Read `HARNESS_PLAN.md` for the requested harness roadmap. H1 live provider and
recovery proof is the immediate harness priority; H2 manual/app consumption parity
determines which context/cache/browser optimization to implement. Design the new
product UI around the same templates, run/recovery, consumption and review state
contracts. Learned routing and harness self-improvement remain later experiments.
This initial planning record is superseded by the implementation entry above;
the remaining launch acceptance gates below still apply.
Session: `sessions/2026-10-03-harness-planning.md`.

## Active continuation — October 3 checkpoint prepared

The first checkpoint is reviewed and has explicit file allowlists in
`sessions/2026-10-03-checkpoint-preparation.md`: core safety/review/usage (49),
GUI (7), Claude/distribution (17). Fresh automated checks passed; local commit
authorization is still pending. Preserve whole-file changes and exclude the four
temporary pointer/proof files. Do not stage the unrelated original-repository
context backlog. No browser or live-provider authorization was inferred.

The October 1 acceptance queue below remains current after checkpoint preparation.

## Remaining acceptance gates

Safety/review/budget corrections are implemented locally in the successor.
Final scoped checks and emitted CLI notice-file verification passed. Checkpoint
the local changes when authorized. Current evidence and exact limits:
`sessions/2026-10-01-review-validation.md`.

1. Checkpoint the verified local safety/review/usage and SDK/distribution changes
   when authorized; no commit/push/PR has been made.
2. Continue integrated authenticated workspace coverage: the authorized
   light/dark/narrow, keyboard, project/provider retry and navigation passes are
   complete. Large 500-file diff, real stale/recovery evidence and measured
   performance still require dedicated validation.
3. Validate user-installed Claude SDK and enabled/authenticated OpenCode; then
   two projects/three backends with isolated writers, review/correction/checks
   and human acceptance. Prove real cancel/restart/lost-ack recovery without
   duplicate writes. Current live proof covers Codex Direct and Manual only.
4. Install the missing Visual Studio C++/Windows SDK/Spectre prerequisites, then
   build and inspect the actual Windows release installer; verify dependency
   notice/source/relink obligations, complete secret/export audit, measure UI
   targets and five-task spending/parity acceptance. A production fixture is
   not a shipped installer or a clean root-lock install.
5. Reconcile owner-facing name/version/channel and historical scope conflicts
   before release. Preserve the user-directed bounded review-workspace scope.

No release is ready. Do not add learned routing, large memory or new provider
families. Preserve registered worktrees, live state, synced sources and local
changes. Historical review queues below describe the audit start and are
superseded by this queue.

## Historical queue — September 30 full review

**BLOCKED: do not release.** Full evidence and acceptance criteria:
`sessions/2026-09-30-full-review.md`. At audit time this was review-only; subsequent local fixes are recorded above.

1. **Execution safety:** exclusive live-dispatch/recovery delivery ownership,
   cancellation fence before provider waits, and successful dependencies on
   every start route. Saved audit reproduces two sends for one command.
2. **Review authority:** step-scoped evidence/findings/reviewed markers/human
   decisions; preserve unresolved findings across re-verify; correction drafts
   do not resolve findings; compare current trusted-check definition hashes.
   Supply reviewers with actual dependency changes and preserve a run baseline
   for committed changes. Add boundary regressions before calling this done.
3. **Budgets and browser evidence:** atomic call reservations and fail-closed
   reads, unique session usage sums, resumable budget pauses, recipe-content
   identity in replay and current Git freshness. Seven additional audit cases
   beyond the original race/dependency findings document these interactions.
4. **Truthful existing product/UI:** pin framework version/policy or reject
   unsupported settings; OS-aware worktree identity; use existing provider
   settings, expose screenshot artifacts and recipe setup. Complete authenticated
   workspace browser/keyboard/900px/500-file verification.
5. **Live gate:** reconcile Node/Codex prerequisites, OpenCode availability and
   provider auth; Direct + Manual parity, real restart/cancel/recovery, then two
   projects/three backends/two isolated writers/reviewer/checks/correction/human
   decision with a non-secret criterion ledger. Current guarded live tests skip.
6. **Distribution/release:** resolve bundled Anthropic SDK finding, wire license
   gate into release CI, fix stale provider-settings test, verify clean install,
   first-run and artifact, secrets and performance. Reconcile conflicting scope,
   version/startup docs and stale historical statuses before publishing.

Defer learned routing, large memory, additional providers and all-223-pattern
implementation; none resolves the current blockers. Preserve all registered
worktrees and existing uncommitted context. No new orchestration scope is
authorized by this review.


## Baseline checkpoint — Task 0 DONE (2026-09-27)

The 62 uncommitted entries in `review-workspace-next` are committed as five
coherent local commits (`a656665f6`, `d80cc6dde`, `4be40867d`, `7fefc49d6`,
`49385c2e7`) on `codex/t3-foundation`. Focused checks pass except one
pre-existing stale web test (`ProviderSettingsForm.test.ts`, fix: update its
expected OpenCode password description) and the license gate, which is red **by
design** on the inherited proprietary Anthropic SDK. See
`sessions/2026-09-27-task0-baseline-checkpoint.md`.

The Drive-and-Verify contract (`LAUNCH_CONTRACT.md`) governs; the review-only
wording in `review-workspace/AGENTS.md` is stale. Keep the product bounded — do
not turn it into a general-purpose orchestrator.

Remaining tasks, in order, each in its own checkout (do not revert another
worker's edits; do not replace the T3 harness):

1. **Task 1 — prove the real harness workflow.** **Diagnosis CONFIRMED**
   (2026-09-27, read-only): the first missing provider event is that a Codex
   `turn/start` JSON-RPC error (the model-entitlement 400) fails the request
   `Deferred` in `packages/effect-codex-app-server/src/protocol.ts:278-296` and
   emits **no** `ProviderRuntimeEvent`; the failure is recorded only as
   orchestration state (`provider.turn.start.failed` activity, session
   `lastError`, `latestTurn.state="error"`), so `streamProviderRuntimeEvents` /
   `RunEventConsumer` never see it and the run stays silent after
   `message-accepted`. **Account blocker:** this ChatGPT Codex account rejects
   `gpt-6-sol` (the registered model), `gpt-5.4`, and `gpt-5.3-codex`; `gpt-5.5`
   works. **Fix landed** (`359678c57`): `streamTurnStartFailures` on the
   harness-t3 seam plus a merge in `T3Harness.streamEvents` turn the swallowed
   failure into a normalized `failed` event the consumer terminalizes, with
   focused tests. **Capstone proven** (`50241e1da`, `27ae8e1b0`): a real Codex
   approved product run on `gpt-5.5` reached Git verification and human
   acceptance. Environment fixes required: **codex-cli ≥ 0.153.4** (installed
   0.125.0 cannot decode the vendored `thread/start` protocol) and
   `T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"`. Remaining:
   restart/cancel/silent-recovery in one real session. Owns
   `packages/harness-t3/**`,
   `apps/server/src/product/t3Runtime.ts`, `packages/product-store/src/ProductRun*`.
   See `sessions/2026-09-27-task1-codex-stall-diagnosis.md`.
2. **Task 2 — finish browser-check evidence. DONE** (`924f7183e`). Bounded
   screenshot artifact persisted under `<stateDir>/browser-artifacts/`, adapter
   fixed for `environment-port` targets and viewport, a guarded real-Edge run
   recorded genuine evidence, and replay opens no new session. Remaining: serve/
   open the artifact path in the UI (workspace-UI worker), and a provider-side
   snapshot size cap. See `sessions/2026-09-27-task2-browser-check-evidence.md`.
3. **Task 3 — three critical GUI states. DONE** (`0fed9f78d`). Silent runs are
   named (investigate-stall + badge + advisory), failed-run error detail is
   visible, completed-unverified asks to verify, and the next-action guard is
   correct. Real-Edge walkthrough at 1280×900 and 900×800 with screenshots.
   Remaining: the integrated `/workspace` pass against a live server once the
   facts adapter is wired. See `sessions/2026-09-27-task3-gui-states.md`.
4. **Task 5 — manual parity and spending controls. DONE (with a defect).**
   Budget reaches command/coordinator plans (`d79b8f993`); Direct/Manual-parity
   call counts pinned; real Direct run accepted (`48e06510d`). **Open defect:**
   the Manual-parity dependent implementer is dispatched twice (one command id,
   two sessions) and fails — a duplicate-execution bug to fix before fan-out is
   safe. Manual-vs-app comparison is `unknown` (no manual records / per-turn
   usage). See `sessions/2026-09-27-task5-parity-and-budget.md`.

5. **Task 6 — integrated beta gate. BLOCKED/FAIL.** Evidence report with every
   criterion pass/fail/blocked: `sessions/2026-09-27-task6-beta-gate.md`. The
   three-backend pivot test is blocked (OpenCode server down, Claude unverified);
   the safety gate fails on the duplicate-dispatch defect; the distribution gate
   fails on the Anthropic SDK. **Do not publish.**

6. **Task 4 — open-source release gate.** **Investigation DONE**
   (2026-09-27): `@anthropic-ai/claude-agent-sdk` is a hard production dependency
   of `apps/server` (used by the Claude adapter) under a proprietary
   "All rights reserved" license; the gate is red on it by design and is
   correctly **not** yet wired into release CI. Recommended option: make the
   Claude provider an optional user-supplied dependency (dynamic import behind an
   availability check), so the open-source artifact bundles no proprietary code;
   alternatives are dropping the provider for beta or seeking Anthropic
   permission. Then wire `pnpm licenses:check` into release CI and verify clean
   install, first-run, secret handling, and the release artifact. Every criterion
   is listed pass/fail/untested in
   `sessions/2026-09-27-task4-anthropic-sdk-distribution.md`.

## Active plan — September 13, T3 successor completion phase

Execute new product work in `C:\Users\madha\projects\review-workspace-next`.
Preserve this repository as the original implementation and context record.

## Launch-pack queue — `review-workspace-next/docs/oss-reuse-launch-pack.md`

## Three-week beta execution plan — revised September 26

Target: a complete open-source local beta in roughly three weeks of focused
work, subject to the live-provider and distribution gates below. This is an
execution target, not a promise that unverified paths already work. Preserve
the substantial uncommitted successor work and checkpoint coherent concerns
before adding another large feature.

### Week 1 — prove the real workflow and sharpen the GUI

1. **Real run, recovery, and browser walkthrough (2–3 days).** Run Codex from
   an isolated home, locate the first missing event in the known dispatch
   stall, and fix the confirmed cause. Complete one approved run through Git
   review. In a real browser at desktop and ~900px, exercise framework setup,
   approval, run, stalled attention, cancel, quarantine, provider-stop recheck,
   Verify, and keyboard navigation. A silent provider must never unlock its
   worktree or trigger a duplicate send.
2. **Adaptive GUI pattern pass (1–2 days).** Treat the 223-pattern archive as
   research data. Map the top candidates to the 16 registered adaptive blocks:
   already present, improve existing, new required block, or reject. Improve
   only the three launch-critical situations: awaiting approval, blocked or
   silent run, and completed work awaiting Git review. The recipe may reorder
   registered blocks from verified facts and saved preferences; it cannot
   author content or hide approval, stop, recovery, or acceptance. Verify the
   three situations in the browser, including empty/error/unknown states.

### Week 2 — affordability and review evidence

3. **Live manual-parity and budget proof (2–3 days).** The two-call prompter
   handoff, Direct one-call preset, and durable output hash already have focused
   tests. **Non-writer prompter session path DONE** (2026-09-26): the prompter
   runs in the project root under a reader lease with no worktree. **Per-run
   usage DONE** (2026-09-27): provider `tokenUsage`/`totalCostUsd` cross the
   harness boundary (`NormalizedUsage`, `summarizeRunUsage`), persist in run
   events, show in the Run panel, and feed the route ledger's token cost. Unknown
   stays unknown and a partial sum is labelled. **Budget ceiling DONE**
   (2026-09-27): an optional per-plan `ExecutionBudget` is enforced at both
   dispatch paths before any send, with a durable operator override to exceed;
   `sessions/2026-09-27-execution-budget.md`. Remaining: run both modes live,
   prove restart does not repeat a delivered call, and put a budget on the
   command/coordinator plan path. Compare five
   real manual tasks with app runs; report outcome, turns, latency, tokens,
   subscription use, and cache behavior without claiming unmeasured savings. See
   `sessions/2026-09-27-run-usage-capture.md`.
4. **Browser-check runner.** Core DONE (2026-09-27): `runBrowserCheck` over a
   `BrowserCheckSession` port, migration 12 durable recipes/evidence, POST
   save/run endpoints, replay on unchanged code, and a Verify "Browser checks"
   section. A browser result is advisory only. Remaining: browser-verify the
   `PreviewAutomationBroker` adapter against a real desktop preview, persist a
   bounded screenshot artifact (currently null), and decide whether a recipe
   authoring control is needed. See
   `sessions/2026-09-27-browser-check-runner.md` and
   `sessions/2026-09-26-browser-check-core.md`.

### Week 3 — complete product and release gates

5. **Integrated GUI and reliability pass (2–3 days).** Exercise two projects
   and three available backends through framework creation, approval, two
   isolated writers, reviewer/checks, restart recovery, correction, and human
   acceptance. Fix observed navigation, accessibility, performance, and
   blocked-state defects. Record a pass/fail artifact for every launch-contract
   criterion; agent text alone never marks work ready.
6. **Open-source distribution (2–3 days).** Resolve the inherited proprietary
   Anthropic SDK distribution question early, then make the license gate,
   source notices, clean install, onboarding, installer, secret redaction, and
   release CI pass. Cut the public beta only when the integrated gate is green,
   with remaining limits stated in the release notes.

The deterministic route suggestion/ledger may stay simple for beta. The
223-pattern archive is a design backlog; implementing all 223 is outside this
launch. Learned routing, large project memory, and optional provider imports
follow beta unless a live launch test proves one is necessary.

The launch-pack status below is historical where superseded by this section.

Run the pack's prompts in order, one coherent slice at a time. Status:

1. **License and source provenance — DONE, uncommitted** (2026-09-25). Mixed
   MIT/Apache-2.0 licensing is explicit; `THIRD_PARTY_NOTICES.md`,
   `LICENSE-APACHE`, `NOTICE`, `docs/internals/licensing.md`, and
   `scripts/check-licenses.mjs` (`pnpm licenses:check`) exist. The gate is red on
   one item: `@anthropic-ai/claude-agent-sdk` is a proprietary production
   dependency of `apps/server` inherited from upstream T3. **Next action: owner
   decision on that dependency, then wire `licenses:check` into `release.yml`
   `quality` (and optionally `ci.yml` `release_smoke`).** See
   `sessions/2026-09-25-licensing-provenance.md`.
2. **Fix the real run and finish the GUI spine** — **safe quarantine DONE,
   uncommitted** (2026-09-26). A silent run can be force-terminated from the GUI
   with an explicit reason and acknowledgement; the writer lease stays held and
   nothing is resent. Endpoint
   `POST /api/product/runs/:planId/:stepId/force-terminate`. Remaining:
   (a) reproduce the Codex dispatch stall with an isolated `--home-dir` and the
   `T3CODE_CODEX_LAUNCH_ARGS` override, recording the first missing event after
   `message-accepted`; **(b) stalled attention deep link DONE** (2026-09-26) —
   `ProjectsPanel` labels `stalled` and offers **Open run**, switching to the Run
   tab; (c) finish `/workspace` provider/model settings. See
   `sessions/2026-09-25-lease-recovery.md` and
   `sessions/2026-09-26-stalled-link-and-preset-rename.md`.
3. **Make templates affordable for subscription users** — **backend and GUI
   DONE, uncommitted** (2026-09-25). Presets
   (`manualParityPreset` 1 dispatched call/no reviewer/no retries,
   `balancedPreset` 2, `fullReviewPreset` 3), `expectedFrameworkCalls`, server
   `POST /api/product/frameworks/presets`, and the `/workspace` **Frameworks**
   tab (tier + per-role models + expected-call preview + save + build for
   approval). `PlanPreview` states the agent-step count. **Per-role reasoning
   effort is DONE** (2026-09-25): `FrameworkRole.effort` → plan
   `ResolvedExecutionTarget.reasoning` → `ModelSelection.reasoning` →
   `T3Harness.createSession` provider option, with a per-role effort select in
   the builder (see `sessions/2026-09-25-reasoning-effort.md`). **Per-run
   usage/tokens DONE** (2026-09-27): provider usage crosses the harness boundary,
   persists in run events, shows in the Run panel, and feeds the route ledger;
   `sessions/2026-09-27-run-usage-capture.md`. **Spend ceiling DONE**
   (2026-09-27): per-plan `ExecutionBudget` enforced at dispatch with an operator
   override; `sessions/2026-09-27-execution-budget.md`. Remaining: real-browser
   verification, session-reuse/max-turn fields, a budget on the command path,
   **per-provider effort/cache measurement** (effort behaviour is unmeasured and
   no savings are claimed), and broader provider/model settings. See
   `sessions/2026-09-25-affordable-presets.md`,
   `sessions/2026-09-25-framework-builder-gui.md`, and
   `sessions/2026-09-25-reasoning-effort.md`.
4. **Turn browser use into cheap, replayable evidence** — **core DONE,
   uncommitted** (2026-09-27). Pure recipe/evidence model (2026-09-26), then the
   runner: `runBrowserCheck` over a `BrowserCheckSession` port, migration 12
   durable recipes/evidence, `POST .../browser-checks` save and
   `.../:recipeId/run`, replay on unchanged code with no model call, and a
   Verify "Browser checks" section. Advisory only; never replaces Git or trusted
   checks. Remaining: browser-verify the preview-broker adapter, persist a
   screenshot artifact, and (if needed) a recipe-authoring control. See
   `sessions/2026-09-27-browser-check-runner.md`.
5. **Test a decision router and compact project memory** — **deterministic
   baseline DONE, uncommitted** (2026-09-25). `routeTask` in
   `packages/product-domain/src/routing.ts` picks a framework from task type,
   operator preference, the registered set, and a `maxAgentCalls` budget; explicit
   choice always wins; a named-but-missing framework is a refusal. `routeRecord`
   is the secret-free ledger entry. **Reachable** (2026-09-26):
   `POST /api/product/routing/suggest` and a **Suggest a route** control in the
   Frameworks tab; `FrameworkDefinition.presetId` lets routing prefer a tier per
   task type. **Durable ledger DONE** (2026-09-26): migration 11
   `review_route_records`, `appendRouteRecord`/`listRouteRecords`/
    `recordRouteOutcome`, and `GET /api/product/routing/records`; the suggestion
    endpoint persists its proposal and returns a recordId. **Outcome link DONE**
    (2026-09-27): a built plan carries `routeRecordId` (outside the fingerprint),
    the build request passes it through, and acceptance/rejection writes the real
    outcome plus dispatched-call count and latency back to the ledger
    (best-effort). The Frameworks tab can build directly from a suggestion.
    **Terminal outcomes DONE** (2026-09-27): `recordRouteOutcomeIfUnset` lets a
    failed/cancelled linked run write a provisional outcome that a later
    acceptance/rejection always overrides. Remaining: the per-project memory
    index and the opt-in Laya learned router (needs labelled real runs). See
    `sessions/2026-09-25-routing-baseline.md`,
    `sessions/2026-09-26-routing-suggest-surface.md`,
    `sessions/2026-09-26-route-ledger.md`,
    `sessions/2026-09-27-route-outcome-link.md`, and
    `sessions/2026-09-27-route-terminal-outcomes.md`.
6. **Optional provider imports, then release gate** — not started.

The Phase 2–6 list below is the historical execution queue that the launch pack
subsumes; keep it as reference.

**Adaptive workspace integration (Slice 1) is COMPLETE** (commit `322cfe758`):
the adaptive-workspace-v2 module is cherry-picked onto `codex/t3-foundation`
(preserving the isolated adaptive worktree), the real product facts adapter is
wired, and `AdaptiveWorkspaceSurface` is the principal `/workspace` surface with
adaptive/standard modes, resettable overrides, fixed safety frame, and
submission-guarded approval/cancel/recovery/verify/acceptance. Approval uses a
server-computed plan fingerprint exposed on awaiting-approval attention items.
Baseline adaptive tests 60/60; workspace suite 11/11.

**Review-detail backend is COMPLETE** (commit `deee883af`): per-file diff
endpoint (traversal-proof), hash-bound reviewed markers (migration 10) that
reset on patch change, and a merge-readiness verdict over the review endpoint.
Corrected `d1487d849`: that verdict was weaker than the acceptance gate and is
now one shared computation, plus the step's `requiredCheckIds` and per-file
working-tree status.

**Review-detail UI is COMPLETE and mounted** (`b9086dbb8`, `ed9a4401e`,
`78f53c86e`, `d1487d849`). Earlier notes calling this future work were stale:
the panel had landed but was never mounted and was shadowed by an older
same-named panel. It is now the single review surface in the Verify tab.
Remaining gap: it has **not** been browser-verified.

**The workspace is browser-verified** (`a3d24a76d`, `504776221`). It had never
been loaded in a real browser before 2026-09-17, and four defects were hiding
there: the route did not render at all, the workspace polled a hardcoded
`project-1`, the identity frame named a different run than its evidence, and
every void-returning endpoint threw after succeeding. All fixed and tested.

**Codex reports `ready` with 5 models** when the server is started with
`T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"` — no edit to the
operator's config file needed. Claude reports `ready` but is quota-limited for
~13 days; OpenCode's `t3-oc-server` task is not running.

**A stuck run blocks its worktree permanently, and that is the top defect.**
Cancellation asks the provider to interrupt and waits for an acknowledgement
that never comes when the provider is silent; the run stays `running` and its
write lease is never released, so every later run on that worktree is refused
`lease-held`. The operator is now told this clearly (`6332ad3cc`, `b978e3f80`),
but **the lease is still not releasable without a restart**. Deciding how an
operator breaks a held lease — forced terminal transition, recovery-decision
handoff, or an acknowledged steal — is the next design decision and was
deliberately not taken.

**Phase 4 is still blocked, but for a different and narrower reason.** A
dispatched Codex run reaches `message-accepted` / `session-created` and then
never opens a provider thread and never reports again. The product now surfaces
that as a `stalled` attention item (`6332ad3cc`) instead of leaving it
invisible, but the underlying Codex non-start is undiagnosed. The `CodexAdapter` launch-args lead was real and is fixed
(the session path resolved the override from a curated environment while the
probe falls back to `process.env`), but whether it caused the stall is **not**
established. The other "lead" recorded earlier — a spawned app-server without
the override — was measuring the operator's Codex desktop app and is withdrawn.

**The documented local-beta path is proven**: `serve`, `pair`, token exchange,
`project add`, authenticated product API, loopback-only binding, and state
surviving a restart onto a different port with the same `--base-dir`.

**Codex is NOT blocked by a protocol mismatch** (`9d2095a1a`). The recorded
"T3↔codex `thread/start` schema mismatch" does not exist — the installed
codex 0.125.0 accepts the product's exact params. The blocker is the host's own
`~/.codex/config.toml:8` (`service_tier = "default"`, invalid for 0.125.0),
which makes the app-server refuse every thread operation. Correcting that one
line in the operator's environment should unblock real Codex turns; the product
now explains the failure instead of surfacing an opaque RPC error.

**Performance budgets are met and benchmarked** (`bbfe184af`): the overview over
21 worktrees and 20 work units runs in 2859 ms (budget 5000 ms), and a 500-file
change set verifies in ~1 s where it previously took ~23 s.

**Trusted-check gating works now** (`2a79b0343`, `95c271e4a`): a plan saved
through the API used to lose its `requiredChecks` entirely, so acceptance gated
on nothing; advisory checks were never executed at all. Both fixed, with a wire
round-trip guard to stop the same class of silent field drop recurring.

**Schema and security gates landed** (`2d35bfed7`, `f1c66d925`): a newer unknown
product schema is refused, a non-loopback bind of the product surface is
refused, and auth coverage across all 46 endpoints is asserted by test.

Checkpoint 0 (independent audit) is **complete**: claims verified, three store
defects fixed (evidence ordering, lease race typing, approved-plan immutability
at rest) with regression tests, focused suites re-run. See
`sessions/2026-09-12-independent-audit.md` and commit `79a76df55`.

Checkpoint 1 (real-provider vertical slice) is **COMPLETE via OpenCode**:
Codex turns failed at the time (later diagnosed in `9d2095a1a` as the host's own
codex config, **not** a schema mismatch) and Claude was session-limited, so
OpenCode became the primary provider path.
OpenCode is enabled in T3 against a persistent external server (`serverUrl`
http://127.0.0.1:41902; schtasks task `t3-oc-server`; the server password is
loaded from the `OPENCODE_SERVER_PASSWORD` environment variable, never from
settings.json or the repo). The implementer stall was diagnosed and fixed in
commit `27ac8f894` (coordinator-proposed step targets now carry the
conversation's `projectId`). A full real slice completed (coordinator proposal
→ approval → dispatch → permissions → git change → verify → acceptance). See
`sessions/2026-09-12-opencode-slice.md`.

**Phase 1 (recovery + credentials) is complete** (commit `b0f071c80`): no run
is ever stranded in `dispatching` — pre-delivery failures become durable
terminal failures that release the lease; ambiguous delivery enters an explicit
recovery-decision state resolved via `POST /runs/:planId/:stepId/recovery`;
opencode credentials moved to the environment and rotated; diagnostics redact
secrets. No manual database editing is required for normal recovery anymore.
Tests: 154 passed / 1 skipped (the single skip and the unrelated
`orchestrationEngine` checkpoint-revert timeout are pre-existing). See
`sessions/2026-09-13-phase1-recovery-credentials.md`.

Checkpoint 2 (automatic approved pipeline execution) is **complete**
(commit `14f08f447`): durable scheduler + daemon, one-approval fan-out,
dependency ordering, restart safety, cancellation, no auto-acceptance.

Checkpoint 3 (versioned frameworks and role routing) is **complete**
(commit `5c367f7ee`): durable versioned definitions (migration 6), role
selectors (exact/capability), plan building against the live catalogue,
missing-model stops at preview, no silent substitution.

Checkpoint 4 (questions, permissions, correction loop) is **complete at the
backend** (commit `c6497daaf`): multi-question preservation + per-question
answers, linked correction runs on the same worktree, finding unblocking,
evidence staleness after correction.

Checkpoint 8 (packaging) is **documented** (commit `e99e8f0d8`):
`docs/internals/review-workspace-local-beta.md` plus live loopback/401/timing
checks.

Remaining phases, in order:

1. **Phase 2 — review functionality UI (Slice 2).** The backend is done
   (commit `deee883af`). Build the UI over the review-detail API for the
   selected project/worktree/run: summary, files, one-file-at-a-time diff with
   an explicit secondary full unified diff, required and advisory checks,
   activity, review findings, acceptance and correction history, and concrete
   conflict/merge-readiness explanations. Per-file reviewed state binds to the
   current patch hash and resets on change; paginate or virtualize large file
   sets; a 500-file change must not create hundreds of rows; selecting and
   reviewing a file must be keyboard accessible. Commit backend and interface
   work separately.
2. **Phase 3 — launch-quality interface and state coverage.** All surfaces
   (command/coordinator, plan preview and revision, framework builder, projects
   and worktrees, live pipeline, questions and permissions, delivery recovery,
   verify and diff review, provider/model settings, aliases and default role
   preferences, run history, attention and pending decisions, correction,
   human acceptance). Every nonterminal state has one clear next action. Empty/
   loading/offline/reconnecting/awaiting-approval/running/blocked/failed/
   ambiguous/needs-recovery/cancelled/unverified/failed-check/stale/conflicted/
   verified/accepted/rejected. Professional desktop density, ~900px usable,
   keyboard + a11y, **browser-verified with screenshots** (not jsdom).
3. **Phase 4 — Real approved multi-agent pipeline (BLOCKED on a provider).** One approval
   launches coordinator + two independent implementers (separate worktrees) + a
   dependent reviewer + trusted checks + final human acceptance; real restart
   proof; non-secret ledger.
4. **Phase 5 — Provider-neutral beta scenarios.** Codex is diagnosed and
   regression-tested (`9d2095a1a`); what remains is one real Codex turn, which
   needs `~/.codex/config.toml:8` corrected in the operator's environment first
   (`service_tier` must be `fast` or `flex`). Then one Claude diagnostic (no
   retry on quota) and the scenario gate where providers are available.
5. **Phase 6 — Security, performance, release gate.** Loopback-only and auth on
   every endpoint are **done and gated by test** (`f1c66d925`); migrations in
   order, restart preservation, and newer-schema refusal are **done**
   (`2d35bfed7`). Still open: no credential in persistence/exports/logs
   re-verified, bounded diff rendering measured, plan preview performs no
   provider call, shell < 2 s, warm ~20 worktrees useful < 5 s, restart
   survival, local-beta startup from clean docs, T3 attribution preserved;
   execute the release checklist.
6. **Final report + classification** (`LAUNCH-READY BETA` / `PARTIAL` /
   `BLOCKED`).

## Historical pre-T3 roadmap

The following stages describe the original implementation; they are reference
material rather than the current execution queue.

## Stage 1 — mechanism, with a fake adapter

`packages/conductor-schema` (0.1.0) and `packages/conductor-core` (0.1.0) exist.
Built and proven against deterministic tests, 54 in the core package:

- `AgentAdapter` contract and a scripted `FakeAdapter`.
- `ConductorStore`: agent registry and framework versions as store-allocated
  ordinals, allocated inside one transaction so two processes cannot collide.
- `policy.ts` — the only component permitted to authorise execution. Structural
  rejections no approval can override (unknown agent, dependency cycle, two
  steps writing one worktree); standing pre-approval that a denial always beats;
  fan-out derived from the plan's shape rather than trusted from the compiler;
  `final-acceptance` never pre-approvable, in the type and at runtime.
- `leases.ts` — one writer per worktree, keyed on the canonical path so two
  spellings cannot both hold one. A lease breaks only when its heartbeat lapsed
  *and* its process is gone, so a slow live holder keeps it and a dead one does
  not block forever.
- `pipeline.ts` — the run state machine with illegal transitions throwing,
  dependency ordering that does not release a dependent whose dependency failed,
  and restart recovery that refuses to resend a dispatched step with no recorded
  outcome.

Also built and proven, 83 tests in the core package:

- `run-store.ts` — durable runs, steps, and events (migration 3). `recordDispatch`
  is deliberately separate and synchronous so a caller cannot batch it behind the
  send it must precede.
- `compiler.ts` — a saved framework plus a command becomes a `TypedActionPlan`,
  pinning the version it read. Stages run in order, executors within a stage in
  parallel, each with its own worktree. An unmatched or ambiguous selector stops
  compilation rather than substituting an agent.
- `questions.ts` — implementer questions go to the framework's reviewer, then its
  prompter; scope changes, escalations, and questions from the planner or
  reviewer reach the operator. Only an operator question blocks a run.
- `executor.ts` — drives adapters through the state machine, re-checking
  authorisation, taking a lease before touching a worktree, recording the
  dispatch before sending, and releasing the lease in a `finally`.

The host API is built, behind `--conductor` and off by default. `ConductorService`
is composed beside `WorkspaceService`, sharing only a data directory, and the
routes live in their own module returning `false` for anything they do not own,
so review is untouched and a host without the flag carries none of the code.
Routes cover agents, diagnostics, frameworks, preview, runs, cancel, recovery,
and an SSE stream. Nine end-to-end tests, including that posting a plan is not
approving it and that review still serves with no conductor composed.

Answering a blocked run is implemented. `Executor.answer` sends the operator's
answer into the session the step already holds, so the agent keeps its context
and nothing is dispatched twice; a second question re-blocks rather than looping.
Exposed as `POST /api/v1/conductor/runs/:id/answer`.

The command center in `apps/web` is implemented and wired into the topbar
beside the review layout: a command timeline, immediate plan preview and
approval with exactly the outstanding approvals, live run cards updated from
the conductor event stream, routed operator questions with answer, cancellation,
restart-recovery surfacing, and conductor-availability detection that handles
both the 404 and the SPA-shell response a built host returns without
`--conductor`. The web consumes the conductor packages by type only, so no
`node:sqlite` reaches the browser bundle.

Stage 1 remaining:

- Deciding what a restart does with an ambiguous step beyond surfacing it. The
  options are to ask the agent's own session what it saw, or to ask the
  operator; this is a product decision, not an engineering one. The command
  center surfaces `needsDecision` runs with their ambiguous steps and never
  offers to resend. Note the blocked case is now distinct and needs no such
  decision: a blocked step's outcome is known, so it resumes without asking.

## Stage 2 — Codex and Cursor vertical slices

Interpret a natural-language command, address either a named agent such as
GPT-5.6 Sol or a controller-selected one, relay the exact reply, send follow-ups,
stream activity, and resume after a host restart.

The **Codex vertical slice is implemented**: `@review-workspace/codex-adapter`
(0.1.0) drives the official `codex app-server` over JSON-RPC with generated
protocol bindings, discovers models dynamically, starts sessions with the exact
verified model and reasoning effort, streams lifecycle events, surfaces
permission and user-input requests through the blocked-run answer flow,
cancels, and reconciles after restart without ever resending an unproven
dispatch. The same lifecycle suite runs against the scripted `FakeAdapter` and
against the Codex adapter speaking to an in-process protocol test server, and a
real authenticated run completed a harmless read-only prompt with restart
reconciliation recorded.

The **operator cockpit slice is implemented**: request → validated plan →
approval → dispatch → monitor → Verify → human acceptance, with run phase
timelines, providers and models, Drive-to-Verify linkage, correction runs, and
a 900px minimum viewport. The host wires the real Codex provider behind
`--codex`.

Next in Stage 2:

- **Cursor**. Verify `@cursor/sdk` before building against it. The earlier claim
  that Cursor could not be driven came from the editor launcher's `--help` and
  could not have shown an SDK either way. It is unproven in both directions.
- **Controller**: the cockpit composer is a deterministic structured
  interpreter. A model-based controller, when one is wired, must produce the
  same typed plan and is validated identically — the acceptance guarantee is
  the policy engine, not the interpreter. Per-agent reasoning settings and
  aliases could surface in the providers panel.

## Stage 3 — approved fan-out

Fan out to two isolated implementer worktrees from one approval. When runs
finish, trigger Git inspection and trusted checks rather than trusting completion
text.

Implemented: the controller fans out N writers to N isolated worktrees in one
plan; the host registers every assigned worktree with Verify at dispatch; the
manual acceptance scenario dispatches two dependent steps and Verify observes
the real change. Remaining: automatic check execution on run completion
(checks currently run when the operator presses Run, the honest default).

## Stage 4 — framework builder and review loop

Route Git, diff, and check evidence to the framework's reviewer. Its advice is
advisory; the operator accepts or requests rework.

Partially implemented: review findings surface on the run timeline, and
**Request correction** creates an explicit correction run on the same worktree
linked by `parentRunId`. Remaining: a framework builder surface, and routing
the reviewer's advice into the run's review phase before acceptance.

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

- The root `pnpm build` script now chains `@review-workspace/conductor-schema`
  and `@review-workspace/conductor-core`, and `pretest` builds `conductor-core`
  so host tests resolve its runtime entry on a fresh clone.
- Unknown GET routes fall through to the SPA shell by design. This now matters
  for the command center: a host without `--conductor` answers
  `/api/v1/conductor/*` with the shell (200 + HTML), and the web treats a
  non-JSON body exactly like a 404. If a router is added, make the `/api/*`
  prefix explicit first so it never serves the shell.
- A framework builder is still absent; the command center's composer lists
  whatever frameworks the store has, and there is no surface to create one
  yet. That belongs to Stage 4's framework builder.
- Cursor has no readable transcript. Its VS Code SQLite store is undocumented and
  version-fragile; treat reading it as a separate spike from driving it.
- Bulk unarchive is not exposed; the host has single-unit unarchive only.
- Advisory checks render and run, but merge readiness reflects only required
  ones. Decide from usage whether advisory failures belong in the attention panel.
- New UI modules own a directory under `apps/web/src/features/` and register in
  `App.tsx`, extending `src/fixtures/workspaces.ts` when a new contract state
  needs a development surface.
- The release-gate test flake is fixed and the dogfood records are reconciled:
  the run-timeline `RunList` is hoisted out of `CommandCenter`'s render body
  (it remounted on every settle and detached the empty-state node mid-assert),
  the command-center lifecycle suite pins the corrected behavior, and
  `docs/DOGFOOD_LEDGER.md` is the canonical run record that `BETA_GATE.md` and
  the provider-neutrality handoff both derive from (7 real Codex runs = 5
  completed, 1 unavailable, 1 unverified — the cancellation cell is unverified
  because the two records disagreed and no raw output was retained).
- Session identity is durable and capabilities are truthful (see
  `context/sessions/2026-09-06-session-durability.md`): OpenCode and Claude
  persist a `SessionIdentity` per session and resume the same provider session
  from a fresh process, while declaring `session-resume-inspection` and
  `restart-reconciliation` unsupported (1.15.3 regression / absent CLI). The
  policy engine rejects plan steps that require `restartSafe` or
  `operatorQuestions` against agents that cannot prove them. Real-provider
  proof for OpenCode/Claude resume remains blocked and must be recorded in the
  ledger when it clears.
- Provider diversity (see `context/sessions/2026-09-06-provider-diversity.md`):
  with the operator's authorization, opencode was upgraded to 1.18.29 (the
  `run` regression cleared), Claude Code 2.1.263 was installed and
  authenticated, and 30 real provider runs across three providers were recorded
  in `docs/dogfood-ledger.json`. Remaining: the conductor-host scenarios that
  need the live Codex adapter (ambiguous operator-decision recovery, correction
  loop, human rejection/acceptance, live-session restart-before-dispatch) were
  not re-run because Codex hit a subscription usage limit; re-run them after
  the usage window resets, and update the OpenCode/Claude adapters for the
  1.18.29 event shape and the 2.1.263 CLI flags.
