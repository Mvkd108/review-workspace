# Current state

Last updated: 2026-12-06

## December 6 — shared memory and handoff hardening

Hardened the shared context and handoff layer in `review-workspace-next` while keeping all ADR 0001 invariants intact:
- **Project-scoped Coordinator memory:** `ProductStore.listPlanSummaries(projectId)` and `listRunSummaries(projectId)` now filter by `projectId` (`review_runs.project_id` and `json_each(review_plans.plan_json, '$.steps')`) instead of leaking the last 20 plans/runs across unrelated projects. Fixed `coordinatorContext.ts` setting `now` via `Effect.DateTime.now` instead of `input.objective`.
- **Outcome-aware Coordinator memory:** Added `listProjectFeedbackSummaries(projectId)` returning recent project-scoped human rejection notes (`review_acceptances`) and unresolved blocking review findings (`review_evidence.reviewFindings`), rendered inside `UNTRUSTED PROJECT CONTEXT` in `coordinatorPrompt.ts`.
- **Bounded per-project brief:** Added migration `19_CreateReviewProjectBriefs` (`review_project_briefs`, 2,000-char cap), `loadProjectBrief`/`saveProjectBrief` in `ProductStore`, and authenticated endpoints `GET/PUT /api/product/projects/:projectId/brief`, injected inside `UNTRUSTED PROJECT CONTEXT`.
- **Prompter & reviewer handoffs:** `ProductRunLive.ts` now cuts truncated prompter handoffs on a clean line boundary with an explicit `[TRUNCATED: N chars omitted]` marker and only reports truncation when `output.length > 12_000`. `reviewHandoff.ts` now includes compact per-file `(+N/-M)` diff stats when an oversized dependency patch is omitted.

Verified: 100 focused tests pass (`reviewHandoff.test.ts` 6, `sharedMemory.test.ts` 2, `migrations.test.ts` 4, `Coordinator.test.ts` 13, `ProductRun.test.ts` 48, `httpAuth.test.ts` 4, `reviewSafety.test.ts` 22, `sessionActivity.test.ts` 1); `product-domain` typecheck exits 0 and `apps/server` typecheck reports 0 errors on all changed files. Changes in `review-workspace-next` are local and uncommitted; consolidation (`consolidate-review-workspace.ps1`) still awaits closing processes locked inside `review-workspace`. See `sessions/2026-12-06-shared-memory-hardening.md`.

## December 6 — committed, lint-clean, one folder

The successor is on upstream T3 Code v0.1.10 (applied Nov 18, recorded now).
Its custom layer passes upstream's lint rules; decisions from removed comments
are in `docs/adr/0001-review-workspace-invariants.md`. The T3 fork is the
product; GitHub `main` of this repo holds a separate v0.10.0 line built Dec 1-5.
See `sessions/2026-12-06-commit-and-consolidation.md`.

## October 30 — UI polish round

Title fits on one line, identity shown as one quiet line, duplicate next-action hidden,
plain-word enums, auto-fit grids, no empty claims box. Inner tabs (Templates, Worktrees, Usage) recomposed as quiet row lists on one surface style. Built and staged; 164 tests pass.
See `sessions/2026-10-30-ui-polish-and-harness-research.md`.

## October 14 — "Chain of custody" review UI redesign

The review UI was reworked around the product rule that agent claims never
advance work. A five-link custody spine (Plan, Run, Changes, Checks, Acceptance)
now runs across every screen: solid links are proven by Git or the operator,
hollow links are only claimed, amber waits, red failed, accent sweep is live.
The links double as navigation. `custodyChain(facts)` replaces `evidenceLedger`
with the same invariants (agent completion is never proof; stale evidence
demotes; missing checks never prove).

The overview headline answers "what needs me?" at display size; the idle state
is a two-lane desk plus repository state (uncommitted, ahead/behind, head). New
task leads with the composer. The adaptive surface keeps its behavior and gains
only styling hooks; verified evidence renders solid, agent claims hollow. Saved
palettes still apply through `--app-theme-*`.

150 tests across workspace and adaptive surface pass; web typecheck passes;
lint shows only inherited warnings. Verified visually in a sandboxed dev server
(light/dark, 1440/1024/420, five fixture states, zero page errors). Not yet
rebuilt or staged into the desktop app. Details:
`sessions/2026-10-14-custody-redesign.md`.

## October 15 — AI-suggested layouts

AI layout suggestions are implemented, off by default. In "log only" mode a chosen
model proposes a layout for each new review state; the proposal is validated
and logged next to the rule layout. In "use when safe" mode a valid proposal
renders, marked as AI-suggested; an invalid or stale one falls back. A live Claude
Haiku call returned a valid layout in 7 s (83% agreement, same lead). 164 web
tests pass; rebuilt and staged. See `sessions/2026-10-15-ai-layout-suggestions.md`.

## October 14 — UI polish (same day)

The next action is stated once (headline plus its button). The project card is
one line, so the diff sits higher. "Needs you" is a quiet line when empty. The
sidebar collapses to an icon rail, and the choice persists. 159 web tests pass;
rebuilt and staged.

## October 14 — adaptive engine revamp (same day)

The adaptive surface now uses what the engine already computed. The custody link
the layout is about gets a thicker bar; one sentence from the decision trace says
why the screen is arranged that way; the lead block gets an accent edge and
larger title, and compact blocks fold to one line. Operators can pin a block near
the top or move it to reference, and unpin it. Pins and Adaptive/Standard mode
persist per project in local storage. Layout events go to a capped local log
(2000 entries) that the Layout toolbar exports as JSON. The deterministic safety
frame is unchanged: critical or safety-held blocks get no move controls, and the
model path stays off. P150 now flags any finished run without current evidence,
not only one with captured evidence (generator version 2). Web tests: 158 pass.
Rebuilt and staged into `apps/server/dist/client`.

## October 12 — Taste and shadcn review UI refinement

The operator requested a redesign using UI skills and installation of missing
Taste/shadcn guidance. Installed `design-taste-frontend`, `redesign-skill`,
`minimalist-skill` and official `shadcn` into their personal Codex skills folder.
The app already uses Vite, Tailwind 4, Base UI and local shadcn components; no
project dependency, lockfile, preset or runtime replacement was added.

The review shell has stronger typography, larger navigation targets, clearer
selected projects, fewer boxed notices and less repeated copy. Existing palette
selection is retained. Project search uses InputGroup; arrangement and run
selection use ToggleGroup/Select. Idle projects show a useful task/template entry
instead of repeated empty safety panels. Pending approval, attention, evidence,
errors or a selected plan retain the full adaptive surface. Loading uses Skeleton.
Task setup appears only on New task/Plan; its picker shows account/model names and
has an associated accessible label. The promotional serif footer is removed.

Final checks: 33 tests across three files, web typecheck, scoped lint (existing
warnings), formatting/diff checks and the final web build pass. Thirteen isolated
Electron journeys pass, including keyboard layout selection, idle template
navigation, account/history/project retry, palette selection, light/dark/compact/
narrow layouts and Chats/settings round-trips. Zero page errors/product POSTs.
No provider turn or real account-switching test was sent.

Final assets were staged after building. The normal source app was opened with
the saved `.t3-review-app` home; actual Windows accessibility inspection confirms
the redesigned Review overview, existing project and registered worktrees.
Captured app PID 10608 stays open. The private launcher now uses Normal window
style for the interactive app; a separate private startup probe rendered its
welcome window on first launch and was closed normally. It retains asset staging.
Chats, provider settings and upstream onboarding retain their existing controls;
this is a review UI refinement, not a rewrite of every upstream screen or installer.

Four source files have private before/after snapshots and SHA-256 identities.
The mixed tree, empty index and existing HEAD are preserved. Session and screenshots:
`sessions/2026-10-12-taste-redesign.md`. Real account continuity, spending parity
and redistribution/installer gates remain open.

## October 12 — blank desktop launch corrected

The operator's screenshot disproved the prior launch claim: the native window
and backend were alive, but the renderer was blank. The final direct server pack
had cleaned `apps/server/dist/client` after GUI testing and web asset staging.
HTTP 200/window title did not establish renderer readiness.

Built web assets are restored. The private local launcher now checks for the web
entry, copies the existing web build into desktop's client directory before each
launch, stops on copy failure with a visible message, and clears an ambient Vite
development URL. The source already has a canonical server build command that
packs then stages the client; future builds should use that order rather than
calling pack after staging. No implementation source or dependency changed.

The existing app (PID 44184) was reloaded and its actual Windows screen inspected:
Chats renders, then the rebuilt Review Workspace overview shows the existing
project and registered worktrees, Needs you and evidence trail. The app is left
on Review Workspace. A separate cold-start Electron check with unmodified product
reads also passes, with zero page errors and zero product POSTs. This corrects
the earlier title/HTTP-only verification.
Continuation and clean-start evidence: `sessions/2026-10-12-blank-launch-fix.md`.

## October 12 — daily-use GUI and recovery check

The active successor now exposes Add project, Settings & accounts and a clear
first-run path. Saved native project titles reach the review rail, breadcrumb,
heading and search with folder-name fallback. Review chrome follows the selected
app palette. Existing Chats/composer/settings components remain in use.

Failed project/account reads have explicit retry controls. Failed plan-run history
keeps the plan preview visible and offers Retry run history without approving or
dispatching. Project switches clear old conversation/plan/run state; late reads
and coordinator responses cannot repaint another project. Legacy run reconciliation
is scoped to the selected project. Repeated keyboard submission cannot send twice,
and namespaced open-model IDs retain their full slug.

Final focused checks: 130 tests across 16 files passed, plus web, harness-T3 and
server typechecks, scoped lint/diff checks and web/server production builds.
The server typecheck required an 8 GB heap and four small fixes to upstream
fixture inference and void-effect branches. Existing lint warnings remain.
Isolated Electron daily-use and notification journeys pass in light/dark/narrow
views, with zero page errors and zero product POSTs. These use controlled reads;
they do not prove real provider continuity or token parity.

A consistent SQLite backup includes the source database's WAL state. A private
restored file passed quick_check and schema equality; no user database was
replaced. This proves backup readability, not migration or full app restore.
The initial source desktop launch produced a titled window and loopback HTTP 200
but was subsequently reported blank by the operator. The corrected actual-screen
verification is recorded above. Desktop shortcut: `Review Workspace (Local).lnk`.
It launches from local source dependencies; no installer was produced.

The operator-authorized profile search found one regular Codex auth location and
one Claude credential location under `C:/Users/madha`. Read-only CLI status probes
confirm both are authenticated, but no second real profile was found. Personal
Codex config still has unsupported service_tier = default; the status probe used
a temporary fast override without editing the file. No credentials were copied
and no live provider turn was sent. Strict license checks still fail on three
Cursor SDK packages, with all 12 notice checks passing. Real two-account testing,
manual/app consumption comparison and installable-alpha gates remain open.

Private before/after source snapshots are retained; the final snapshot verifies
19 files by SHA-256. The mixed upstream/custom tree is preserved with an empty
index and unchanged HEAD. No commit, push, PR or registered-worktree removal.
Exact files, checks and evidence: `sessions/2026-10-12-daily-use-gui.md`.

## October 11 — transient session notification pill

The active successor now uses a compact top-centre session pill for new input,
permission/approval requests, failures and reported completion. It reuses the
house toast system in a separate stack (three visible, nine-second timeout,
hover/focus pause, dismissal and Open session). Muesli's compact notification
card was inspected read-only as the UI reference. Generic error toasts and
native background notifications retain their existing paths.

Native chat alerts include subagents and distinguish request IDs within the
same run. Workspace runs use an authenticated, read-only session-activity feed
across registered projects, polled without overlap five seconds after each
response. It reads durable state without Git scans or model calls and returns
no prompts or transcripts.
Opening a pill selects the exact project and run or previews its current plan;
it never grants permission, dispatches, verifies or accepts work. Cold load,
reconnect and unchanged state do not replay old notifications. Failed feed
reads reset the baseline without inventing a completion.

Focused checks pass: 99 web tests across eight files, one durable-store activity
scenario and four API authentication checks. Web/server typechecks and both
production builds pass. Isolated Electron checks pass for light/dark/narrow
views, concurrent sessions, exact navigation, plan preview, dismissal and timeout,
with zero product POSTs and zero page errors. Verification is recorded in
`sessions/2026-10-11-notification-pill.md`; no live-provider behavior or token
parity is established by notification fixtures.

## October 11 — Downloads-led review UI rebuild

The active successor `review-workspace-next` now has a Jaali Ink review shell:
project/worktree navigation, a task/review centre, a Needs you inbox, and a
four-part evidence trail. The operator's Downloads supplied the harness
research pack, 199-screen gallery, tokens/mockups, and 223-pattern Review
Workspace library. References were copied to a private research folder; no
Downloads or synced sources were edited, and vendor screenshots are not shipped.

Existing task, plan approval, run controls, diff/review, human acceptance,
templates and reported-usage surfaces remain connected. Chat projects and
history keep their existing storage; Chats links to the review surface and back.
Visible branding and the native display name are now Review Workspace, while
application identity/profile paths stay stable. This is an Electron/React UI
rebuild, without a desktop-runtime migration or speculative backend features.

Agent completion never turns the review/checks/acceptance rows green. Stale
evidence invalidates those rows. Failed project refreshes show unavailable data,
and old project/run responses cannot repaint the current selection. Seven focused
web test files pass (89 tests), two desktop files pass (15 tests), web typecheck
and scoped lint pass (existing warnings remain), and production web/desktop
builds pass. The native desktop transport now uses its existing primary-origin
and bearer helpers; invalid or missing data responses fail rather than publishing
undefined catalogs or treating an HTML fallback as an approval success. The review
route hides the Chats sidebar without changing its saved state. Final visual and launch evidence is in
`sessions/2026-10-11-ui-rebuild.md`.

The updated native desktop was reopened with the existing `.t3-review-app` home,
captured PID 33848 at launch, and port 3774 requested. Final isolated Electron
screen checks pass in light/dark, compact/narrow, populated/unavailable states,
and navigation back to Chats; no product POST or page error occurred. Private
screenshots/results are in the research folder's `ui-preview/`.
The October 10 launch report below is historical. No live provider turn, login,
token-parity measurement, installer, or release gate is established by this UI work.

The user requested a local app launch and clarified that they expected desktop.
The updated Electron desktop bundle is now running (owned PID 35572 at launch),
with a native window titled **T3 Code (Alpha)** and its backend at
`http://127.0.0.1:3774`. Both surfaces use the same persistent workspace-local
`review-workspace-next/.t3-review-app` home. The prior owned browser server PID
39028 was stopped after confirming identity, before desktop opened that home.
Electron 44.4.5 was installed locally and the fresh web assets staged for desktop.
Backend HTTP returned 200 and desktop logs report backend ready/window created.
No provider turn or account login was submitted. Private desktop process/log
pointers are in `%LOCALAPPDATA%/ReviewWorkspace/launch/desktop.json`. See
`sessions/2026-10-10-app-launch.md`; this runs from source, without an installer.

## October 10 — project folders and account continuity

The user's required behavior is local project/chat continuity: link a folder,
name the project, keep its chats, and switch from one Codex or Claude account to
another without making that history disappear. No import of old external chats
was requested. Existing native V2 storage already keeps app history independent
of provider logins; the linked project and app thread do not change on account
selection.

The existing project-tree sidebar is the default for fresh settings in this
fork. Saved layout flags, including the flat view, are preserved. Its setting is
now labeled **Project folder sidebar** under General → Legacy features. Named
projects expand to their saved nonarchived chats; archived chats remain in the
archive. There is no new nested-folder data model.

A **Use [account name]** button beside the model picker selects the single other
eligible Codex/Claude instance with the same model in one click. It requires a
ready, enabled, available, authenticated target and respects model-change
restrictions. Pending catalogs and send-busy states disable it; multi-model
drafts hide it. Multiple eligible accounts or different models use the existing
picker. This changes the next message's selection, never credentials, existing
history, a running turn, or an approved plan, and sends no model request itself.

Compatible Codex accounts sharing their session home resume natively under
separate logins. Separate Codex homes, separate Claude configuration directories,
and cross-provider switches can continue the same native V2 app chat through a
bounded portable handoff. Hidden provider state and cache continuity are not
transferred, and handoff can increase input usage. No Obsidian, model-generated
summary, or optimizer was added.

Focused checks pass: 38 composer tests (11 new shortcut cases), 49 project and
transition/workflow tests, 217 settings/search tests, and 2 selected deterministic
native account/handoff integrations. Web typecheck and targeted lint/formatting
pass. Final web/contracts typechecks and both production builds pass. No live
two-account authentication or browser operation was performed. Changes remain
uncommitted; the earlier upstream integration recovery point is retained.
Session: `sessions/2026-10-10-project-account-continuity.md`.

## October 10 — latest T3Code source applied

The user requested pulling latest T3Code and updating the project. Upstream was
fetched and pinned at `784b5625f9e228cca8dd67e6e24e402325672544` (October 9).
The latest stable release observed was v0.0.45; this update targets newer
upstream main source, not a claim of a new stable release.

All 102 pre-existing changed/untracked files in the active successor were copied
to a private temporary backup with SHA-256 identities. Source changes also have
a recovery snapshot `7638ad993ce360e3c0a1bb758726479473f64edb` at
`refs/review-workspace/backups/20261009-before-upstream`. The four private proof
pointer files were excluded from that Git snapshot. The verified integration is
now applied to `C:/Users/madha/projects/review-workspace-next`, preserving the
prior custom work and all four private proof pointers. HEAD remains `48e06510d`
and the active index remains empty: this is an uncommitted source update.
The isolated integration worktree is retained at
`C:/Users/madha/projects/review-workspace-next-upstream-20261009`.

Latest upstream replaces v1 orchestration with V2 and moves providers into
dedicated packages. The custom harness is adapted to that native runtime;
the bounded product store, approvals, Git evidence, human acceptance, reviewer
handoff budget, and consumption ledger are retained. Scoped product core,
web/harness, and packaging checks pass. The V2 native stop evidence, exact
dispatch identity, restart persistence, and approve/verify/human-accept fixtures
pass. All scoped typechecks, including server, pass after correcting three
fixture layer compositions. Provider-origin terminal receipts are distinct from
interrupt intent and synthetic failures; ambiguous failed RPCs retain the writer
lease. Both isolated and active web/server production builds pass. Active
frozen-lock dependencies are installed, the server typecheck exits 0, and all
8 focused native runtime tests pass. The built web manifest includes the custom
workspace route. Source still matches the verified integration tree after building.

The strict license audit still blocks redistribution on three Cursor SDK
packages; all 12 required notice checks pass. The operator-supplied Claude SDK
remains dev-only and lazy-loaded, and the built CLI loads with that SDK
deliberately unavailable. Browser/live-provider/user-database migration and
installer gates remain open. No token savings or release is claimed.

Continuation: `sessions/2026-10-10-upstream-completion.md`; preparation history:
`sessions/2026-10-09-upstream-update.md`.

## October 3 — reviewer patches are included only when they fit

Preceding slices are present in the successor working tree: targeted interrupt,
consumer release, consumption prefill, the five-category pilot procedure, and
the Manual-parity duplicate-objective omission. No operator-attested ledger
rows exist, so this slice still does not claim token, cache, or spending
savings.

The measured remaining repeat is the reviewer `sendMessage` body. It used to
join each dependency identity with the full unified diff and slice the join at
12,000 characters, which could cut mid-patch and drop later identities. Host
`worktreePatch` is still capped at 64,000 characters. A reviewer runs in the
project root while implementers write isolated worktrees, so worktree, baseline,
HEAD, and patch hash remain required. A truncated mid-file diff is not.

`composeReviewHandoffMessage` now keeps those identities and a bounded file
list, includes a dependency's patch only when the whole patch fits, and
otherwise tells the reviewer to inspect that named worktree. The header records
included and omitted patch characters. If identity and the approved objective
still exceed 12,000 characters after every patch is omitted, dispatch fails
instead of sending an over-budget prompt. A missing dependency run or Git
baseline also fails closed. Direct and prompt-handoff paths are unchanged.
Sessions stay fresh. Effort is still recorded only at session creation.

Codex `turn/start` can carry effort, but product `sendMessage` does not pass a
new model selection, so per-turn effort was not added. OpenAI documents a
cache-preserving `configuration_update` on the model API; that path is not
exposed by our send contract and was not claimed. Claude's adapter reads an
`effort` option id, not `reasoningEffort`. Session reuse was not selected.

The Plan tab states the 12,000 character review budget. The Run tab scans the
first lines of the sent message for the handoff header and session effort
without showing the rest of the prompt.

Checks: `reviewHandoff.test.ts` 5 passed (includes the metadata-overflow
refusal); ProductRun handoff/reviewer 3 passed; WorkspacePage 19 passed.
product-domain, product-store, and web typechecks exited 0 (store has existing
suggestions). Changed-file format and diff-check were clean; lint warnings are
inherited unused-import/index-key notes. A read-only review asked for the
overflow refusal and for the Run tab to find the header after the objective;
both are present. `reviewHandoff.ts` and its test remain untracked until a
commit is authorized. No live provider call, browser pass, production ledger
write, commit, or installer.

Continuation: `sessions/2026-10-03-review-handoff.md`.

## October 3 — one repeated task statement removed from implementer handoffs

No operator-attested consumption records exist, so this slice did not claim
token or spending savings. The measured repeat is in the Manual-parity
implementer message: the prompter already receives the approved objective, and
the implementer message appended that objective again after the handoff. When
the bounded handoff already contains the exact objective, the duplicate trailer
is omitted and the header states how many characters were not repeated. If the
handoff does not contain it, including after truncation, the trailer stays.
Direct runs are unchanged. Session policy remains fresh. Effort is still set
only when the session is created; per-turn effort is not exposed by the product
send path and was not added.

Checks: two handoff tests in `ProductRun.test.ts` passed; product-store
typecheck exited 0 with existing suggestions. No live provider call, browser
pass, or production ledger write. Continuation:
`sessions/2026-10-03-repeated-task.md`.

## October 3 — targeted stop, consumer release, and consumption prefill

Successor branch/HEAD remain `codex/t3-foundation` / `48e06510d`. The earlier
uncommitted work is preserved. A cancellation now reads the live adapter turn
twice and sends that id to `interruptTurn`. A changed, finished, or different
native turn is refused, and a failed targeted interrupt does not call
`stopSession`. Codex `turn/interrupt` uses that id. Claude, Cursor, Antigravity,
and OpenCode remain session-scoped after a matching-id re-check; that check does
not remove the adapter-level race. Completed runs release their own event-stream
fiber. Another run's subscription stays up. Delayed projection
catch-up and silent execution deadlines still run on the existing scan.

The Consumption tab can select a recorded run and fill task, Git, check,
workflow, plan, and provider identity from the server. Token, cost, quota, time,
and acceptance stay blank. Coordinator turns and subagent totals are still not
receipts, so those comparisons stay inconclusive. No production ledger was filled
with synthetic manual attempts or acceptance.

This slice's checks, not added to the earlier 189: consumer lifecycle 14;
`ProviderCommandReactor.test.ts` 66 passed (the earlier interrupt-only filter
is included in that file, not added to it); conditions plus Consumption form 17;
one authenticated HTTP plan-flow test (the browser-check case in that file was
not run). Server, web, and product-store typechecks exited 0 with existing
suggestions. The stale user-input callback test now uses `it.effect`, which
removed its two manual-runtime calls. `vp lint` on that file still reports
unused-parameter warnings.
No browser pass, live provider call, commit, or installer build was done.
PATH Codex is the npm shim; it was not selected. `T3CODE_CLAUDE_SDK_PATH` is unset.

Continuation: `sessions/2026-10-03-safety-and-pilot.md`.

## October 3 — operation safety and consumption comparison implemented

The user authorized implementation with multiple agents. Three workers and the
primary agent implemented operation-scoped recovery and the H2 consumption
comparison in the successor checkout. The immutable ledger, comparison rules,
authenticated endpoints and custom Consumption panel are present locally.
App capture reads existing runs, correction families and human/Git/check evidence;
it does not dispatch extra models. Unknown metadata, omitted planning/subagent
usage, shared-session ambiguity and truncated ledger windows cannot prove a pass.

Operation-linked snapshots now govern completion, usage and background events.
Interrupt requests alone cannot prove provider stop or release a writer. Queued
or superseded operations refuse an unscoped interrupt. The daemon uses current
time and catches up delayed projection state even with an active stream.

Final focused verification: **189 tests / 15 files passed** (49 capture/domain/store,
44 web, 42 harness/consumer, 46 ProductRun, three HTTP integration and five selected
host interrupt tests). Six scoped typechecks passed: domain, store, both harness
packages, server and web. Changed-file formatting and diff checks passed; scoped
production lint passed with warnings. Whole-file host reactor test lint still
reports two existing manual-runtime errors in an unchanged user-input callback
test. No repository-wide suite was run.

Fresh real Codex verification was inconclusive after a local HTTP connection
reset; October 1 remains the latest successful live proof. Native cancellation
still lacks a proven atomic provider-turn target across an asynchronous session
switch; the host revalidates the active turn before interruption. Completed-run
stream subscriptions can remain until provider/server scope ends. No cost-parity
experiment, browser validation, installer, commit or release was completed by
this slice. Claude SDK/OpenCode setup and remaining launch gates stay open.

Continuation: `sessions/2026-10-03-harness-implementation.md`.

## October 3 — harness plan recorded

The user requested harness planning after the progress comparison and product-UI
discussion. `HARNESS_PLAN.md` orders provider/recovery proof, five-task manual/app
consumption comparison, measured context/cache/browser improvements, and later
optional Jev/Laya routing and bounded template optimization. The finished product
UI must expose templates, role/effort choices, recovery, usage and evidence.
This is planning only: no new runtime features, provider/browser experiments,
commits, installations or publication occurred. Existing release gates remain.
Continuation: `sessions/2026-10-03-harness-planning.md`.

## October 3 — checkpoint prepared; authorization pending

Successor branch/HEAD still match `codex/t3-foundation` / `48e06510d`.
Reviewed the pending changes and prepared explicit whole-file checkpoint groups:
49 core safety/review/usage files, seven GUI files, and 17 Claude/distribution
files. Four untracked temporary pointer/proof files are excluded; the Git index
remains empty. Nothing was committed, pushed, published, or opened as a PR.

Fresh automated checks on portable Node 24.13.1: **45 files / 509 tests passed**
(core 255, server 58, web 112, packaging 84), six scoped typechecks passed,
changed-file formatting passed, lint passed with warnings, diff checks passed,
and advisory context validation passed.
Strict license inventory passed: 1220 allowed, eight review obligations, zero
unresolved. These counts overlap October 1 evidence and must not be added to it.
No browser, provider call, installer build, or new live acceptance was performed.

Corrected remaining contradictory statements in the successor local-beta guide:
Codex's recorded Direct/Manual proof, wired GUI features, historical quota and
performance limits, and use of a new approved plan after terminal failure or
cancellation. Release remains blocked on the unchanged integrated/live/distribution
gates. Exact file groups and continuation: `sessions/2026-10-03-checkpoint-preparation.md`.

## October 1 — safety fixes implemented; release gates remain

Authorized successor changes are local and uncommitted on `codex/t3-foundation`.
All nine audit failures now have passing regressions. Native Git baselines,
step-scoped decisions, serialized delivery/admission, cancellation fences,
physical worktree leases, framework provenance and evidence freshness are
implemented. Terminal usage survives restart and can be enriched without
counting a receipt twice; failed-turn spend counts and missing usage stays unknown.

Final scoped automated run: **46 files / 617 tests passed**, followed by the
22-test review safety slice including a new timeout/lease proof. All six scoped
typechecks, web/server builds, changed-file lint/format and diff checks passed
under portable Node 24.13.1. A final real Codex 0.153.4 integration test passed in
48.49 seconds with Direct verification/human acceptance and both Manual steps
asserted completed. Isolated production installation/authenticated restart proof
passed; the latest production CLI starts with the SDK absent. The emitted npm
package manifest has all four attribution files (4409 files total); bundle scan:
13 chunks, 952 module regions, zero inlined external packages/Anthropic SDK.
Actual Windows installer preflight failed because Visual Studio C++/Windows SDK/
Spectre prerequisites are missing. No native installer was produced.

Operator selected a separately installed SDK for Claude. Strict license inventory
passes with zero unresolved entries and eight review obligations. Portable Node
24.13.1 is available for final checks; system installations were not changed.
Browser/keyboard visual validation still awaits the previously requested
permission. Three-provider/two-project live acceptance, real cancellation/lost
acknowledgement recovery, final native installer/notice obligations, full export
secret review and measured UI performance remain open. No release was published.

User-supplied AGENTS instructions govern this task: bounded coding-agent review
workspace, not a new orchestrator. Historical pivot wording below is retained as
history and cannot expand this task. Exact evidence and continuation:
`sessions/2026-10-01-review-validation.md`.

## September 30 — full product review; release remains blocked

Reviewed successor `codex/t3-foundation` at `48e06510d`, without production
changes. Full findings, source locations, acceptance criteria, remaining work,
and reproducible audit artifacts: `sessions/2026-09-30-full-review.md`.

- Existing scoped checks: **500 passed, 1 known stale web expectation failed,
  2 real-Codex tests skipped**; six product/harness/server/web typechecks passed.
- Additional focused audit: **9 failing reproductions**, covering live-start /
  recovery duplicate sends, cross-step evidence, findings erased by re-verify,
  premature correction resolution, stale check-definition passes, failed
  dependency dispatch, asynchronous parallel budget overrun, duplicated usage
  aggregation, and browser replay after assertions change. Two controls pass.
- License inventory still fails on the hard production Anthropic SDK: 1272
  dependencies, 1 unresolved. No clean-install/release-artifact gate was run.
- Read-only environment check: Codex 0.125.0, Claude 2.1.263, OpenCode 1.18.31;
  OpenCode port 41902 closed/task Ready. Node 24.13.0 is below ^24.13.1.
  Current provider auth/quota/entitlement was not tested.
- Existing implementation, sources, live state and registered worktrees were
  preserved. The successor checkout was clean at the audit start. Earlier completion claims
  describe individual slices; they do not establish safe multi-step behavior.


## September 27 — baseline secured (Task 0)

The successor worktree had 43 modified tracked files and 19 untracked entries
with nothing committed. All 62 entries are now **committed** on
`codex/t3-foundation` as five coherent local commits, with no content lost and
no worktree touched. Full detail:
`sessions/2026-09-27-task0-baseline-checkpoint.md`.

- `a656665f6` licensing/provenance · `d80cc6dde` provider-neutral usage ·
  `4be40867d` product-domain routing/presets/budget/browser-check ·
  `7fefc49d6` product-store+server ledger/usage/budget/browser-evidence/recovery ·
  `49385c2e7` web surfaces. The sections below still read "Uncommitted"; that is
  now **stale** — their content is in the commit named on its row.
- Checks passed: product-domain 124, product-store 108, harness 5, harness-t3 8,
  server productHttp 3, web 4303; typecheck exit 0 for all six scopes; targeted
  lint 0 errors; `git diff --check` and `fmt` clean.
- Unresolved: web `ProviderSettingsForm.test.ts` is a **pre-existing stale test**
  (it expects the old OpenCode password description; contract and test are both
  already committed). `pnpm licenses:check` **fails as designed** on the
  inherited proprietary `@anthropic-ai/claude-agent-sdk` (owner decision, Task 4).
- Wording conflict flagged: `review-workspace/AGENTS.md` still calls the product
  "not an agent orchestrator", while `LAUNCH_CONTRACT.md` defines the
  Drive-and-Verify command center. The contract governs; the AGENTS line is
  stale and should be scoped to the review half. The workflow is **not** expanded
  into a general-purpose orchestrator.

## September 27 — Codex stall root cause confirmed (Task 1, diagnosis only)

Read-only against committed HEAD `49385c2e7`. Full detail:
`sessions/2026-09-27-task1-codex-stall-diagnosis.md`.

- **Provider:** Codex `codex-cli 0.125.0`, app-server, ChatGPT account. The
  `service_tier = "default"` config error is cleared by the
  `T3CODE_CODEX_LAUNCH_ARGS` override, but the account then rejects the model:
  `gpt-6-sol` (the registered GPT-5.6 Sol), `gpt-5.4`, and `gpt-5.3-codex` all
  return `400 … not supported when using Codex with a ChatGPT account`;
  **`gpt-5.5` succeeds** (verified: returned `PONG`).
- **First missing provider event:** a `turn/start` JSON-RPC error fails the
  request `Deferred` at `packages/effect-codex-app-server/src/protocol.ts:278-296`
  and emits no provider event; `ProviderCommandReactor` records the failure as
  orchestration state (`provider.turn.start.failed`, session `lastError`,
  `latestTurn.state="error"`) only. `streamProviderRuntimeEvents` →
  `Translate`/`RunEventConsumer` therefore never sees a `failed` event, and the
  run is silent after `message-accepted`.
- **Fix landed** (`359678c57`): the harness-t3 seam carries
  `streamTurnStartFailures` (mapped from `provider.turn.start.failed` activities
  in `t3Runtime.ts`) and `T3Harness.streamEvents` merges them as normalized
  `failed` events, which the existing consumer terminalizes and whose lease it
  releases. Focused tests added; harness-t3 10, integration 4, typecheck 0.
- **Capstone proven** (`50241e1da`, `27ae8e1b0`, gated on `T3_REAL_CODEX=1`): a
  real Codex approved product run on `gpt-5.5` reached `completed` with a real
  file change (`REAL_CODEX_PROOF.txt`), a 64-char Git diff fingerprint, an
  allowing acceptance gate, and a recorded human acceptance. Two environment
  truths: the installed `codex-cli 0.125.0` cannot decode the vendored
  `thread/start` protocol (`thread.sessionId`), so **codex-cli 0.153.4** is
  required; and the product advances runs via its reconcile/consumer path. An
  unentitled model (`gpt-6-sol`) is recorded as a terminal error and surfaced.
- Still open: restart/cancel/silent-recovery in one **real** session.

## September 27 — browser-check evidence (Task 2) and the three GUI states (Task 3)

Committed on `codex/t3-foundation`. Full detail:
`sessions/2026-09-27-task2-browser-check-evidence.md` and
`sessions/2026-09-27-task3-gui-states.md`.

- **Task 2 (`924f7183e`).** The preview-broker browser-check executor now
  persists a bounded screenshot artifact (`<stateDir>/browser-artifacts/`, 2 MB
  decoded cap, secret-free filename) from the `snapshot` operation; an oversized
  or failed capture stays a null artifact. `environment-port` recipes navigate
  through the host's native target; the recipe viewport is applied. New domain
  helpers with tests. A guarded real-browser test ran a real local preview
  through Edge `154.0.4258.37` and recorded genuine evidence with a real
  screenshot. Replay on unchanged code still opens no new session (HTTP
  integration `opens === 1`). Browser evidence remains advisory.
- **Task 3 (`0fed9f78d`).** The three launch-critical states were sharpened with
  no new block: a stalled/silent run gets an `investigate-stall` next action, a
  "No output — may be silent" badge, guidance, and a stalled agent-activity
  advisory; a failed run's provider `errorDetail` is now rendered; a completed
  run with no evidence asks to verify against Git. Browser-verified in real Edge
  at 1280×900 and 900×800 (screenshots under
  `sessions/assets/2026-09-27-task3/`), with ArrowRight diff navigation, Tab to
  the safety controls, and no page errors.
- Checks: product-domain 126, product-store 108, server product+integration 39,
  adaptive-workspace-v2 64; typecheck 0 across web/domain/server; targeted lint 0
  errors; fmt clean. The 223-pattern catalog is not in either repo; the 16
  registered blocks were used as the vocabulary and no block was added.

## September 27 — Task 5 (budget on the command path, Direct vs Manual parity) and Task 6 (beta gate)

Commits `d79b8f993`, `8f574a1f4`, `48e06510d`. Full detail:
`sessions/2026-09-27-task5-parity-and-budget.md` and
`sessions/2026-09-27-task6-beta-gate.md`.

- **Budget** now reaches command/coordinator plans: `StartConversationInput`/
  `SendMessageInput.budget` → `proposalToStructuredPlan` → the plan fingerprint,
  with the HTTP wires and server handlers passing it through. Domain/store/HTTP
  tests added. No UI change needed.
- **Call counts** (deterministic): Direct 1, Manual parity 2 (prompter +
  dependent implementer, no reviewer/retry); strengthened in
  `frameworkPresets.test.ts`.
- **Real runs** (gated `T3_REAL_CODEX=1`, codex 0.153.4, `gpt-5.5`): Direct
  completed → Git change → gate allowed → acceptance 200. Manual parity's real
  prompter completed, but the dependent implementer was **dispatched twice with
  one command id** and failed — a confirmed **duplicate-execution defect** in
  dependent-step dispatch (the launch-contract failure criterion). Fixed
  evidence captured in the test.
- **Manual-vs-app comparison** recorded `unknown`: no manual records and no
  per-turn usage captured; nothing invented. Effort forwarding is proven; its
  caching effect is unmeasured.
- **Beta gate verdict: BLOCKED/FAIL** — duplicate-dispatch defect, the
  proprietary Anthropic SDK, and only one of three backends runnable (OpenCode
  server down, Claude unverified). Publish: **no**.

## September 27 — execution budget (per-plan call/spend ceiling)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-27-execution-budget.md`.

- `ExecutionBudget` on the plan (inside the fingerprint only when set) with
  `budgetStatus`; `evaluatePlanBudget` in the store reads dispatched calls and
  provider-reported cost and consults a durable override. Both dispatch paths
  (`ProductRun.startRun`, `ProductDispatch.prepareDispatch`) refuse
  `budget-exceeded` before any lease or send. HTTP exposes
  `GET /plans/:planId/budget` and `POST /plans/:planId/budget-override`. The
  framework builder sets the ceiling; the Run tab shows ceiling vs spent and an
  **Approve exceeding** control requiring a reason.
- Cost is bounded only against measured spend; the override lifts the ceiling for
  the whole plan.
- Verified: product-domain 5 budget cases; product-store 108; server productHttp
  3; web 30; typecheck 0 across domain/store/server/web; lint 0 errors.
- Not done: a budget on the command/coordinator plan path; pre-turn cost
  reservation.

## September 27 — per-run usage capture (launch-pack item 3)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-27-run-usage-capture.md`.

- Provider token usage now crosses the provider-neutral boundary:
  `NormalizedUsage` on the `completed`/`cancelled` events and
  `summarizeRunUsage` in `packages/harness`; `harness-t3` maps
  `turn.completed`/`turn.aborted` `tokenUsage` + `totalCostUsd`. Only
  provider-reported values are shown — never a fabricated zero; a partial sum is
  labelled partial.
- The Run panel shows `N in / M out · cached · $cost` (or "provider reported no
  token counts"), and acceptance sums tokens across the plan's runs onto the
  route ledger outcome. The route id still links, and cost now includes tokens.
- Verified: harness 5, harness-t3 8, product-store 106, server productHttp 3,
  web productApi 12 / WorkspacePage 17 / frameworkBuilder 1; typecheck 0 across
  all five packages; lint 0 errors.
- Not done: operator-set spend/turn ceiling with approval to exceed; ACP
  providers report no usage; app-side pricing.

## September 27 — route terminal outcomes (failed/cancelled)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-27-route-terminal-outcomes.md`.

- `ProductStore.recordRouteOutcomeIfUnset` writes a route outcome only when none
  exists, so acceptance/rejection always wins over an earlier failure.
  `ProductRun.terminalizeRun` writes a provisional `failed`/`cancelled` outcome
  for a linked run (plan `routeRecordId`) with dispatched-run count and elapsed
  time, best-effort. Completed runs record nothing here; their acceptance does.
- Also restored the `ProductStore route ledger` test block that an earlier edit
  had accidentally replaced with the browser-check block.
- Verified: product-store 105 (incl. failed-run ledger write and
  provisional-no-overwrite); server productHttp 3; typecheck 0 for store/server;
  lint 0 errors.
- Not done: per-run usage/tokens; per-project memory index; Laya router.

## September 27 — route outcome/cost linkage (planned-work item 6)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-27-route-outcome-link.md`.

- A route proposal can now be linked to the plan and run that implement it.
  `StructuredPlan.routeRecordId` (optional, **outside the plan fingerprint**) is
  set by `buildFrameworkPlan` from a new `routeRecordId` build input; the wire
  carries it on both the plan and the build request. On acceptance/rejection the
  server writes the real outcome back to the ledger via `recordRouteOutcome`,
  best-effort (never blocking a decision). Cost is honest: dispatched-call count
  and elapsed time; token usage is not tracked yet.
- The Frameworks tab can **Build plan from this route** straight from a
  suggestion, and recent routes show outcome/calls/latency.
- Verified: product-domain frameworkRouting 6, server productHttp 3 (incl.
  build-with-route-id and a reject that writes `outcome: rejected`,
  `agentCalls: 2`), product-store wireRoundTrip 5; typecheck 0 across
  domain/store/server/web; lint 0 errors.
- Not done: failed/cancelled runs record no outcome; per-project memory index;
  Laya learned router.

## September 27 — browser-check runner and durable evidence (launch-pack item 4)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-27-browser-check-runner.md`.

- The browser-check core is now a vertical. `runBrowserCheck` in
  `packages/product-domain/src/browserCheck.ts` drives a provider-neutral
  `BrowserCheckSession` port; migration 12 persists `review_browser_recipes` and
  `review_browser_evidence`; two authenticated endpoints save a recipe and run
  it. `BrowserChecks` (server) reuses prior evidence on the same diff
  fingerprint and returns it `replayed` without opening a browser or calling a
  model. `ReviewDetailWire` carries `browserChecks`, and the Verify panel shows
  result/stale/replay with a Run control.
- A browser result is advisory: it never changes Git evidence, trusted checks,
  or the acceptance gate.
- The `BrowserCheckExecutor` port is implemented over the existing
  `PreviewAutomationBroker`. **Not browser-verified**, and screenshots are not
  yet persisted (base64 page data, no artifact path).
- Verified: product-domain 118, product-store 102, server productHttp 3
  (incl. run + replay), web productApi 11 / WorkspacePage 17 / reviewDetailState
  7; typecheck 0 for domain/store/server/web; lint 0 errors.
- Remaining: browser-verify a real run; screenshot artifact persistence; a
  recipe-authoring UI.

## September 26 — writer safety and honest call counts

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-26-writer-safety-and-call-counts.md`.

- Force termination and terminal ambiguous-delivery recovery decisions now
  retain the writer lease when provider stop is unconfirmed. The run records a
  terminal operator decision, but the worktree stays locked; a second writer
  is refused. The GUI says to use a fresh isolated worktree for further work.
  Its explicit provider-stop recheck releases the old lease only after the
  original session reports a terminal turn; a silent or missing session keeps
  the lock.
- Preset `expectedModelCalls` now counts only dispatched plan steps: manual
  parity 1, balanced 2, full review 3. The builder labels its prompter as saved
  but not run. A real prompt-generation handoff remains to be built.
- Verified: focused domain/store/web/server tests **72 passed**; domain/store,
  web, and server typechecks exit 0; `git diff --check` clean.
- Remaining: a prompt-generation handoff; real-browser GUI verification; live
  Codex stall reproduction; licensing release gate.

## September 26 — prompter non-writer session path (item 4 tail)

Uncommitted in `review-workspace-next`.

- `WorktreePolicy` gains `"project-workspace"` (domain + wire). The prompter step
  uses it: it runs in the project root under a **reader** lease, creates no
  worktree, and never claims the writer lease. `ProductRun` resolves the root and
  acquires a reader for that mode.
- Verified: product-domain 112, product-store 102 (incl. "a prompter runs in the
  project root under a reader lease, not a worktree"); server productHttp 2
  (incl. a two-call preset built over HTTP whose `prompt` step carries
  `project-workspace` through the save path); typecheck 0; lint 0 errors. See
  `sessions/2026-09-26-prompter-handoff.md`.

## September 26 — durable routing ledger (item 6)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-26-route-ledger.md`.

- Migration 11 `review_route_records`; store methods `appendRouteRecord`,
  `listRouteRecords`, `recordRouteOutcome`. `POST /api/product/routing/suggest`
  now persists the proposal and returns a `recordId`; `GET
  /api/product/routing/records` lists recent proposals (no secrets). The
  Frameworks tab shows recent routes.
- Verified: product-store 101 (incl. the 11-migration gate), server productHttp
  2, web workspace 35; typecheck 0; lint 0 errors.
- Not done: attaching outcome/cost by linking a real run to its route record.

## September 26 — deterministic routing made reachable (item 6)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-26-routing-suggest-surface.md`.

- `FrameworkDefinition.presetId` (set by each preset) + wire field, so routing
  can prefer a tier per task type.
- `POST /api/product/routing/suggest` runs the deterministic baseline over the
  registered frameworks (explicit choice wins; missing framework refused; budget
  filters) and returns `{ decision, candidates }`; `rankFrameworkCandidates` /
  `explainRoute` expose the ranked order. The Frameworks tab gains a **Suggest a
  route** control showing the choice, call count, reason, and ranked candidates;
  the saved-framework list shows each framework's preset-tier badge.
- Verified: server productHttp 2, web workspace 34, product-domain 110;
  typecheck 0; lint 0 errors.
- Not done: durable route ledger; per-project memory; Laya learned router.

## September 26 — browser-check recipe and evidence core (item 4, first half)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-26-browser-check-core.md`.

- `packages/product-domain/src/browserCheck.ts`: host-owned `BrowserCheckRecipe`
  (deterministic role/text/testId locators preferred; CSS flagged), stable
  behavior-only SHA-256 fingerprint, `sanitizeBrowserUrl` (strips credentials and
  secret query values), screenshot policy (`never`/`on-failure`/`always`, with a
  visual assertion forcing a capture), `browserRecipeIssues` validation, and
  `BrowserCheckEvidence` bound to the diff fingerprint with
  `browserEvidenceIsStale` and a secret-free `browserEvidenceRecord` that marks a
  replay.
- Verified: product-domain **110 passed** (8 new); typecheck 0; lint 0 errors.
- Not done: no runner (Playwright preview surface not yet called), no recipe/
  evidence persistence, no real-browser execution.

## September 26 — real prompter handoff (two-call Manual parity)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-26-prompter-handoff.md`.

- The prompter is now a real step when a framework sets
  `policy.promptHandoff: "explicit"`: `buildFrameworkPlan` emits a `prompt` step
  (profile `prompt-creator`) that implementers depend on, and `ProductRun`
  composes the implementer's message from the prompter's bounded, SHA-256-pinned
  durable output. `expectedFrameworkCalls` counts it (Direct 1, Manual parity 2,
  Balanced 2, Full review 3).
- New preset `manual-parity-two-call` ("Manual parity"), reachable via the
  preset endpoint and the Frameworks builder. Direct implementation stays one
  call with no prompt step.
- Verified: product-domain 102, product-store 100 (incl. a fake-harness handoff
  composition test), server productHttp 2, web frameworkBuilder 1; typecheck 0;
  lint 0 errors.
- `PlanPreview` discloses, for plans with a `prompt-creator` step, that the
  implementer message is composed from the prompt output and pinned by content
  hash at dispatch (web test added).
- Open: no live/browser verification; the prompter takes a throwaway writer
  lease/worktree (a non-writer session path is the cleaner follow-up).

## September 26 — stalled-run deep link and preset rename

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-26-stalled-link-and-preset-rename.md`.

- `ProjectsPanel` now labels `stalled` attention items ("Run has gone silent")
  and offers an **Open run** button on any attention item with a step;
  `WorkspacePage.openRun` loads the run and switches to the Run tab (where the
  quarantine/force-terminate controls are).
- The one-call preset's display name is now **Direct implementation** (id
  `manual-parity` unchanged); **Manual parity** is reserved for the future
  two-call prompter-plus-implementer workflow. The description states the
  prompter role is saved configuration, not a run call.
- Verified: product-domain 101 passed; web `WorkspacePage.test.tsx` 16 passed
  (new stalled-link case), `frameworkBuilder.test.tsx` 1 passed; typecheck 0;
  lint 0 errors.
- Still not done: the real prompt-handoff execution (next large slice).

## September 25 — deterministic routing baseline (item 6, first half)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-25-routing-baseline.md`.

- `packages/product-domain/src/routing.ts`: pure `routeTask` chooses a
  versioned framework from task type, operator preference, availability (as the
  registered set), and a `maxAgentCalls` budget. An explicit named framework
  always wins; a named but unregistered framework is a refusal, never a
  substitution; no framework in budget is a refusal. `routeRecord` builds a
  secret-free ledger entry whose outcome/cost are filled after the run.
- Verified: product-domain **101 passed** (8 new); typecheck exit 0; lint/fmt
  clean.
- Not done: durable `RouteRecord` storage, per-project memory index, and the
  opt-in Laya learned router (correctly gated on labelled real runs).

## September 25 — per-role reasoning effort (item 3/4)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-25-reasoning-effort.md`.

- Effort now threads end to end: `FrameworkRole.effort` → plan
  `ResolvedExecutionTarget.reasoning` → `ModelSelection.reasoning` →
  `T3Harness.createSession` `modelSelection.options[{id:"reasoningEffort"}]`.
  Restart resends re-derive it from the immutable stored plan.
- The Frameworks builder offers an effort select per role from the model's
  `supportedReasoningSettings`; the preview shows the effort per role.
- Verified: harness-t3 createSession 2, product-domain 93, product-store 99
  (incl. ProductRun 40), server productHttp 2, web workspace 29; typecheck 0
  across harness/harness-t3/product-domain/product-store/t3/web; lint 0 errors.
- Honest limitation: effort **behaviour** (cache/session continuity/cost) is not
  measured and no savings are claimed.

## September 25 — framework builder GUI and expected-call preview (item 3/4)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-25-framework-builder-gui.md`.

- Server endpoint `POST /api/product/frameworks/presets` instantiates a preset
  from the operator's exact selectors and returns `expectedModelCalls` plus the
  definition; preset policy stays in `product-domain`. A balanced/full-review
  request without a reviewer selector is refused 400 — never invented.
- New **Frameworks** tab in `/workspace` (`frameworkBuilder.tsx`): preset tier
  with its call budget stated, per-role model selects, preview of resolved
  models and expected calls, save-as-version, and build-for-approval.
- The same tab surfaces **provider diagnostics** (`ProvidersPanel`): live
  status, available model count, disabled state, and the host's actionable
  `detail` (e.g. the exact Codex config line).
- `PlanPreview` states “N agent step(s) will run after approval”.
- Verified: product-domain 92 passed; server productHttp integration 2 passed;
  web workspace/frameworkBuilder/productApi 21 passed; typecheck 0 across
  product-store/t3/web; lint 0 errors.
- Not yet done: **no real-browser verification** (jsdom only), per-role
  reasoning effort/session-reuse/max-turn fields, and broader provider/model
  settings.

## September 25 — affordable framework presets (launch-pack item 3/4, backend)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-25-affordable-presets.md`.

- `buildFrameworkPlan` honors a framework's declared `stages`: a framework with
  no reviewer stage no longer gets a reviewer step or model call. Frameworks
  with no declared stages keep the previous shape.
- `manualParityPreset` (1 dispatched call, `retryLimit: 0`, no reviewer),
  `balancedPreset` (2), `fullReviewPreset` (3), and
  `expectedFrameworkCalls(framework)` in
  `packages/product-domain/src/frameworkPresets.ts`. Presets are ordinary
  `FrameworkDefinition` values with the operator's exact selectors, so they can
  never substitute a model.
- Verified: product-domain `vp test run` 91 passed; typecheck exit 0; lint 0
  errors; fmt clean.
- Not yet done: the `/workspace` framework-builder GUI that offers the tiers,
  per-role effort selection, and the expected-call count in the approval
  preview. Per-role effort/session-reuse/max-turn fields are not on the
  definition yet.

## September 25 — explicit recovery for a held worktree lease (launch-pack item 2)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-25-lease-recovery.md`.

- A run whose provider went silent can be **force-terminated** from the GUI:
  the run reaches `cancelled`/`failed` while its writer lease stays held until
  provider stop is proven. The path
  sends nothing to the provider, requires an explicit reason plus an
  acknowledgement that the provider may still be live, and is auditable
  (`recovery-decision` + `warning` events). Endpoint
  `POST /api/product/runs/:planId/:stepId/force-terminate`.
- Verified: product-store `ProductRun.test.ts` 39 passed (5 new),
  `productHttp.integration.test.ts` 2 passed, web workspace tests 19 passed,
  typecheck exit 0 for product-store/t3/web, lint 0 errors.
- Still open: no live Codex stall reproduction (operator `~/.codex/config.toml`
  or the launch-args override), the `stalled` attention item does not yet
  deep-link to the control, and provider/model settings and the framework
  builder are not yet in `/workspace`.

## September 25 — license and source provenance (launch-pack slice 1)

Uncommitted in `review-workspace-next`. Full detail:
`sessions/2026-09-25-licensing-provenance.md`.

- Mixed licensing is now explicit and machine-checked: T3 Code stays MIT
  (`LICENSE`, verbatim), the fork-original work is Apache-2.0 (`LICENSE-APACHE`,
  `NOTICE`, and `license: Apache-2.0` on the four new packages), and
  `THIRD_PARTY_NOTICES.md` inventories every component.
- `scripts/check-licenses.mjs` (`pnpm licenses:check`) enumerates the production
  dependency graph and fails on unapproved or unknown licenses. Result on
  2026-09-25: 1272 dependencies — 1263 allowed, 8 reviewed with LGPL/MPL
  obligations, 1 unresolved.
- The single unresolved item is `@anthropic-ai/claude-agent-sdk`, a proprietary
  production dependency of `apps/server` inherited from upstream T3. The release
  gate is red on it pending an owner decision. See `docs/internals/licensing.md`.
- Fork delta from the upstream baseline (`8b2838e0e`): 138 files, 21 modified,
  0 deleted. No new project was imported.

## September 17 — review-surface correctness, Codex diagnosis, security and schema gates

Commits in `review-workspace-next`, in order. Full detail:
`sessions/2026-09-17-review-surface-security-gates.md`.

- **`d1487d849` — one merge-readiness truth, and the review surface is mounted.**
  `reviewDetail` previously computed a weaker verdict than `canAccept`: it only
  looked for a check result explicitly marked `failed` and ignored evidence
  staleness, run state, and required checks that never ran, so the surface could
  offer an acceptance the gate would refuse. Both now come from one
  `readinessReasons` computation and are asserted equal by test. The review
  payload also carries the step's `requiredCheckIds` and current per-file
  working-tree status.
  On the web side the review-detail panel existed but **was never mounted**, and
  an older panel of the same exported name shadowed it. The real panel is now
  the single review surface in the Verify tab, driven by `useReviewDetail` over
  the selected run; the duplicate is gone. Required/advisory now follows the
  step contract rather than a global definition flag, a required check with no
  result reads `not run`, rejection is no longer disabled when the change is not
  merge ready, "Re-verify" re-runs verification against Git, and the file list
  has working-tree status, filtering, arrow-key navigation, and per-row
  accessible names.
- **`9d2095a1a` — the recorded Codex `thread/start` schema mismatch does not
  exist.** Probing the installed `codex app-server` (codex-cli 0.125.0) with the
  exact params the product builds returns a valid reply that decodes into the
  runtime's metadata. The real failure is the host's `~/.codex/config.toml:8`
  (`service_tier = "default"`, which 0.125.0 rejects); the app-server then
  refuses every thread operation with `-32600 failed to load configuration`.
  Supplying a valid `service_tier` made the same request succeed. The config
  file was not modified — it is the developer's environment. `openCodexThread`
  now reports what happened, that no model was contacted, and the exact position
  and reason to correct.
- **`2d35bfed7` — a product database written by a newer build is refused.** The
  migrator only applies migrations it is missing, so an older build opening a
  newer database proceeded silently against a schema it does not understand.
  Opening now fails closed naming the offending migration ids.
- **`f1c66d925` — non-loopback bind refused; auth coverage gated.** `host` came
  from flags/env/bootstrap unvalidated, so a non-loopback value would serve
  approvals, dispatch, worktree writes, and human acceptance on a reachable
  interface. The product surface now refuses to start and names the configured
  host; a wildcard bind counts as reachable. Scoped to the product surface, so
  the T3 foundation's own remote capabilities are untouched. A separate test
  walks the declared API and asserts all 46 endpoints — and all state-changing
  endpoints — carry `EnvironmentAuthenticatedAuth`.

- **`a3d24a76d` / `504776221` — the workspace had never been loaded in a real
  browser, and four defects were hiding there.** `/workspace` did not render at
  all (a type re-exported in a value position throws at runtime). The workspace
  polled a hardcoded `project-1` that cannot exist, 404ing every 4 s. The
  identity frame named a different run than the evidence beneath it. And every
  void-returning endpoint — approval, acceptance, cancel, recovery decisions,
  question/permission answers, reviewed markers, worktree archive/restore —
  threw *after* succeeding, because the client treated an empty successful body
  as a failure. Also: verification refusals returned 500 instead of 400/404, the
  Verify tab could not open a completed or failed run, and the selected file's
  diff was never fetched until clicked.

### Verified in a real browser on 2026-09-17

Against a purpose-built scratch repository, an isolated `--home-dir`, and real
Git evidence:

- The review surface renders summary, merge readiness with concrete reasons,
  changed files with working-tree status and filtering, one-file-at-a-time diff
  with an explicit full-diff view, checks, findings, activity, and acceptance
  history — at 900px and desktop width with no horizontal scroll.
- `reviewDetail.mergeReadiness.reasons` equals `acceptanceGate.reasons`, before
  and after evidence went stale.
- Editing a reviewed file reset its hash-bound marker automatically.
- Diff traversal and out-of-change-set paths refused with 400; no content leaked.
- Accept disabled with an accessible reason; Reject and Re-verify stay enabled.
- Approval fails closed without the server-computed plan fingerprint; the
  browser never computes it.
- Projects, runs, and evidence survived a server restart.
- The server binds `127.0.0.1` only.

- **`bbfe184af` — both performance risks closed, measured against real
  repositories.** `projectOverview` over 21 worktrees and 20 work units went
  6992 ms → **2859 ms**; `verifyRun` over a 500-file change set went 23495 ms →
  **1001 ms** and `reviewDetail` 23027 ms → **1056 ms**. Worktree inspection and
  staleness now run concurrently and are computed once per worktree, and
  `changedFileIdentities` takes the whole change set from one `git diff HEAD`
  instead of a process per file. Both budgets are committed as benchmarks.
- **`2a79b0343` / `95c271e4a` — trusted-check gating could not actually be
  used.** `PlanStepWire` carried no check contract, so a plan saved through the
  product's own API had `requiredChecks` silently stripped and acceptance gated
  on nothing. Advisory checks did not exist at all: only the required list was
  ever executed, so the review surface's Advisory section could never populate.
  Both fixed, and a wire round-trip guard then caught a second instance of the
  same class (`timedOut`/`durationMs` dropped from check results). A check's
  captured `stdout`/`stderr` stay off the wire deliberately, now asserted.

- **`6332ad3cc` — a silent run was invisible.** A dispatched run whose provider
  stops reporting stayed `running` indefinitely with no terminal transition, no
  error, and no attention item, so a stuck run looked exactly like a working
  one. Reproduced on two independent server instances. The run state stays
  `running` deliberately — the product cannot prove the agent stopped — but the
  overview now reports a `stalled` attention item with how long it has been
  silent and that cancelling is available.
- **The documented local-beta path is proven end to end**: `serve` on a fresh
  `--base-dir` (loopback only), `pair`, the OAuth token exchange, `project add`,
  the authenticated product API, and project/plan/run/evidence surviving a
  restart onto a different port. Codex reports `ready` with 5 models when
  started with `T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"`.

### Still unproven after this session

The real multi-agent pipeline (one approval → two implementers in separate
worktrees → dependent reviewer → trusted checks → restart → human acceptance)
was **not** exercised: Codex is blocked by the operator's own
`~/.codex/config.toml:8`, Claude hit a ~13-day usage limit mid-run, and the
OpenCode server is not running. Trusted checks were never run against real
evidence, and no run reached `completed` with current evidence, so a genuine human
acceptance was never performed. Trusted checks are covered against real
processes at the service level but have not run in a browser session, a
500-file change set has not been rendered in a browser, and clean local-beta
packaging startup was not re-verified.

## September 13 (evening) — adaptive workspace integration and review-detail backend

Commits in `review-workspace-next`, in order:

- **`d032a0616` — framework-to-plan HTTP construction.** `POST
  /api/product/frameworks/:frameworkId/build` turns the latest framework
  version plus the live catalogue into an approval-gated draft plan (implementer
  writer steps with isolated or shared worktrees and a reviewer dependent on
  them), saves it, and returns it with its server-computed fingerprint. This is
  the construction path the real fan-out scenario and the framework-builder
  surface use. Tests cover the build over HTTP, the 64-char fingerprint, and a
  missing model stopping the build (no silent substitution).
- **`cbb91aa5a` — unique isolated branches/worktrees per step.** `harness-t3`
  `createWorktree` now creates the branch (newRefName) from HEAD instead of
  passing an unborn ref, and the run's isolated-worktree resolution passes a
  unique, ref-safe branch per step (`<planId>-<stepId>`), so parallel
  implementers never collide on a branch or worktree path.
- **`121daed6b` — reconciliation regression tests** independently verifying the
  two commits above: deterministic ref-safe per-step branches, a
  worktree-creation failure holding no writer lease and never contacting the
  provider, real-git proof that `git worktree add -b` refuses to overwrite an
  existing branch, porcelain parsing, and the framework-plan build over HTTP.
  The fake harness gains a `failCreateWorktree` injection; `HarnessError`
  gains a `worktree-creation-failed` kind.
- **`deee883af` — review-detail backend.** The authenticated review surface for
  a run: `GET /api/product/runs/:planId/:stepId/review` returns the latest
  evidence, per-file reviewed state (current/stale), and a merge-readiness
  verdict (conflicts, failed required checks, unresolved blocking findings);
  `POST .../diff { path }` serves one file's unified diff and refuses any path
  outside the verified change set (traversal-proof), with untracked files as a
  new-file diff; `POST .../files/reviewed { path, reviewed }` marks a file as
  reviewed bound to the current patch hash (migration 10 `review_reviewed_files`)
  and reconciles on re-verification — a marker whose patch changed, or that left
  the change set, is reset. Tests cover diff path-escape refusal and
  reviewed-marker reset/re-stick/unmark.
- **`322cfe758` — adaptive workspace integration (Slice 1).** The adaptive
  workspace V2 module was cherry-picked onto `codex/t3-foundation` (four commits
  `d76e1b4fe` → `74a61c1a7`, new files only; the isolated adaptive worktree is
  preserved at `74a61c1a7`). The fail-closed `factsAdapter` stub is replaced by
  a real mapping from the authenticated product wire types into
  `AdaptiveWorkspaceFacts`; the recipe and policy engine stay wire-type free.
  `AdaptiveWorkspaceSurface` is mounted as the principal `/workspace` surface
  with adaptive/standard modes, resettable overrides, a fixed safety frame
  (identity, authoritative status, verified-evidence vs agent-claim separation,
  required next action, screen-reader live status) and submission-guarded
  approval/cancel/recovery/verify/acceptance callbacks. Awaiting-approval
  attention items now carry a **server-computed plan fingerprint** so the
  operator approves the exact plan they reviewed. Panels are extracted into
  `workspacePanels.tsx`; the page stays composition. Baseline adaptive tests
  remain at 60/60; web workspace suite 11/11.

## T3 successor continuation

New product development now targets `C:\Users\madha\projects\review-workspace-next`
on `codex/t3-foundation`. The original implementation below is historical and
remains preserved at `07e3c3f`; its backup is
`C:\Users\madha\projects\backups\review-workspace-20260907.bundle`.
The successor has the T3 foundation, the provider-neutral harness boundary,
durable product storage, production dispatch, a model-driven coordinator, a
background event consumer, a verification service, a custom `/workspace`
interface, and a **durable approved-pipeline scheduler** (Checkpoint 2). The
**real-provider vertical slice (Checkpoint 1) is COMPLETE via OpenCode**:
a real opencode agent produced a coordinator proposal, the approved plan was
dispatched, edit permissions were answered, and the provider's git change was
verified and accepted end-to-end through the product path. The UI is a
functional prototype. Do not describe it as a shipped cockpit or a completed
migration.

## September 13 — Phase 1: deterministic failed-dispatch recovery and env-only credentials

Commit `b0f071c80` in `review-workspace-next`. Phase 1 removes the
launch-blocking failure modes:
- **No run is ever stranded in `dispatching`.** A known pre-delivery failure —
  session creation failure (window 1), failure after session creation but
  before delivery (window 2), or a confirmed message rejection — now
  transitions the run to a durable terminal **failed** state, marks the
  dispatch outcome, and **releases the writer lease**. This applies both on
  uninterrupted `startRun` and after restart (window 1/2 retry reaches the
  same decision). No path requires manual SQLite edits.
- **Ambiguous delivery is never resent.** When the product cannot prove
  delivery (window 3), the run enters `needs-recovery-decision` and keeps the
  lease. A new `POST /api/product/runs/:planId/:stepId/recovery` endpoint
  (`{decision: resume|fail|complete|cancel, reason}`) lets the operator confirm
  delivery (resume, records message-accepted and continues the same session) or
  terminate the run; every decision is persisted as a `recovery-decision`
  event with the reason and is visible through the API and the `/workspace` UI
  (a dedicated recovery-decision block in the run panel).
- **Tests for every delivery window.** 32 `ProductRun` unit tests plus a
  product-HTTP integration test: pre-delivery failure durability + lease
  release, confirmed-rejection terminal failure, ambiguous → recovery +
  lease-held, recovery decisions (resume/fail and refused-when-not-pending),
  provider-session-disappearance → recovery, and a fresh-store restart that
  resolves a stranded dispatch to the same terminal failure with duplicate-send
  assertions.
- **OpenCode credentials moved out of settings and rotated.** The external
  opencode server password is loaded from the `OPENCODE_SERVER_PASSWORD`
  environment variable (a local secret file outside the repo; the settings
  field is only a legacy fallback). The previous credential is invalidated.
  `redactSensitiveText` scrubs authorization headers, bearer tokens, and
  password-like values from provider diagnostics. Regression tests prove
  framework exports, normalized events (including `recovery-decision`),
  provider payloads, and diagnostics carry no credentials.
- **Test results.** product-store + product-domain + harness + harness-t3 +
  server product integration + credential redaction + web workspace: 154
  passed, 1 skipped. One unrelated pre-existing orchestration checkpoint-revert
  integration test (`orchestrationEngine.integration.test.ts`) times out on
  this machine both with and without the Phase-1 changes (git-ref trimming on
  Windows); it is not a regression.
- **Environment note.** Processes launched from a terminal session are killed
  when that session ends, so a full real-server verification (external opencode
  server + T3 server + probe) must run in a single shell invocation. Verified
  in one invocation: rotated password accepted, old password rejected, and
  `opencode status=ready` through the product providers API with the env-loaded
  credential.

## September 13 — Phase 2 (backend): project-first review surface

Commit `216fa3f20` in `review-workspace-next`. A new `ProjectReview` service
(server-owned, over the harness + durable store) gives `/workspace` a
project-first surface:

- **Worktrees + live Git state.** For a registered project it lists the
  repository's worktrees (native `git worktree list --porcelain`) with current
  branch, short HEAD, dirty count, and ahead/behind (native git, `shell:
  false`). Paths are canonicalized (forward slashes) so comparisons are
  Windows-safe.
- **Runs linked to each worktree** with evidence staleness (latest evidence
  fingerprint vs the current Git fingerprint) and acceptance outcomes.
- **Attention items** derived per run/plan: awaiting-approval, blocked-on-
  question/permission, needs-recovery-decision, failed, stale-evidence,
  completed-but-unaccepted, and awaiting-approval plans.
- **Archive/restore** are persisted read-and-restore flags (migration 9,
  `review_archived_worktrees`) that never delete, reset, clean, or overwrite a
  worktree. Archive validates the worktree belongs to the project's repository.

HTTP: `GET /api/product/projects/:projectId/overview`,
`POST .../worktrees/archive` and `.../worktrees/restore`, all authenticated.
Tests: 3 ProjectReview integration tests over a real temp Git repo + worktree
(list/state/linkage/attention, archive/restore never-touch-disk, blocked +
awaiting-approval attention), plus route-layer smoke assertions in the product
HTTP integration test. Focused suites green; the interface integration (Phase 2
UI / Phase 3) is next.

The **interface integration** followed in commit `e89dc1bd1`: a **Projects tab**
in `/workspace` gives project-first navigation — a project rail (workspace root
+ id) and, for the selected project, a review surface built on the overview API:
attention items with clear next-action labels, worktrees with live Git state
(branch, short HEAD, dirty count, ahead/behind, archived flag), runs with
evidence-staleness and acceptance badges, and an Archive/Restore flag toggle
that never deletes or cleans a worktree. Three `ProjectsPanel` tests cover the
rail, git-state badges, attention, archive labeling, and the empty state. This
completes the Phase 2 backend + interface integration at the current prototype
level; per-file diff and merge-readiness surfaces remain on the Phase 3 list.

The September 12 session progressed Checkpoints 1 through 4 and cleared the
live-provider block:

- **Checkpoint 1 (real-provider vertical slice) is COMPLETE via OpenCode.**
  The earlier provider blocks were worked around and fixed. Codex turns still
  fail on an upstream T3↔codex `thread/start` schema mismatch (fork
  incompatibility, not a product defect). Claude was session-limited. **OpenCode
  was enabled in T3** against a **persistent external opencode server** on
  127.0.0.1:41902 (schtasks task `t3-oc-server`; Basic auth
  `opencode:<password>`). The external-server password is **rotated and loaded
  from the `OPENCODE_SERVER_PASSWORD` environment variable** (a local secret
  file outside the repo, never in settings.json, context, logs, or exports; see
  the Phase-1 entry below). The root cause of the implementer stall was found:
  T3 spawns a per-session opencode server bound to the session scope that dies,
  and coordinator-proposed plan step targets lacked `projectId`, so
  `harness.createSession` failed with `invalid-input` and the durable-dispatch
  path left the run stuck in `dispatching` with a held lease. Fixed in commit
  `27ac8f894`: `proposalToStructuredPlan` now pins the conversation's
  `projectId` on every step target (matching the framework-routing path). The
  full slice then completed: real opencode coordinator proposal
  (`plan-conv-oc4-20260911193532-1`) → approved by fingerprint → implementer
  dispatched on `fireworks-ai/accounts/fireworks/models/deepseek-v4p1-flash` →
  edit permissions answered (`acceptForSession`) → provider edited `main.py`
  (`multiply`) + `README.md` → run `completed` → verify fingerprint
  `9a6ce27a…ee8f1` over `README.md,main.py` → acceptance gate allowed →
  acceptance recorded. The self-contained slice script `run-slice-opencode.ps1`
  now auto-answers run permission requests.
- **Phase 1 (recovery + credentials) is COMPLETE** (commit `b0f071c80`). See the
  September 13 entry below for the deterministic failed-dispatch recovery model
  and the env-only opencode credential handling.
- **Checkpoint 2 (automatic approved pipeline execution) is complete.**
  A `PipelineScheduler` + daemon dispatches every dependency-free step on
  approval, starts dependents only after prerequisites complete, runs
  independent steps concurrently in separate worktrees, records a dispatch
  failure as a failed step so downstream is blocked, persists the plan-level
  pipeline lifecycle (migration 5), survives restart without losing/repeating a
  step, waits on question/permission gates, cancels without claiming rollback,
  and never creates human acceptance (commit `14f08f447`). Endpoints:
  `POST /api/product/plans/:planId/start`, `GET .../pipeline`, `POST
  .../cancel`; `saveApproval` auto-starts the pipeline. Six scheduler unit
  tests + a full HTTP integration test prove fan-out, dependency waiting,
  failed-dependency blocking, restart safety, cancellation, and one-approval
  launch.
- **Checkpoint 3 (versioned frameworks) is complete.** `FrameworkDefinition`
  (product-domain) pins exact or capability-based model selectors for planner,
  prompter, implementers, reviewer plus stages, worktree strategy, permissions,
  approval gates, trusted checks, question routing, retry/timeout, correction
  routing, and fallback. `buildFrameworkPlan` turns a framework into an
  approval-gated draft plan against the live catalogue; missing/unavailable
  models stop at plan preview (no silent substitution); single-shared
  frameworks route every writer to one worktree. Durable store migration 6
  (`review_frameworks` keyed by framework_id+version; re-writing a version is
  refused). HTTP: `POST/GET /api/product/frameworks`,
  `GET /api/product/frameworks/:id`. Definitions carry no credentials by
  construction (commit `5c367f7ee`).
- **Checkpoint 4 (questions + correction loop) is complete at the backend.**
  Multi-question provider requests now preserve every native question id and
  options in the normalized question event; answers return per question id to
  the native callback (no more single generic answer; the original task is
  never resent). `POST .../runs/:planId/:stepId/correction` creates an
  explicitly linked draft correction plan reusing the exact registered
  worktree (`parentRunId`/`parentStepId`) and links the addressed findings, so
  a corrected blocking finding no longer blocks acceptance; after the
  correction run changes the worktree, prior Git/check evidence is stale and
  must be regenerated; reviewer text never clears evidence or accepts (commit
  `c6497daaf`).
- **Checkpoint 8 packaging doc is written.** `docs/internals/
  review-workspace-local-beta.md` covers prerequisites, provider auth
  diagnostics, data-directory behaviour, migrations, startup/shutdown/restart/
  recovery, known limitations, MIT attribution, and a release checklist. Live
  checks recorded: loopback-only bind (127.0.0.1), unauthenticated product API
  refused (401), shell response ~18 ms (commit `e99e8f0d8`).
- **UI and project-first additions (evening).** `/workspace` guards on auth
  (`b908ae380`), surfaces every native question, shows a live pipeline panel
  with resume/cancel in place of per-step start buttons (`4bcf0e02e`), and now
  lists authenticated projects and selects the project from the live catalogue
  (`559a436ce`). Web 4214/4214, server 11/11.

The September 12 **independent audit** (Checkpoint 0) independently verified
the claimed implementation and ran the existing focused tests before any
extension. All audit claims passed; three material defects in the durable
product store were confirmed and fixed in commit `79a76df55`: (1) latest
evidence could resolve to a stale capture when `captured_at` tied
(`loadEvidenceByRun` now orders by insertion `rowid`, fixing a reproduced
acceptance-gate failure on legitimate re-verify); (2) the writer-lease
pre-check/insert race surfaced a generic store error instead of the typed
`writer-held` (unique-violation retry added); (3) `savePlan` could overwrite
an approved plan at rest (now refused; a stale-approval test now simulates a
mismatched approval fingerprint). The Codex config problem (`service_tier =
"default"`) is confirmed still present; T3's `T3CODE_CODEX_LAUNCH_ARGS` / codex
`launchArgs` allow the `-c service_tier="fast"` override per launch without
touching the operator's config. Claude Code 2.1.263 and opencode 1.18.29 are
installed alternatives. See `sessions/2026-09-12-independent-audit.md`.

The September 11/12 slice adds the **model-driven coordinator, background run
processing, verification with acceptance gates, and a custom Review Workspace
interface**. The deterministic parser is no longer the production coordinator:
`Coordinator` (product-store) runs through the harness with the exact
user-selected provider/model, produces a versioned structured proposal parsed
deterministically (self-approval, raw-command, and prompt-injection attempts
rejected), and converts it into an approval-gated draft plan with the durable
conversation stored separately from the immutable approved plan.
`RunEventConsumer` advances runs from the harness event stream without UI
refreshes (idempotent, restart-resuming, lease-releasing on every terminal
path). The host `Verification` service records git evidence, diff fingerprints,
conflicts, and trusted-check results (safe process handling), and gates human
acceptance on terminal completion, current evidence, passed required checks,
and no unresolved conflicts or blocking findings. A `/workspace` route in
`apps/web` provides Command, Plan, Run, and Verify surfaces. Deterministic
integration tests prove the full stack over the real engine, SQLite, a real Git
worktree, the harness boundary, and authenticated HTTP with a scripted
provider. The live-provider criterion remains blocked by the machine's
`~/.codex/config.toml`. See
`sessions/2026-09-11-coordinator-workspace.md`. Remaining in the active plan:
independent review, then a live vertical slice, then multi-provider work.

The September 11 (second) slice adds the **provider-neutral harness boundary**
and **production dispatch execution**. Two new packages — `@review-workspace-next/
harness` (the provider-neutral contract, zero T3 imports) and
`@review-workspace-next/harness-t3` (the T3 implementation translating T3
services/contracts onto the contract) — make the product depend on a harness
contract instead of T3 orchestration types; `product-domain` imports its
catalogue from the harness and still has no T3 imports. `ProductRun` is the
production execution service: validated stored approved plan → server-derived
catalogue/dependency checks → durable writer lease → durable dispatch intent →
harness session → exact approved message with a stable operation id →
normalized events → ten-state run machine → terminal outcome and lease release,
with atomic approval writes and restart-window reconciliation that never
resends a delivered turn. The authenticated HTTP surface gains run endpoints,
and an integration test runs the full path over T3's real engine, SQLite, a
real Git worktree, the harness boundary, and HTTP with a scripted provider,
proving exactly one provider turn. The live-provider criterion remains blocked
by the machine's `~/.codex/config.toml`. See
`sessions/2026-09-11-harness-dispatch.md`. Remaining in the active plan: the
operator UI, then a live vertical slice, then independent review.

The September 11 slice composes that durable store into the running server and
exposes the plan/approval/dispatch flow through a real HTTP surface:
`packages/product-store/src/http.ts` defines the wire contract (`ProductHttpApi`,
13 endpoints under `/api/product/*`, all gated by `EnvironmentAuthenticatedAuth`)
and typed product HTTP errors; `apps/server/src/product/http.ts` implements the
handlers against the store with the host's orchestration scopes; and
`apps/server/src/server.ts` wires the product branch into `makeRoutesLayer`
(requirement-self-contained via `PersistenceLayerLive`, so no leak into the CLI
command tree). An end-to-end HTTP integration test proves save plan → approve →
prepare dispatch → duplicate-409 → reconcile over a real ephemeral server. The
`saveApproval` handler transitions the stored plan through the domain state
machine (`applyApproval`, new, with tests) so dispatch validates the embedded
approval. See `sessions/2026-09-11-product-http-surface.md`. Remaining in the
active plan: the operator UI, then a live vertical slice, then independent
review.

The September 10 slice adds the **durable product store** as a new package
`@review-workspace-next/product-store` composed into the T3 host: plans,
approvals, check definitions, evidence, human acceptances, canonical-path
worktree leases, and dispatch records all persist in the host's SQLite via the
store's own migration table (`review_migrations`). Dispatch validates the
stored approved plan, holds a durable writer lease, pins the exact
provider/model, and records the dispatch so replay and duplicate-command
behavior are provable. See `sessions/2026-09-10-durable-host.md` and `NEXT.md`.

The September 8 slice adds actual trusted-check process execution and binds
results to their approved definition as well as their diff. The integration
test now executes a Git check instead of constructing a passing result.
Durable host integration, a plan/review UI, and a live provider run through that
UI remain required. See `sessions/2026-09-08-t3-verification.md` and `NEXT.md`.

The product pivoted to a **multi-agent command center** on 2026-09-01. The
architecture is frozen by `LAUNCH_CONTRACT.md` (pivot freeze), the control
design is in `CONDUCTOR.md`, and the reasoning is in `DECISIONS.md`.

**Everything below is the review half, and all of it still works.** It is now
the verification side of a two-half product rather than the whole of it. The
control half — conductor schema, core, adapters, command interface — is
**designed and frozen, and seven slices are implemented**: the
`@review-workspace/conductor-schema` package exists at `0.2.0` with its types,
JSON Schema, and contract tests; `@review-workspace/conductor-core` (0.1.0)
defines the `AgentAdapter` contract, the scripted `FakeAdapter`, the
SQLite-backed `ConductorStore`, the policy engine, the **controller**, and a
**twelve-point provider contract** checklist; the host composes
`ConductorService` behind `--conductor` and can wire the real Codex provider
(`--codex`); the web application has an **operator cockpit** plus the review
half as its Verify surface; `@review-workspace/codex-adapter` drives the
official `codex app-server`; and `@review-workspace/claude-adapter` +
`@review-workspace/opencode-adapter` are **contract-complete adapters proven
by protocol simulation** (their real backends are blocked on this machine —
documented). **The provider-diversity slice is the seventh slice; the beta
gate report is in `context/BETA_GATE.md`, and the canonical real-run record is
`docs/dogfood-ledger.json`**, machine-derived by `scripts/dogfood-matrix.mjs`:
30 real provider runs across Codex/OpenCode/Claude recorded on 2026-09-06 (see
the provider-diversity handoff). The pre-upgrade 7-run Codex record was
superseded by this JSON ledger.
cell, which the ledger records as unverified because no raw output was
retained).

The pre-pivot product is preserved at tag `pre-pivot-checkpoint` (`29ca8d1`) and
remains independently buildable.

Published at `https://github.com/Mvkd108/review-workspace`. The GitHub prerelease
`v0.4.0-beta.0` is the last published artifact; nothing is on npm, and the
`@review-workspace` scope is still unreserved.

## Working behavior

- Apache-2.0 pnpm/TypeScript workspace with public schema, adapter API, Node
  daemon/CLI, React desktop application, OpenAPI document, and JSON Schema.
- Unmanaged worktree registration for Codex, Claude Code, Cursor, or other tools.
- Native Git inspection for branch/base identity, dirty state, committed and
  untracked changes, ahead/behind counts, diffs, fingerprints, and non-mutating
  merge-tree conflict checks.
- Deterministic reason-first risk ranking. The internal numeric score is never
  rendered by the web application.
- Host-owned SQLite gate definitions, structured `shell: false` execution,
  environment allowlisting, output limits, timeouts, definition hashing, exact
  diff fingerprint binding, stale-result detection, and unchanged-result reuse.
- `.review-workspace-gates.json` is read only as a hash-stamped proposal. A user
  must explicitly approve it before the host persists or executes the gate.
- Ranked queue, evidence panels, unified diff, reviewed-file tracking, trusted
  gate management and logs, ordered SSE snapshots, and watched reconciliation.
- The HTTP server starts before the first Git pass, so the shell is available
  almost immediately; reconciliation runs in the background and publishes
  ordered partial snapshots as each work unit completes.
- Filesystem changes reinspect only the affected worktree, coalesced and
  debounced by path. Git inspection is bounded to four concurrent processes.
  Agent activity re-derives on a periodic timer from cached Git evidence, so
  `working` decays to `stalled` without reinspecting every worktree.
- Snapshots expose `status` (`fresh`/`inspecting`/`stale`) plus `inspectedAt`
  and `staleReason`. A change awaiting reinspection, a degraded watch path, or
  a failed inspection marks the workspace `stale` so readiness is never
  presented as current on stale evidence. Degraded watch paths fall back to
  periodic Git polling.
- Review detail has five tabs — Summary, Files, Diff, Checks, Activity — with a
  fixed header and tab bar while the content region scrolls independently.
- The Files tab paginates large change sets (100 per page) and filters by
  reviewed status, file status, directory, and risk surface. The Diff tab shows
  one file at a time with previous/next navigation and an explicit Unified diff
  secondary view; per-file diffs are loaded on demand through
  `GET /work-units/{id}/diff?file=<path>`, which refuses anything outside the
  change set, so traversal is impossible and no Git operation mutates the repo.
- A reviewed marker is valid only while the patch it reviewed is unchanged: the
  host hashes each changed file during inspection and resets the marker when the
  content changes or the file leaves the change set.
- The web app is decomposed into feature directories under `apps/web/src/features`
  (workspace-queue, review, gates, activity, registration) with shared components
  under `components/`, a fixture registry under `fixtures/`, and styles split
  into tokens, layout, shared components, and per-feature stylesheets. `App.tsx`
  is primarily composition and data connection; the api is injectable through
  `ApiContext` so fixtures and tests substitute a stub.
- A fixture-driven development page (`?harness` URL) serves contract-state
  snapshots through an in-memory api, code-split out of the main bundle.
- React component tests run in jsdom with Testing Library, covering render,
  error, loading, selection, tabs, the registration dialog, and fixture
  integrity.
- The queue is attention-first: compact rows grouped by repository, five views
  with live counts (Needs attention, In progress, Ready, All active, Archived),
  keyboard search across task/branch/repo/agent/file paths, and one primary state
  plus one recommended next action per row. Archived work is hidden by default,
  never deleted, and browsable through `GET /api/v1/work-units/archived`, which
  builds lightweight views without Git inspection. Archive, restore, bulk archive,
  and an explicit Unregister (files untouched) are available from the queue and
  the detail pane. First-run onboarding and per-view empty states guide a fresh
  workspace.
- The trusted-check experience is guided and evidence-backed: per-repository setup
  with a pre-approval preview of the exact command, directory, timeout, and
  requirement; repository proposals are promoted but inert until approval and
  never auto-run; "Run required checks" runs each approved required gate in order;
  check results render five visually distinct states (missing, running, passed,
  failed, stale) with a controlled output drawer; and a blocked merge readiness
  always states the next required action. Merge ready is shown only from the host's
  readiness verdict, which requires Git and every required current check to agree;
  internal numeric risk scores never reach the UI.
- CLI refuses `--lan`; LAN access remains closed until Phase 0b security exists.
- CLI accepts pnpm's standalone `--` argument separator, so the documented
  root-level start command forwards host options correctly.
- Storage defaults to the OS application-data directory. A relative `--data-dir`
  resolves against the directory pnpm was invoked from (`INIT_CWD`), so the root
  `pnpm start -- --data-dir .review-workspace` command lands in the repository
  root rather than `apps/host`.
- The SQLite database carries an explicit schema version (`PRAGMA user_version`)
  with ordered migrations. A legacy 0.2.0 database upgrades in place without
  losing registrations, gates, runs, or reviewed state.
- Host-owned storage is refused inside an observed worktree, both when a
  registration would enclose the data directory and when the data directory is
  moved into an already-registered worktree. Paths are canonicalised through the
  native `realpath` before any containment or identity comparison, so a Windows
  8.3 short alias or a symlinked path cannot make the same directory compare
  unequal to itself. Before this, that guard could fail open and one repository
  could take two `repositoryId` values, orphaning its approved gates.
- Work units persist operator-controlled visibility (`active`/`archived`).
  Archive and unarchive hide or restore a registration without touching the
  worktree; bulk archive and a lightweight `GET /api/v1/work-units/archived`
  view complete the read surface.
- Read-only agent channel. Codex and Claude Code transcripts are discovered under
  `~/.codex/sessions` and `~/.claude/projects`, bound to a worktree by the `cwd`
  each session reports, and reduced to `working`, `stalled`, `idle`, or
  `unknown`. Only the file tail is read, results are cached by mtime, and the
  state is re-derived every pass so `working` decays to `stalled` on time alone.
  Privacy boundary (M7): sessions expose no message content, tool output, or raw
  transcript path — `sourcePath` was removed from the public `AgentSession` (a
  breaking schema change to `0.4.0-beta.0`), and a changed or unrecognized
  transcript format degrades to `unknown` rather than a guess.
- Agent activity is advisory and legible (M7). The web UI renders all four states
  as distinct pills, including a muted `no signal` pill instead of hiding the
  unknown state; `idle` is worded as a turn that *ended*, never as finished or
  correct; and the activity panel carries a standing note that a transcript only
  reports what the agent says it did, never affects merge readiness, and that
  Cursor is not observed because it does not write transcript files. The web
  shows only a bounded session id, never a transcript path. Codex and Claude Code
  reader fixtures cover realistic full turns, aborts, tool output, and unreadable
  formats.
- A worktree whose agent is mid-turn drops to the bottom of the queue; one whose
  agent stopped mid-turn is raised. Activity never affects merge readiness.
- The watcher survives an unreadable path instead of taking the host down.
- Open-source project surface: README covering both channels, a security policy
  with a threat model, contributing guide, code of conduct, changelog, issue and
  pull request templates, and CI running typecheck, tests, build, a packed-build
  smoke test, and the strict context check on Linux and Windows.
- `--version` and full `--help` on the CLI, both of which run without opening a
  database; the smoke test asserts this by pointing `--data-dir` at an empty
  directory and confirming no database file appears.
- Integration and negative-security suites (M8). End-to-end HTTP scenarios cover
  a clean first run, registration, archive/restore, gate-proposal approval,
  check execution and failure, stale results after an edit, reviewed-file
  invalidation, SSE streaming with disconnect and reconnect, an unavailable
  worktree, database migration plus restart, and a 500-file review. Negative
  tests cover CORS loopback-only enforcement, static and API path traversal,
  never-running unapproved commands, transcript leakage through the snapshot
  API, unsafe data locations, and the one-megabyte request cap.
- Accessibility and keyboard flow (M8). The web app is scanned with axe across
  key fixtures (color-contrast and layout rules are disabled under jsdom); the
  dialog manages focus — it traps Tab, closes on Escape, and returns focus to
  the trigger. Keyboard-flow tests drive search, queue rows, views, detail tabs,
  bulk-archive checkboxes, and the dialog entirely by keyboard.
- Release hardening (M8): the host builds with `tsconfig.build.json` (test files
  excluded) after wiping `dist`, and `copy-assets.mjs` clears the web bundle
  before copying, so a packed tarball contains only the CLI, its assets, and the
  schema documents — verified by `pnpm pack --dry-run` in the smoke test.

## Verification evidence

- TypeScript checks pass for the schema, adapter API, host, and web app.
- One hundred and seven host tests pass, covering CLI argument forwarding, risk
  evidence, exact gate binding, native Git inspection, clean-branch merge
  checks, unchanged gate reuse, stale invalidation, untrusted repo gate
  proposals, the store migration, the work-unit archive API including the
  archived listing endpoint, incremental reconciliation, the per-file diff
  endpoint with path-traversal refusals, reviewed markers that reset when a
  patch changes or a file leaves the change set, fourteen agent activity cases,
  the eleven end-to-end integration scenarios, nine negative-security
  scenarios, and the **operator cockpit loop** (controller plan endpoints,
  approval-before-dispatch, two dependent steps completing with Verify
  registration and linkage, human acceptance, correction runs, restart
  recovery) plus the **manual acceptance scenario** end to end over real Git
  worktrees.
- Observed live against eighteen registered worktrees: the workspace correctly
  reported the Claude Code session editing it as `working` with an open turn,
  demoted it to the lowest queue tier, and raised the matching attention item.
- Registering the worktree that previously killed the daemon now logs
  `Watch degraded to polling for one path` and the host keeps serving.
- The schema/OpenAPI version contract test passes.
- The production web build succeeds.
- A compiled-daemon smoke test returns HTTP 200 for the app, workspace API,
  JSON Schema, and OpenAPI document.
- Browser QA with a temporary real Git repository verified ranked evidence,
  corrected checkbox sizing, unified diff rendering, gate approval/execution,
  reviewed-file persistence, and live updates. Temporary QA data was removed.
- Strict context validation passes.
- Windows integration-test cleanup guarantees service shutdown, retries removal
  of temporarily locked SQLite directories, and uses a 15-second timeout.
- One hundred and thirty-three web tests pass, covering empty, healthy, blocked,
  working/stalled agent, no-signal, archived, unavailable, 500-file, all four
  check-state fixtures, pending proposals, running checks, the 19-unit
  multi-repository dataset, plus global error, loading, queue selection, view
  filtering and grouping, search, per-view counts, archive/restore/bulk archive,
  diff-tab switching, the registration dialog, queueMeta derivations, the four
  distinct agent state labels, the advisory and Cursor copy, the agent-privacy
  guarantee, trusted-check setup and preview, inert proposals,
  run-required-checks order, the five distinct check states, the output drawer,
  blocked-readiness next actions, evidence-gated "Merge ready", the fixture
  harness, axe scans with no critical or serious violations, and keyboard-flow
  coverage of search, queue rows, views, tabs, bulk selection, and dialog focus
  management. The command-center suite adds plan preview rendering, approval
  gating (a run refuses to start until every outstanding approval is granted,
  and a partially granted start is refused at the surface), refusal surfacing,
  answering a blocked run in the same vendor session with exactly the
  plan-required approvals, cancellation, restart-recovery surfacing with no
  resend action, live card updates from the conductor event stream, conductor
  availability detection against both a 404 and the SPA-shell response a built
  host returns, plan-model derivations, and axe scans of the approval and
  blocked-question surfaces. The command-center lifecycle suite (5 tests) pins
  the corrected run-timeline lifecycle: the empty-state node stays connected
  across the post-loading settle, loading precedes the empty state, the
  conductor event subscription and its timers clean up on unmount, and a run
  added to one stub never leaks into the next. This suite was added with the
  fix for the release-gate flake: `RunList` was defined inside `CommandCenter`'s
  render body, so every settle re-render remounted the run-timeline subtree and
  detached the "No runs yet" node mid-assertion; hoisting it to module scope
  keeps the subtree stable. The web suite passes 10/10 consecutive runs and the
  root `pnpm test` gate passes 5/5 consecutive runs under default parallelism.
- The M8 packed-install smoke test passes: `--version`/`--help` open no database,
  the compiled daemon serves the workspace API, the SPA shell, the JSON Schema
  and OpenAPI documents, unknown GET routes degrade to the SPA shell, and
  `pnpm pack --dry-run` for the host contains the CLI and its assets with no
  test artifacts.
- Shutdown is now race-free (M8 fix): `WorkspaceService.stop()` awaits any
  in-flight reconciliation before closing the store, so a background refresh can
  no longer touch a closed database during shutdown.
- The `@review-workspace/conductor-schema` package (0.1.0) typechecks, builds,
  and passes its three contract tests: the JSON Schema const matches the
  exported `CONDUCTOR_SCHEMA_VERSION`, the npm version matches it, and the
  approval vocabulary includes `final-acceptance`.
- The `@review-workspace/conductor-core` package (0.1.0) typechecks, builds,
  and passes six vitest cases covering the scripted-reply, per-event delay,
  question, failed, never-finishes, and call-log behaviors of the fake adapter,
  plus the executor's routing of `permission-request` events. Its build excludes
  test files, and vitest is scoped to `src` so compiled test copies never run
  twice.
- The `@review-workspace/codex-adapter` package (0.1.0) typechecks, builds, and
  passes 57 vitest cases: the five-test lifecycle contract run against both
  the FakeAdapter and the Codex adapter over the protocol test server; protocol
  simulation covering model discovery, exact selection, session start/resume,
  event streaming, permission and user-input requests, cancellation,
  disconnect-and-reconcile, malformed lines, unsupported capabilities and
  provider errors, the four restart windows (before dispatch, after dispatch
  before ack, after ack before completion, after completion), duplicate-event
  handling, and timeout diagnostics; plus unit coverage of the event mapping,
  approval answer mapping, diagnostics classification, and redaction.
- The `ConductorStore` registry follows the host store's conventions exactly:
  `node:sqlite` `DatabaseSync`, a `DATABASE_SCHEMA_VERSION` constant, an
  ordered `MIGRATIONS` array applied with `PRAGMA user_version`, prepared
  statements, and synchronous methods. Five vitest cases cover migration from
  an empty database, framework versioning (a new version is written rather than
  overwriting, an old version stays readable, re-writing a written version is
  refused as immutable), agent upsert/remove, and close-and-reopen persistence.
- The web application has a **command center** behind a topbar toggle, composed
  beside the review layout exactly as the host composes the conductor beside
  review: review keeps working when the conductor is absent, and the command
  center says so. Detection is robust against both absences a built host can
  produce — a JSON 404 in the test environment and the SPA shell (200 + HTML)
  a compiled host serves for unknown routes — so a host without `--conductor`
  is never mistaken for a broken one. The command center previews a plan with
  targets, messages, dependencies, worktrees, and approvals; renders the policy
  decision with structural rejections no approval can override; asks for exactly
  the outstanding approvals and starts only when every one is granted; shows a
  blocked run's question and continues the same vendor session on answer; cancels
  a running run; surfaces restart recovery decisions without ever offering to
  resend a dispatched step; and advances live run cards from the conductor event
  stream. The answer path re-grants exactly what the plan requires, derived from
  the plan's shape the same way the policy engine derives it, so continuing a run
  can never sneak past the approvals it needs. The web consumes the conductor
  packages by type only, so the browser bundle carries no `node:sqlite`.
- The root `pnpm build` chains the conductor packages and `pretest` builds
  `conductor-core`, so a fresh clone typechecks, tests, and builds without a
  pre-existing `dist` for the control half.
- The **`@review-workspace/codex-adapter`** package (0.1.0) is the first real
  adapter, driving the official `codex app-server --listen stdio://` JSON-RPC
  surface. The protocol bindings are generated with `codex app-server
  generate-ts --experimental` from codex-cli 0.125.0 and vendored under
  `src/protocol` (relative imports normalized to `.js` for NodeNext). It
  discovers models dynamically with exact provider ids and aliases; starts a
  thread with exactly the verified model and reasoning effort; persists the
  thread (non-ephemeral) so a restart can resume it; streams lifecycle events;
  turns command/file/permissions approvals into `permission-request` events and
  `requestUserInput` into `question` events, answered back into the same
  vendor session through the blocked-run answer flow; cancels via
  `turn/interrupt`; and reconciles after restart with `inspectSession`,
  `hasDelivered`, and `decideRestart` — which never resends a dispatched step
  whose outcome is unproven and asks the operator when it cannot prove whether
  the message landed. Diagnostics classify disconnected, unauthenticated,
  unsupported-model, timeout, malformed-event, and configuration failures, and
  `redact` strips credentials from anything that reaches logs.
- The executor routes `permission-request` events through the same question
  policy as `question` events, so a provider permission request can block a
  run for the operator or be settled by the framework's reviewer/prompter.
- The same lifecycle contract suite runs against the scripted `FakeAdapter`
  and against the Codex adapter speaking to an in-process **protocol test
  server** that replays the app-server wire protocol (model discovery, exact
  selection, threads, streaming, permission/user-input requests, reroutes,
  warnings, malformed lines, disconnects, and a durable state file for restart
  tests). This is the layer-A/layer-B test structure the launch contract's
  adapter strategy requires.
- A real-provider run was executed with the operator's authenticated Codex
  account: discovery listed `gpt-5.5, gpt-5.4, gpt-5.4-mini, gpt-5.3-codex,
  gpt-5.2` (plus hidden `codex-auto-review`), the requested model
  `gpt-5.4-mini` resolved exactly after dispatch, a harmless read-only prompt
  completed, and a simulated host restart resumed the same thread and proved
  `hasDelivered` true with a completed turn. The thread remains in the
  operator's own session store, as a managed session should.
- Session identity is durable for every adapter. `createSession` returns a
  serialized `SessionIdentity` — provider, local operation id, vendor session
  id, exact worktree, exact model, configuration, timestamps, dispatch state,
  and capability version — persisted to a `SessionStore` keyed by the operation
  id; the conductor run store keeps it as the step's `sessionId`. A fresh
  adapter instance, or a genuinely separate Node process, reloads the identity
  and resumes the SAME provider session (`--session`/`--resume`). Unknown,
  malformed, missing, or foreign-provider identities fail safely and never
  start a new provider session; a missing worktree is a diagnostic failure,
  never a `process.cwd()` fallback; and an ambiguous dispatch is never resent.
  The OpenCode and Claude adapters declare `session-resume-inspection` and
  `restart-reconciliation` **unsupported** — the installed opencode 1.15.3
  breaks resume and the claude CLI is absent — so those paths are implemented,
  protocol-simulated (including across a real process boundary), and never
  advertised as real proof. Codex is the only real-verified restart-safe
  adapter (`restartSafe`). The dead `ClaudeAdapter.sendToVendor` path was
  removed. The policy engine now rejects a plan step that requires
  `restartSafe` or `operatorQuestions` against an agent that cannot prove it
  (conductor-schema 0.3.0). The lifecycle suite loads vitest lazily, so a
  plain-Node consumer of `conductor-core` no longer loads vitest at runtime.
- The operator's `~/.codex/config.toml` currently fails to load
  (`service_tier = "default"` is invalid), and the provider rejects the `flex`
  tier on this account. The adapter accepts explicit `-c` config overrides and
  the live check uses `service_tier="fast"`; nothing edits the operator's
  config.
- The **controller** (`conductor-core/controller.ts`) converts an operator
  request into a validated typed plan: it parses role clauses ("Use Astra to
  plan, two Terra workers to implement separate parts, and Opus or Fable to
  review: <objective>"), resolves each named model to exactly one registered
  agent (ambiguity and offered `X or Y` choices stop with a question; unknown
  names are rejected with the catalogue), assigns one isolated worktree per
  writer, and returns the plan plus its policy decision. A plan only reaches
  the executor after `evaluatePlan` accepts it, and the executor re-checks
  authorisation, so free-form or malicious controller output never executes.
- The **operator cockpit** (`apps/web`, behind the topbar "Cockpit" toggle) is
  the product loop: a general-purpose composer sends a request to the
  controller, the plan preview shows the objective, every step's agent profile,
  provider, exact model, capabilities, worktree/session policy, dependencies,
  and requested permissions with approve/reject/revise, runs are grouped into
  Needs your input / Failures and stalled / Active / Recent with a clear next
  action on every card, each run card carries a **phase timeline** (controller
  planning → model resolution → approval → worktree assignment → session
  creation → dispatch → provider events → questions and permissions → check
  execution → review findings → retries/correction → completion → human
  acceptance), a **providers and models** panel shows connected providers,
  health, auth, discovered models, and default planner/implementer/reviewer
  policies, and a complete run offers explicit **human acceptance** (`Accept
  the result`) that no policy can pre-approve. Every review detail shows a
  **RunLinkage** panel naming the exact run, session, worktree, commit/base,
  and diff fingerprint that produced it, with a **Request correction** action
  that creates an explicit correction run on the same worktree.
- The host now **connects Drive to Verify**: every worktree a run assigns is
  registered as a Verify work unit, `GET /api/v1/conductor/linkage` maps work
  units to their run and session, `POST /runs/:id/accept` records human
  acceptance (`acceptedAt` on the run; schema 0.2.0, store migration 4),
  `POST /runs/correct` creates a correction run linked by `parentRunId`,
  `GET /conductor/providers` serves the providers panel, and `--codex` wires
  every discovered Codex model into the conductor as a routable agent with its
  own `codex app-server` adapter.
- The **supported minimum viewport is 900px** (documented in
  `styles/tokens.css`): the fixed `min-width: 1120px` clipping is gone, the
  rail and paddings tighten below 900px, headings and empty states are smaller,
  the generated "Why this order" rationale is hidden by default, and the
  duplicated agent panel was removed from the Summary tab (Activity is the
  single activity surface). Tests pin both the 900px minimum and normal
  desktop widths.

## Run locally

The canonical working copy is `C:\Users\madha\projects\review-workspace`.
Open PowerShell in that directory before running the commands below.

```powershell
cd C:\Users\madha\projects\review-workspace
pnpm install --frozen-lockfile
pnpm build
pnpm start -- --data-dir .review-workspace
```

Open `http://127.0.0.1:4317`, choose **Observe worktree**, and register existing
worktrees. Gate arguments are entered one argument per line.

## Intentionally gated

- No ACP/AHP, managed agents, isolated-worktree creation, chat, steering,
  usage reporting, phone access, or generated UI. The command center drives
  agents only through the conductor's typed plans and approvals — the agent
  channel in the review half still observes only, and it does not control.
- Only the Codex adapter exists; Claude, Cursor, OpenCode, and Copilot
  adapters are not started. Every non-Codex orchestration test still goes
  through the scripted `FakeAdapter`.
- Cursor activity is not observable through transcripts.
- The seven-day kill test started 2026-08-24; day 1 is recorded in
  `kill-test/2026-08-24.md` (nineteen real worktrees, no incorrect merge-ready
  claim, readiness verified against manual Git inspection, queue-first
  demonstrated). Six days remain and require real operator usage — recording is
  governed by an explicit anti-fabrication rule. The AHP reducer spike has no
  definition anywhere in this repository.

## Known limitations to observe during the kill test

- `stalled` cannot distinguish an interrupted agent from one inside a long tool
  call. The threshold is a fixed three minutes of transcript silence. Record
  false positives before tuning it.
- Transcript formats are undocumented and may change without notice. The reader
  degrades to `unknown` rather than guessing, so a format change looks like an
  absent agent. Watch for a work unit that reports no agent while one is clearly
  running.
- The pre-M2 forty-second first snapshot is gone. On the reference benchmark
  dataset (twenty worktrees, five with five-hundred-file diffs) a cold start
  serves the shell in about 130 ms, the first useful partial snapshot in about
  1.6 s, and a fully fresh snapshot in about 4.4 s. Run
  `pnpm benchmark:startup` to re-measure.
- Node's `node:sqlite` experimental warning is filtered in the CLI. It is
  emitted while the import graph links, before user code runs, so the store,
  service, and server are imported dynamically after the filter is installed.
  Anything that imports the store directly will still see the warning.
- Risk scope matching is deterministic and intentionally conservative; record
  false positives rather than adding model judgment during Phase 0a.
- Automatic post-turn gates do not exist without the managed-agent channel.
- The CLI is npx-ready in shape and now carries publish metadata, but the
  `@review-workspace` npm scope has not been reserved and nothing is published.
  The GitHub repository is renamed to `review-workspace`; the npm scope remains
  the only outstanding publication action.
- The contract's `needs review` and `clean` review states still have no single
  serialized schema value; they are derivable from review state, change presence,
  and gate results. This is a follow-up, not a contradiction.
