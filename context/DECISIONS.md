# Decisions

## 2026-10-12 — UI guidance refines the existing component system

Use official shadcn guidance with the existing Base UI components, theme tokens
and Lucide family. Taste's audit and the app-focused redesign/minimalist guidance
inform hierarchy, spacing and readable density; marketing-specific imagery,
scroll animation and alternative design-system packages do not apply here.
Retain working navigation, saved project/account identities, approval controls,
evidence authority and theme preferences. An idle starter card is appropriate
only when no run, plan approval, attention, evidence, error or selected plan needs
the full safety surface. Appearance never authorizes a provider call or acceptance.

## 2026-10-11 — Session notifications are navigation, not authority

Use the existing house toast machinery for a separate top-centre, transient
session stack, following Muesli's compact title/context/action/dismiss layout.
Use native shell transitions for chats; use the durable product session-activity
feed for workspace runs. Polling notification metadata must not trigger Git
fingerprint scans, reconciliation, provider calls or token expenditure.

The activity feed scopes runs by their durable project ID (or a legacy step's
explicit target), and draft approvals by their explicit step targets. It carries
request IDs, not transcripts. A route search selects a target only: approval
fingerprints still come from the current authoritative workspace snapshot.
Reported completion is distinct from verification and human acceptance. Initial
load and reconnect establish a baseline rather than replaying stale alerts.

## 2026-10-11 — Research changes presentation, never evidence authority

Use the operator's Jaali Ink palette and project/work/attention layout within
the review surface. Keep Git/trusted checks and explicit human acceptance
authoritative; show agent completion as its own fact. Empty, unavailable and
stale states must remain distinguishable. Ignore late results from a prior
project/run selection. The research's desktop-stack suggestions do not justify
migrating the working Electron runtime. Reuse existing controls and keep
native profile/protocol identity stable when changing visible branding.

Local research catalogs and vendor screenshots remain private references;
no vendor screenshots or new UI dependency are part of the product.

## 2026-10-10 — App history is independent of provider account selection

Project/chat identity belongs to the local native V2 store, not to the account
currently selected in a composer. Switching accounts keeps the app thread and
its project. Never swap credentials in a shared vendor home to implement the
switch. Reuse independently configured provider instances and supported native
resume or portable handoff.

Use the existing project-tree sidebar by default for fresh settings, preserving
saved layout choices. A direct account shortcut is offered only for one eligible
alternate Codex/Claude instance with the exact selected model. Ambiguous account
choices and model changes remain explicit in the picker. Selection applies to
the next message; it neither sends a request nor retargets a running turn or
immutable approved plan. A portable handoff is a new/target native conversation,
not shared hidden state or guaranteed cache continuity; its input cost remains
provider-reported and unknown until measured.

## 2026-10-03 — Include a reviewer patch only when the whole diff fits

A reviewer must receive each dependency's worktree, Git baseline, HEAD, and
patch hash. Include the unified diff only when the entire patch fits the 12,000
character handoff budget. Never slice a patch in the middle. If it does not
fit, omit it and tell the reviewer to inspect that named worktree. If identity
and the approved objective still exceed the budget after every patch is
omitted, refuse dispatch. Record included and omitted patch characters. That is
payload size, not a token or cache saving. Direct and prompt-handoff
composition stay as they are. Do not resume a fresh-policy session or add a
per-turn effort change on the product send path.

## 2026-10-03 — Drop a repeated task only when the handoff already contains it

Manual parity sends the approved objective to the prompter, then used to append
that same text after the implementer handoff. Omit the trailer only when the
bounded handoff already contains the exact objective. Otherwise keep it. The
header records omitted characters. That is payload size, not a token or cache
saving. Effort stays fixed at session creation. Do not resume a fresh-policy
session or add a per-turn effort change until the connected adapter exposes one.

## 2026-10-03 — Native interruption targets the adapter's current turn

A requested orchestration turn is interrupted only when the live adapter session
reports that same id as its active turn on two reads. The interrupt call receives
that adapter id. Codex `turn/interrupt` is turn-scoped. Claude, Cursor,
Antigravity, and OpenCode have no turn-scoped stop: they refuse a mismatched id,
then stop the session, and that stop is not atomic if the provider starts another
turn inside the call. Grok already refuses a different active turn before cancel. A failed targeted interrupt is recorded and does not fall back to an
unscoped session stop. Dispatch of the interrupt command is still not stop proof.

## 2026-10-03 — Measurement and stop proof precede optimization

Use immutable matched manual/app measurements before enabling a learned router
or template optimizer. Capture reads existing server receipts and exact human,
Git and trusted-check evidence; it does not dispatch models or run checks.
Unknown accounting, effort/version/baseline identity, unmeasured planner/subagent
usage or a truncated ledger cannot establish a pass. Report subscription tokens
and quota separately; do not estimate subscription dollars.

An orchestration interruption request is intent, not native stop acknowledgement.
Release a writer only from operation-linked terminal proof. Background stream
signals must reconcile the scoped provider snapshot instead of assigning another
operation's completion, usage or requests to the run.

## 2026-10-01 — User instructions govern the current scope

The user explicitly supplied the review-workspace AGENTS instructions for this
task. Keep the product a bounded coding-agent review workspace, with Git and
trusted gates authoritative; do not infer new orchestrator scope from historical
pivot documents. The September 27 precedence statement below is historical and
is superseded for this task. Preserve existing approved bounded execution flows.


## 2026-09-27 — The Drive-and-Verify contract governs; the review-only AGENTS wording is stale

`review-workspace/AGENTS.md` still describes a "coding-agent review workspace,
not an agent orchestrator." That text predates the 2026-09-01 pivot freeze.
`LAUNCH_CONTRACT.md` supersedes it and defines the Drive-and-Verify command
center, which drives managed sessions by design. Where they disagree, the
contract governs and the AGENTS line should be scoped to the review half rather
than read as a scope ban; this needs an owner edit to `AGENTS.md`, not a
silent reinterpretation. The approved workflow is preserved unchanged: a model
may propose a typed plan but only the deterministic policy engine executes, and
only after the required approval; final acceptance is never pre-approvable; one
writer lease per worktree, enforced; a worktree is never implicitly deleted,
reset, or cleaned. The product stays personal/local (127.0.0.1, one operator,
project-first) and must not grow into a general-purpose agent orchestrator.

## 2026-09-27 — Uncommitted successor work is checkpointed as five coherent commits, never by discarding

The successor worktree accumulated 62 uncommitted entries spanning licensing,
harness usage, product-domain models, product-store/server runners, and web
surfaces. They are committed on `codex/t3-foundation` as `a656665f6`,
`d80cc6dde`, `4be40867d`, `7fefc49d6`, `49385c2e7`. Commits were grouped by
concern and whole files were kept together where a file carried more than one
slice, so every commit preserves all changes; no file was split, reverted, or
dropped. A banner in `CURRENT.md` marks the older "Uncommitted" rows stale.

## 2026-09-26 — Operator terminal decisions retain leases until provider stop is proven

Force termination and ambiguous-delivery recovery decisions record the
operator's chosen terminal run state, but cannot establish that the original
provider stopped writing. They therefore retain the canonical worktree writer
lease and refuse a second writer. The user can continue in a fresh isolated
worktree. An explicit recheck releases the old lease only after the original
provider session reports a terminal turn; an acknowledgement alone is not
proof. Preset call counts describe dispatched plan steps only. Planner and
prompter roles are saved configuration until an actual output handoff exists.

## 2026-09-13 — The adaptive workspace maps wire types only at the adapter boundary; approval uses the server-computed plan fingerprint

The adaptive policy and recipe engine (`facts.ts`, `recipeSchema.ts`,
`policies.ts`, `generateRecipe.ts`, `operatorControls.ts`,
`evaluateCandidate.ts`) never import product wire types. The only boundary
where `productApi.ts` types enter is `factsAdapter.ts`, which maps a normalized
wire bundle into `AdaptiveWorkspaceFacts`; a recipe can therefore rearrange
blocks but can never assert a count, status, path, or label. Approval in the
surface is fingerprint-correct: awaiting-approval attention items now carry the
**server-computed** `computePlanFingerprint(stored plan)` so the operator
approves the exact plan they reviewed, and the client never re-derives or
invents a fingerprint (a stale-approval would otherwise break dispatch).

## 2026-09-13 — Framework plans are built over HTTP, and isolated steps get unique ref-safe branches

`POST /api/product/frameworks/:frameworkId/build` constructs an approval-gated
draft plan from the latest framework version plus the live catalogue, saves it,
and returns the server fingerprint; a missing model stops the build (no silent
substitution). This is the construction path for the real fan-out scenario and
the framework-builder surface. Each isolated-worktree step dispatches onto a
unique, ref-safe branch (`<planId>-<stepId>`, `~^:?*[\` and spaces removed,
≤100 chars) created from HEAD, so parallel implementers never collide on a
branch or worktree path; a worktree-creation failure precedes lease acquisition
and therefore holds no writer lease and never contacts the provider.

## 2026-09-13 — Per-file reviewed state is hash-bound; diff serving is change-set-scoped and traversal-proof

The review-detail surface (`deee883af`) keeps the original product's safety
contract: a reviewed marker is valid only while the patch it reviewed is
unchanged (migration 10 `review_reviewed_files`, reconciled on re-verification
— a marker whose patch changed, or that left the change set, is reset). The
per-file diff endpoint serves exactly one verified file and refuses any
client-supplied path outside the change set, so traversal is impossible and no
Git operation mutates the repository. Merge readiness is a server verdict over
conflicts, failed required checks, and unresolved blocking findings.

## 2026-09-13 — The project-first review surface is server-derived from native git and the durable store

The `/workspace` project rail is built from the host's git, not from agent
claims: `git worktree list --porcelain` discovers worktrees, and native git
(`shell: false`) supplies branch, short HEAD, dirty count, and ahead/behind.
Runs, evidence, and acceptance stay durable store facts linked by canonical
worktree path (forward-slash normalized). Attention items are derived — blocked
question/permission, needs-recovery-decision, failed, stale evidence, complete-
but-unaccepted, awaiting-approval — never asserted by an agent. Archive is a
persisted flag (migration 9) that never deletes, resets, cleans, or overwrites
a worktree; restore only clears the flag.

## 2026-09-13 — Failed dispatch is terminal; ambiguous delivery is a recovery decision, never a resend

A run whose dispatch intent was recorded but whose message was never delivered
is a **known pre-delivery failure**, not a stalled in-flight run. Session
creation failure, failure after session creation but before delivery, or a
confirmed harness rejection all transition the run to a durable terminal
`failed` state that marks the dispatch outcome and **releases the writer
lease** — both on uninterrupted `startRun` and after a restart, which reaches
the same decision. No path requires manual database edits. When delivery cannot
be proven (the provider may have received the message), the run enters
`needs-recovery-decision` and keeps the lease; it is **never resent
automatically**. The operator resolves it through
`POST /api/product/runs/:planId/:stepId/recovery` with an explicit decision —
`resume` (confirms delivery, records message-accepted, continues the same
session), or `fail`/`complete`/`cancel` (terminal with lease retained until
provider stop is proven). Every
decision is persisted as a `recovery-decision` event with its reason and
surfaced in the run UI.

## 2026-09-13 — The opencode external-server password lives in the environment, never on disk

The external opencode server credential is loaded from the
`OPENCODE_SERVER_PASSWORD` environment variable; the on-disk
`settings.json` `serverPassword` field is only a legacy fallback. The
previously documented credential is treated as compromised and rotated (the
old value is rejected by the running server). The replacement is kept in a
local secret file outside the repository and passed only through process
environments. Framework exports, normalized events, provider payloads, and
provider diagnostics must carry no credentials: `redactSensitiveText` scrubs
authorization headers, bearer tokens, and password-like values from
`openCodeRuntimeErrorDetail` output, and a regression suite locks the
containment boundary.

## 2026-09-12 — Frameworks are versioned, immutable definitions; routing stops at unresolved models

`FrameworkDefinition` pins exact or capability-based model selectors for the
planner, prompter, implementers, and reviewer roles plus stages, dependencies,
concurrency, worktree strategy, permissions, approval gates, trusted checks,
question routing, retry/timeout, correction routing, and fallback. Frameworks
persist keyed by `(framework_id, version)`; a re-write of an existing version
is refused, so editing always creates a new version and old runs stay
reproducible. `buildFrameworkPlan` resolves every selector against the live
catalogue; a missing, ambiguous, or unavailable model stops at plan preview
with an explicit substitution choice — never a silent substitution.
Single-shared frameworks route every writer to one shared worktree; isolated
frameworks give each writer its own. Framework definitions carry no
credentials or session tokens by construction, so export/import cannot leak
them.

## 2026-09-12 — Multi-question requests keep every native id; answers map per question

A provider `user-input.requested` request can contain several questions, each
with its own id, and the native answer is a `Record<questionId, answer>`. The
normalized question event now carries the full question list (ids, prompts,
options); the answer endpoint accepts one answer per question id and the T3
harness maps them back to the native record. The original task is never resent
to answer a question, and the provider session and conversation context are
kept.

## 2026-09-12 — Correction runs are linked draft plans on the same worktree

`POST .../runs/:planId/:stepId/correction` creates a new draft plan whose step
reuses the exact registered worktree of the source run and records
`parentRunId`/`parentStepId`; it marks the addressed findings via
`markFindingsCorrected`, so an addressed blocking finding stops blocking
acceptance. The correction plan still requires human approval. After the
correction run changes the worktree, prior Git/check evidence is stale and must
be regenerated; a reviewer's "looks good" text never clears evidence or
accepts the result.

## 2026-09-12 — One approval launches the whole approved pipeline, durably

An approved multi-step plan is one pipeline, not a set of per-step Starts. The
`PipelineScheduler` dispatches dependency-free steps on approval, advances
dependents only after prerequisites complete, runs independent steps
concurrently in separate worktrees, and persists the plan-level lifecycle
(`pipeline_state`/`pipeline_started_at`/`pipeline_terminal_at` on the plan).
Dispatch intent is already durable per step (`review_dispatches` + run record),
so restart reconciliation never re-dispatches a step. A dispatch failure
without a run is recorded as a failed step so downstream is blocked; a step
that already has a run is never overwritten. Question/permission keeps the
pipeline `running` (a defined pause); cancellation marks it `cancelled` and
never dispatches downstream, without claiming rollback. Completion never
creates human acceptance.

## 2026-09-12 — Live provider path is proven to the provider; Codex is blocked by an upstream T3 schema mismatch

The real server path was exercised with a real bearer session over loopback.
The live catalogue shows Codex and Claude ready. Claude turns return real
provider output but the operator's account is at its session limit. Codex turns
fail before any model call because T3's vendored `effect-codex-app-server`
bindings and codex-cli 0.125.0 disagree on the `thread/start` response shape
(missing `["thread"]["sessionId"]`) — an upstream fork incompatibility, not a
product defect. The product correctly surfaces `harness-failed`. The
`service_tier=fast` launch-arg workaround makes the Codex provider probe
`ready` without touching the operator's config. No provider is silently
substituted.

## 2026-09-12 — Latest evidence follows insertion order; approved plans are immutable at rest; lease races are typed

Three durable store rules from the independent audit (commit `79a76df55`):

- **Evidence ordering.** `loadEvidenceByRun` orders by `captured_at ASC,
  rowid ASC`, never by `evidence_id`. Captured-at is client-supplied and can
  tie (re-verify after a fix), and the fingerprint slice in the evidence id is
  not a recency signal. Insertion `rowid` is the reliable "latest capture"
  semantic; `latestEvidence` and `appendReviewFinding` depend on it.
- **Approved plans are immutable at rest.** The store-level `savePlan` refuses
  to replace an approved plan with different content (idempotent re-save of
  the identical plan stays allowed). This closes the storage-level overwrite
  that the execution gate's fingerprint check only caught late. The domain
  `revise`/`reject` immutability and the `stale-approval` dispatch gate remain
  authoritative; the store guard is defense in depth.
- **Writer-lease races return the typed result.** `acquireWriter`/
  `acquireReader` pre-check then insert, and the unique partial index is the
  cross-process backstop. A concurrent loser past the pre-check now catches
  the unique-violation `SqlError` and retries the pre-check once, so it
  returns the typed `writer-held` result (or succeeds if the winner already
  released) instead of surfacing a generic store error.

## 2026-09-11/12 — The coordinator is model-driven but model output is untrusted

The deterministic text parser is no longer the production coordinator. The
coordinator runs through the provider-neutral harness with the exact
user-selected provider/model (validated against the live catalogue; never
silently substituted; unavailable models produce an explicit error explaining
the operator action). Model output is parsed deterministically into a versioned
structured proposal (`CoordinatorProposal`, schemaVersion 1): unknown
envelope/proposal keys are rejected, self-approval and raw-command attempts
are rejected or neutralized, and repository context is presented as untrusted
data that never outranks the system preamble. `proposalToStructuredPlan`
resolves every step's exact provider/model against the server catalogue into an
approval-gated draft plan; the existing product-domain validation remains
authoritative. The durable conversation (messages + planning state) is stored
separately from the approved immutable plan snapshot.

## 2026-09-11/12 — Normal operation advances runs from the harness event stream, not the UI

`RunEventConsumer` is the server-owned background consumer: it catches up
in-flight runs after a restart, subscribes to the harness event stream per
active run, persists normalized events idempotently (event id primary key),
advances the run state machine durably, and releases leases on every terminal
outcome. It never resends a completed operation and recovers from temporary
stream failure by re-subscribing. The pull-based `refreshRun`/`reconcile`
surface remains as the restart fallback.

## 2026-09-11/12 — Verification is server-owned and gates acceptance

The `Verification` service inspects the exact registered worktree, records
current HEAD, a deterministic diff fingerprint, changed files, conflicts, and
trusted-check results by server-owned definition id. Trusted-process handling
bounds output, kills the complete process tree on timeout (taskkill on Windows,
process group on POSIX), refuses traversal outside the registered worktree, and
never reinterprets a failing or timed-out check as passing. Human acceptance is
allowed only when the run is terminal and technically complete, evidence still
matches the current Git state, required trusted checks passed, and no
unresolved conflict or blocking review finding exists; technical completion
never creates acceptance, and rejection with a note is always an operator
statement.

## 2026-09-11/12 — The custom workspace is a distinct product interface, not a chat clone

A dedicated `/workspace` route in `apps/web` provides Command, Plan, Run, and
Verify surfaces built on the authenticated product HTTP endpoints, using the
app's design tokens and a dense, calm layout. It does not reuse the T3
conversation sidebar as its information architecture.

## 2026-09-11 — The product depends on a provider-neutral harness contract, and T3 is one implementation

The successor's product controller, planning rules, verification logic,
storage, and future UI must not know how T3 internally represents commands,
threads, events, or providers. The chosen shape is two additive packages:
`@review-workspace-next/harness` defines the provider-neutral contract
(provider/model/session/normalized-event types and the `Harness` service:
discovery, session create/inspect, message send with a durable operation id,
normalized event streaming, question/permission answers, cancellation,
delivery/terminal inspection, worktree creation) with zero T3 imports, and
`@review-workspace-next/harness-t3` is the T3 implementation that translates
T3 services/contracts onto the contract via a minimal T3-typed `T3Runtime`
seam wired in the host (`apps/server/src/product/t3Runtime.ts`). Provider
model ids are provider truth and survive translation; aliases stay product
data; raw payloads and secrets never enter a normalized event. Operations T3
cannot support are declared unavailable in `capabilities`, never simulated.
`product-domain` imports its catalogue types from the harness contract and
keeps zero T3 imports.

## 2026-09-11 — Production dispatch executes through the harness, not T3 types

The previous `ProductDispatch.prepareDispatch` validated and pinned the
dispatch but never contacted T3. The new `ProductRun` service is the
production execution path: approved stored plan → server-derived validation
against the harness catalogue → dependency readiness → durable writer lease →
durable dispatch intent → harness session create/resume → exact approved
message with a stable operation identity → normalized events and a ten-state
run machine → terminal outcome and lease release only on proven terminal state.
Approvals persist the plan transition and approval record in one transaction
(`saveApprovalAtomic`) and are fingerprint-bound to the exact reviewed plan
(order-insensitive `computePlanFingerprint`). Restart reconciliation inspects
the same harness session, never resends a delivered turn, allows exactly one
send when delivery is proven absent, and marks a run `needs-recovery-decision`
when delivery cannot be proven.

## 2026-09-10 — The T3 successor's durable product state is a private store package

The successor's product loop needs durable plans, approvals, check
definitions, evidence, human acceptances, worktree leases, and dispatch
records, persisted "in the T3 host" without editing T3's schema or
decider/projectors. The chosen shape is a new `@review-workspace-next/
product-store` package that composes over the host's `SqlClient.SqlClient` and
runs its own additive migrations in a private `review_migrations` table, so it
never collides with T3's `effect_sql_migrations`. The only host change is a
`devDependency` edge from `apps/server`. Canonical-path worktree leases are
enforced by a unique partial index (one active writer per canonical path even
across processes), and dispatch is recorded (run/step primary key) so a second
command for the same step is refused and a restart surfaces in-flight steps
without resending them. A model-based controller must still produce the same
`StructuredPlan`; the durable gate validates the stored approved plan at
dispatch time, so approval is authoritative and immutable.

## 2026-09-06 — Durable session identity, and capabilities are only what is proven

The OpenCode and Claude adapters previously returned a random local handle from
`createSession` and kept all session state in an in-memory map, so a host
restart could silently start a NEW provider session in `process.cwd()` and
duplicate or misdirect work. Both adapters now persist a versioned
`SessionIdentity` — provider, local operation id, vendor session id, exact
worktree, exact model, configuration, timestamps, dispatch state, capability
version — to a `SessionStore` keyed by the operation id, and the conductor run
store keeps the serialized identity as the step's `sessionId`. A fresh adapter
instance (or a genuinely separate process) reloads the identity and resumes the
same provider session with `--session`/`--resume`. Unknown, malformed, missing,
or foreign-provider identities fail safely; a missing worktree is a diagnostic
failure, never a `process.cwd()` fallback; and an ambiguous dispatch is never
resent.

Declared capabilities are now only what an executable path proves. OpenCode
declares `session-resume-inspection` and `restart-reconciliation` unsupported
because the installed 1.15.3 `run --session` regression makes them unverifiable,
and Claude declares them unsupported because the CLI is absent; both keep the
implemented durable path, protocol-simulated (including across a real process
boundary) and labelled as simulation. Codex is the only real-verified
restart-safe adapter. The schema gained `AgentCapabilities.restartSafe` and
`operatorQuestions`, and `PlanStep.requiresRestartSafe` /
`requiresOperatorQuestions`; the policy engine rejects a plan whose step
requires a capability the target agent cannot prove, before dispatch. The dead
`ClaudeAdapter.sendToVendor` path was removed; the contract `send` is the only
vendor path. Vitest in `lifecycle.suite.ts` is now imported lazily so a
plain-Node consumer of `conductor-core` does not load (and crash on) vitest.

## 2026-09-06 — Every adapter declares the twelve-point provider contract

A shared checklist in `conductor-core/provider-contract.ts` forces each adapter
to declare all twelve points with a reason for every absence. An absence is a
capability difference surfaced before approval — never a skipped test hidden as
success. The lifecycle suite skips its question test for OpenCode and Claude
with an explicit visible reason because their headless surfaces apply
configured permission rules instead of emitting operator questions.

## 2026-09-06 — Real-provider diversity is the beta gate's binding constraint

Only Codex is real-verified on this machine. OpenCode has credentials but its
1.15.3 `run` fails with "Session not found" (reproduced, documented); the
Claude CLI is not installed; Cursor's SDK is unverified and the editor launcher
is not a programmatic surface. The beta gate report (`context/BETA_GATE.md`)
records real runs by provider and model, the safety results, and a CONDITIONAL
GO recommendation: the mechanism is proven, but the three-provider / twenty-run
requirement is not met.

## 2026-09-06 — The controller is a deterministic interpreter, validated identically to a model

The first controller (`controller.ts`) parses the constrained request grammar
into a typed plan instead of calling a model. That is a deliberate, documented
choice: a model-based controller, when one is wired, must produce the same
`TypedActionPlan` and will be validated identically. The load-bearing
guarantee — "no model output bypasses policy validation" — lives in the policy
engine and the executor's re-check, not in the interpreter. Resolution never
guesses: ambiguous names and offered `X or Y` choices stop with a question;
unknown names are rejected with the catalogue.

## 2026-09-06 — Human acceptance is a timestamp on the run, not a lifecycle state

`RunRecord.acceptedAt` records the operator's final acceptance; `complete`
continues to describe only the pipeline. Acceptance is legal for a run in any
state (it is a statement about the operator, not the state machine), the
endpoint requires the run to be technically complete, and no policy may
pre-approve it. This keeps "technically complete" and "human accepted" from
becoming synonyms.

## 2026-09-06 — Drive-to-Verify linkage is derived from worktree registration

Every worktree a run assigns is registered with the review half at dispatch,
and `run_worktrees` (store migration 5) keeps the work unit ids. The linkage
endpoint and the review's RunLinkage panel identify the exact run, session,
worktree, commit/base, and diff fingerprint behind a change — Verify stays
Git-authoritative and never trusts the conductor's claim.

## 2026-09-06 — A failed review finding becomes a correction run, not a mutated run

`POST /runs/correct` creates a new run whose plan carries `parentRunId` and is
dispatched to the same worktree. A run's plan stays immutable after start (the
state machine's terminal states are respected), and the correction chain is
auditable through the linkage.

## 2026-09-06 — The supported minimum viewport is 900px

The fixed 1120px minimum width was removed; below 900px the rail and paddings
tighten so no essential control clips. Headings and empty states were reduced,
the generated "Why this order" rationale is hidden by default, and the
duplicated activity presentation was removed (Activity is the single activity
surface). Tests pin both the 900px minimum and a normal desktop width.

## 2026-09-06 — The Codex adapter is a separate package on the official surface

`@review-workspace/codex-adapter` speaks only `codex app-server --listen
stdio://`, the vendor's programmatic surface, over newline-delimited JSON-RPC.
The protocol bindings are generated by `codex app-server generate-ts
--experimental` and vendored under `src/protocol` (with relative imports
normalized to `.js` for NodeNext); nothing is hand-written against the wire,
and no chat UI is automated. Provider-specific detail stops at the package
boundary: the host sees the `AgentAdapter` contract, `NormalizedEvent`s, and
the restart-safety helpers.

## 2026-09-06 — A provider permission request is a question the executor already routes

Codex sends command/file/permissions approvals and `requestUserInput` as
server requests the client must answer. The adapter reduces them to
`permission-request` and `question` events, and the executor routes both
through the same question policy — blocking for the operator or letting the
framework's reviewer/prompter settle them. When a request blocks the run, the
operator's answer to the blocked run is sent back into the same vendor session
as the decision, so a permission decision is an auditable operator action and
nothing is dispatched twice.

## 2026-09-06 — The provider thread plus the exact message is the idempotency identity

Codex has no client-side idempotency key, but its durable thread does: a
message delivered once exists as a `userMessage` turn. `inspectSession` reads
the thread, `hasDelivered` checks the exact message text, and `decideRestart`
chooses only among resend (provably not delivered), record-completed/
record-failed (terminal turn), and ask-operator (in progress or unprovable).
A restart never resends a dispatched step whose outcome is unproven — the
launch contract names duplicate execution a failure, so the honest move is to
ask.

## 2026-09-06 — Adapters are proven against a protocol test server, not just a fake

The same five-test lifecycle contract runs against the scripted `FakeAdapter`
and against the Codex adapter speaking to an in-process protocol test server
that replays the app-server wire (threads, streaming, permission requests,
reroutes, warnings, malformed lines, disconnects, and a durable state file for
restart windows). Deterministic development stays on the fake; protocol and
restart behavior are proven on the real wire shape.

## 2026-09-06 — The adapter works around a broken operator config, never edits it

This machine's `~/.codex/config.toml` has an invalid `service_tier =
"default"` that fails config load, and the provider rejects `flex` here, so the
real-provider run passes an explicit `-c service_tier="fast"` override. The
adapter accepts config overrides as launch args and reports config failures as
diagnostics; it never rewrites the operator's file.

## 2026-09-06 — Continuing a blocked run re-grants what its plan requires

The answer endpoint takes a granted set, but the durable `RunRecord` does not
record what the operator granted at start (the executor's `approvals` field is
never populated). The web must not invent a grant, and it must not fail to
continue a pre-existing blocked run because it never saw the original start.

Resolution: the web derives the grant from the plan's shape the same way the
policy engine does — the union of the steps' required approvals plus `fan-out`
when more than one agent is addressed — and sends exactly that on `answer`. A
run only ever continues with what its own plan requires, which is the set the
operator already approved once, so no path can smuggle a plan past its
approvals. The derivation lives in `planModel.requiredApprovalsFor` and is
unit-tested against both shapes.

## 2026-09-06 — A conductor-less host is detected by its body, not its status

A host composed without `--conductor` answers the conductor routes with a JSON
404 in the vitest environment, but a built host serves the SPA shell — status
200 with HTML — for unknown GET routes. The web's availability probe therefore
treats any non-JSON body exactly like a 404 and shows the "conductor not
enabled" surface, so a working host without the flag is never mistaken for a
broken one. Locked by `api.test.ts` for both shapes.

## 2026-09-06 — The command center composes beside review in the web app

Just as the host composes `ConductorService` beside `WorkspaceService` behind
`--conductor`, the web keeps the command center behind a topbar toggle beside
the review layout. The review half renders and behaves identically whether or
not the conductor exists, because the toggle only mounts the command center
when asked for. The web imports the conductor packages by type only, so
`node:sqlite` and the conductor-core runtime never reach the browser bundle.

## 2026-09-03 — Framework versions are immutable and the store enforces it

`ConductorStore.putFramework` keys frameworks by `(id, version)` and refuses to
write a version that already exists. Editing therefore means writing a new
version, and the refusal lives in the store, not the caller, because the
reproducibility promise is about the registry itself: a historical run pins a
framework version and that pinned configuration must never silently change
under it. `listFrameworks` returns the most recently written version per id,
the surface routing consults when a run pins no version.

The store copies the host's storage conventions verbatim — `node:sqlite`
`DatabaseSync`, a `DATABASE_SCHEMA_VERSION` constant, an ordered `MIGRATIONS`
array applied under `PRAGMA user_version` in transactions, prepared statements,
and synchronous methods — so the two stores stay readable side by side.

## 2026-09-03 — The fake adapter is scripted, deterministic, and cancellable

`FakeAdapter` in `packages/conductor-core` turns a construction-time script into
exactly the events a session emits: replies are keyed by the message, each event
waits a configurable delay (default 0), and the terminal behavior is one of
`finished`, `question`, `failed`, or `never-finishes`. The terminal event is
synthesized by the adapter rather than scripted, because it is the adapter's own
statement about completion, not content a test should have to fabricate. An
unscripted message throws, so a test that forgets to script a message fails
loudly instead of silently emitting nothing.

Cancellation works through a per-session `AbortController`: `cancel()` aborts
the session, an in-flight delay resolves immediately, and the `send()` iterator
returns without throwing. That is the mechanism orchestration tests need — a
real adapter could just as easily hang forever on cancel, so the fake must be
provably interruptible first.

The tests live in `src/` with vitest, matching the existing host/web test stack.
A build-only tsconfig excludes them so `dist` never ships compiled tests, and
vitest is scoped to `src` so a built tree cannot run every suite twice.

## 2026-09-03 — The conductor schema's version marker is document-level

`conductor.schema.json` carries `schemaVersion` as a root keyword, not as a
property on `RunRecord`. `RunRecord` is evidence a run produces and has no
version field; a pinned contract version is metadata about the schema a consumer
installed, so it belongs beside `$id` rather than inside the data shape. This
diverges from `workspace.schema.json`, whose snapshot genuinely carries a
`schemaVersion` field, and keeps the schema a faithful mirror of the type.

## 2026-09-01 — Pivot to a multi-agent command center

The review workspace solved verification. It did not solve the larger cost: the
operator was still the router between Codex, Claude Code, Cursor, OpenCode, and
Copilot, hand-carrying context between chat windows.

The product becomes a command center that drives those agents, with the review
workspace as its verification half. Nothing built is discarded — transcripts,
worktrees, Git truth, trusted checks, the local summariser, and the project-first
interface all keep their roles.

The 2026-08-22 launch contract listed agent control under explicit exclusions.
That contract is **replaced**, not bypassed, by a dated pivot freeze. Phase 0b was
once started early against a frozen contract; this time the contract moves first
and the record says so.

The three commits preceding the pivot are preserved under the tag
`pre-pivot-checkpoint` at `29ca8d1`, so the observation-only product remains
buildable and reviewable independently of conductor work.

## 2026-09-01 — The orchestrator is controlled, not free-running

A model may interpret a command into a typed action plan. Only the deterministic
policy engine may execute one, and protected side effects require approval.

The reason is not caution for its own sake. A free-running supervisor decides who
does what — the judgement the operator is explicitly keeping — and is equally free
to route around a review gate, which would make the gate decorative. A controlled
orchestrator also yields runs reproducible from a plan plus a pinned framework
version, which a supervisor's runs would not be.

The model earns its place in interpretation, not authority.

## 2026-09-01 — Seven-day kill test closed as superseded

The kill test recorded one real day, 2026-08-24, and the consecutive-day chain
broke on 2026-08-25. It was measuring an observation-only product that no longer
exists, so continuing it would produce evidence about the wrong thing.

What day 1 proved is kept: across nineteen real worktrees, no incorrect
merge-ready claim occurred, readiness explanations agreed with manual Git
inspection in every case checked, and the queue was the first surface consulted.
Gate states were never exercised, so that part stayed unproven.

The pivot test in the new contract replaces it, and covers agent routing,
duplicate execution, lost resumes, and unsafe permissions, which the old test
could not have covered.

## 2026-09-01 — Control and review contracts version independently

`conductor-schema` starts at `0.1.0` and moves on its own cadence.
`workspace-schema` moves to `0.5.0-beta.0` at the pivot freeze.

Orchestration will churn far faster than the review contract, and a consumer of
review types should not face a breaking version every time a pipeline state is
added. Keeping them separate also preserves the review half as something that can
still stand alone.

## 2026-09-01 — Project-first navigation, replacing the ranked queue

`PRODUCT.md` makes attention-first the thesis: the queue ranks by review reason
and the operator reads it top-down. In real use the operator could not find their
projects — twelve worktrees of one repository filled the queue under a mislabeled
group and the other seven repositories fell below the fold.

Navigation is now project-first. A rail of repositories is the primary surface;
attention survives as one lane rather than the landing page. This contradicts the
thesis in `PRODUCT.md` and is an explicit owner decision, not a drift.

The mislabeling was a real defect underneath the complaint: `repositoryRoot` held
each worktree's own top level, so a repository had no correct name to group
under. Identity now derives the main repository root from the shared Git common
directory. That fix stands regardless of the navigation decision.

## 2026-09-01 — Local-only transcript summarisation, opt-in

The workspace can say whether an agent is working but not what it is working on.
Branch names and turn boundaries do not carry that; the messages do.

`--summarize` reads transcript messages and summarises them with a model on the
operator's own machine. Three properties are the decision:

- **Off by default.** Without the flag the workspace reads no message content at
  all, and `SECURITY.md`'s original promise holds unchanged.
- **Loopback only.** A remote endpoint is refused at startup. Transcripts can
  contain pasted credentials, and a hosted API would move exactly that content
  off the machine — the opposite of why a local model was chosen.
- **Only the derived sentence is published.** The excerpt stays in memory. The
  API exposes a short string and the model that produced it, never the messages,
  the excerpt, or the transcript path.

A generative summary was chosen over the extractive alternatives after seeing
both: commit subjects are honest and free but silent on uncommitted work, and the
first user prompt is raw pasted text. A local model reads better than either and
keeps the privacy boundary the extractive options were protecting.

No progress percentage is derived. A transcript records turn boundaries, not
completion, so a percentage would be invented. Commits ahead and behind base is
the closest signal Git can actually support, and it is shown instead.

## 2026-08-17 — TypeScript end to end

Use TypeScript for the host, web app, schema, and adapters. The later ACP/AHP
ecosystem is TypeScript-native and shared types avoid serialization duplication.

## 2026-08-17 — Repo channel before agent channel

Validate review behavior using worktrees and gates before implementing an AHP
host or ACP bridge. Unmanaged work units are permanent, not a temporary fixture.

## 2026-08-17 — Native Git is authoritative

Shell out directly to the Git executable with `shell: false`. Do not use
isomorphic-git or nodegit for merge-readiness claims.

## 2026-08-17 — Host-owned gate trust

Gate definitions live outside observed worktrees. A repo proposal must be
approved and hash-pinned before it can become authoritative.

## 2026-08-17 — Apache-2.0 and public schema

License the application, schema, SDK, and adapters under Apache-2.0. Keep the
workspace schema independent from ACP/AHP and publish it as the integration
artifact.

## 2026-08-18 — Ordered SSE for the repo channel

Phase 0a publishes full, ordered workspace snapshots over server-sent events.
No-op reconciliation does not advance the sequence. The Phase 0b event transport
may change without altering the public workspace types.

## 2026-08-18 — Repository gates are proposals only

`.review-workspace-gates.json` may suggest structured gate definitions. The host
normalizes and hashes them but never executes them until explicit approval copies
the exact definition into host-owned SQLite.

## 2026-08-20 — Phase 0b started early by owner decision

The plan gated Phase 0b behind a passing seven-day kill test and an AHP reducer
spike. The owner chose to start the agent channel immediately instead, because
the repo channel cannot answer whether an agent is still working, and that gap
was blocking real use. Both gates are therefore unmet and remain unmet: the kill
test has no recorded days and the AHP spike has not run.

Record this rather than rewrite the plan. If the agent channel proves the wrong
shape, the missing evidence is the reason, not a surprise.

## 2026-08-20 — Observe agent transcripts, do not control agents

The agent channel reads agent-owned transcript files and nothing else. It does
not launch, steer, cancel, or hold a session. Codex writes `session_meta` with a
`cwd` and brackets turns with `task_started` and `task_complete`; Claude Code
records `cwd` per entry and ends a turn with an assistant `stop_reason` of
`end_turn`. Both are read from the file tail, so cost does not grow with
transcript length.

This keeps Git authoritative. A transcript reports what an agent believes it is
doing; only Git says what changed. Activity never feeds merge readiness.

Cursor is deliberately unsupported: it stores chat in a VS Code SQLite database
rather than transcript files. An empty agent panel says so instead of implying
the agent is idle.

## 2026-08-20 — A single unreadable path must not stop the host

Registering a worktree containing a permission-locked directory killed the whole
daemon: chokidar emitted an `error` event for an `EPERM` on `realpath`, and an
unhandled `error` event is fatal in Node. The watcher now handles the event,
reports each distinct failure once, and leaves that path to interval polling.
Git inspection still covers it, so the work unit degrades rather than
disappearing.

## 2026-08-18 — Built-in SQLite for the local proof

Use Node's built-in synchronous SQLite API for the local single-operator daemon.
Reconsider the driver only if the experimental API or write concurrency becomes
an operational problem; do not add a native dependency preemptively.

## 2026-08-22 — Final product identity

The product is **Review Workspace**. The final repository name is
`review-workspace`. The owner renamed the GitHub repository from
`Mvkd108/GenUI-Harness` to `Mvkd108/review-workspace` on 2026-08-22, and the
local `origin` remote now points there. The public npm scope is
`@review-workspace`. These names are frozen by the launch contract.

## 2026-08-22 — Semver with schema lockstep

All packages use semver and stay `0.x` during the beta; breaking changes bump
the minor version. `WORKSPACE_SCHEMA_VERSION`, the JSON Schema, the OpenAPI
document, and the schema/OpenAPI contract test change in the same commit.
`1.0.0` is the stable contract boundary, after which the public schema is
strict-semver protected.

## 2026-08-22 — Contract state vocabulary is authoritative

`LAUNCH_CONTRACT.md` defines four authoritative vocabularies: agent
(`working`, `stalled`, `idle`, `no signal`), work unit (`active`, `archived`,
`unavailable`), review (`needs attention`, `needs review`, `blocked`, `ready`,
`clean`), and checks (`missing`, `running`, `passed`, `failed`, `stale`). The
contract names are truth. The schema currently maps to some of them directly
(`AgentActivityState`, `GateRunStatus`) and conflicts on others:
`WorkUnitLifecycle`'s `ready-for-review` and `blocked` are review states, not
lifecycle states. Aligning the schema names with the contract vocabulary is a
follow-up, not part of the documentation freeze.

## 2026-08-22 — Worktrees are never deleted by the workspace

Archived and unregistered worktrees are never deleted, overwritten, or cleaned
by any code path. This generalizes the existing "never delete worktrees
implicitly" principle into a load-bearing contract constraint.

## 2026-08-22 — Performance targets are contract constraints

The launch contract freezes: a UI shell within two seconds; a useful workspace
within five seconds at approximately twenty work units; and no diff row
explosion, meaning a 500-file change never materializes hundreds of simultaneous
DOM rows (paged or virtualized diff rendering). A change that trades any of
these away without an owner decision is a contract violation.

## 2026-08-22 — Launch contract freezes exclusions

The beta explicitly excludes agent control, LAN access, phone access, Cursor
transcript reading, and generated UI. These are recorded in
`LAUNCH_CONTRACT.md` and must not be built without a new owner decision.

## 2026-08-22 — The queue is attention-first, with operator-owned views

The default queue view is Needs attention, derived from attention kinds that
demand the operator (merge-conflict, gate-failed, gate-stale, scope, risk,
unavailable, agent-stalled). Informational items (ready-for-review,
agent-working) never raise a unit into that view. Ready, In progress, All active,
and Archived are separate views with live counts. Every row shows one primary
state and one recommended next action. This keeps historical registrations out of
the daily queue without hiding them; the derivation lives in
`apps/web/src/features/workspace-queue/queueMeta.ts`.

## 2026-08-22 — Merge readiness is rendered as evidence, never as a score

The web app renders the contract's five check states (missing, running, passed,
failed, stale), the host's merge-readiness verdict, and concrete reasons. It never
renders internal numeric risk scores. The "Merge ready" label appears only from a
host readiness verdict of ready, which requires clean, conflict-free Git state and
every required trusted check current and passed. Repository-supplied proposals
are promoted but inert until the operator approves them; nothing suggested by a
branch ever executes automatically. The derivations live in
`apps/web/src/features/gates/gateStatus.ts`.

## 2026-08-22 — Archived work is a read surface, never a deletion path

Archived work units are excluded from the live snapshot. The web app reads them
from `GET /api/v1/work-units/archived`, which synthesizes lightweight views from
registrations with no Git inspection because archived worktrees are no longer
observed. Restore moves a unit back into active observation. Archive, restore,
and bulk archive go through the host endpoints; no code path deletes, checks out
over, or cleans an archived worktree.

## 2026-08-22 — M1: default storage is the OS application-data directory

Host-owned data defaults to the platform application-data directory
(`%LOCALAPPDATA%\review-workspace` on Windows, `~/Library/Application Support`
on macOS, `$XDG_DATA_HOME` or `~/.local/share` elsewhere). A relative
`--data-dir` resolves against `INIT_CWD` so the root pnpm start command lands in
the repository root, verified live. The default no longer sits beside the
working directory, so ordinary use cannot place host data inside a repository.

## 2026-08-22 — M1: SQLite schema versions with ordered migrations

The store tracks an explicit integer schema version with `PRAGMA user_version`
and applies ordered migrations in a transaction. Legacy 0.2.0 databases are
recognized by the missing `visibility` column and upgraded in place, preserving
registrations, gates, runs, and reviewed state. A database newer than the host
is refused rather than guessed at.

## 2026-08-22 — M1: host storage is refused inside an observed worktree

`isWithinPath` defines the boundary. Registration refuses a worktree that
contains the data directory, and opening a store refuses a data directory that
lives inside a registered worktree. A failed construction closes the database
handle before throwing, so a refusal cannot leak a locked SQLite file.

## 2026-08-22 — M1: visibility is persisted, lifecycle is derived

`WorkUnit.visibility` (`active`/`archived`) is operator-controlled and persisted;
refresh saves never overwrite it. `WorkUnit.lifecycle` is now only
`observing`/`unavailable`, derived from observability. Review state lives in
`mergeReadiness` and attention, never in lifecycle, which removes the
contradiction where a blocked work unit with changed files reported itself
`ready-for-review`.

## 2026-08-22 — M2: the HTTP server precedes reconciliation

The CLI starts the server before the first Git pass and reconciles in the
background, so the UI shell answers immediately instead of after the first
snapshot. A failed service start closes the server before rethrowing. The
transport stays full ordered `workspace.snapshot` events; partial progress is
published as complete snapshots, never as a new event type.

## 2026-08-22 — M2: snapshots are incremental and evidence-statused

Reconciliation inspects only the worktrees that changed, coalescing watcher
events by path with a debounce; no-op reconciliations do not advance the
sequence. Git inspection is bounded to four concurrent processes. The periodic
timer re-derives agent activity from cached inspections and polls degraded watch
paths instead of re-inspecting everything. Snapshots carry
`status` (`fresh`/`inspecting`/`stale`), `inspectedAt`, and `staleReason`; a
pending change, degraded watch, or failed inspection marks the snapshot stale so
readiness is never presented as current on stale evidence.

## 2026-08-22 — M5: review detail is per-file and paginated

Review detail is five tabs — Summary, Files, Diff, Checks, Activity — with a
fixed header and tab bar over an independently scrolling content region. Large
file lists paginate at one hundred rows and filter by reviewed status, file
status, directory, and risk surface, so a 500-file change never materializes
hundreds of DOM rows. The Diff tab shows one file at a time with previous/next
navigation and keeps the full unified diff as an explicit secondary view;
per-file diffs are fetched on demand from the cached inspection.

## 2026-08-22 — M5: reviewed markers are hash-bound to their patch

The store's `reviewed_files` rows record the content hash of the patch they
reviewed (database schema version 2). During inspection the host hashes each
changed file and reconciles the markers: a file whose content changed, or that
left the change set, has its review reset; legacy markers without a hash are
upgraded to the current hash so they stay valid until the patch actually
changes. The per-file diff endpoint serves only files in the change set and
never touches the filesystem with client input, so path traversal is
impossible and no Git operation mutates the repository.

## 2026-08-23 — M7: agent activity is advisory, legible, and path-free

- The public `AgentSession` no longer carries `sourcePath`. The host still needs
  the transcript path internally for discovery, caching, and binding, but the
  raw path is not part of the contract. This is a breaking schema change:
  `WORKSPACE_SCHEMA_VERSION` is now `0.4.0-beta.0` across the types, JSON
  Schema, OpenAPI document, and contract test.
- Message content and tool output were never copied into sessions and still are
  not; a regression test now locks that boundary and the exact public field set.
- The web UI renders all four states, including a distinct muted `no signal`
  pill instead of hiding the unknown state. `idle` is described as a turn that
  *ended*, never as finished or correct, and the panel carries a standing note
  that activity never affects merge readiness.
- Cursor stays explicitly unsupported: it writes no transcript files, so no
  guess is made about its activity.
- The three-minute stalled threshold is unchanged. It is not tuned until usage
  evidence justifies it; a boundary test locks the current behavior.

## 2026-08-23 — M8: integration, accessibility, security, and release hardening

- End-to-end coverage lives in `apps/host/src/integration.test.ts` (eleven HTTP
  scenarios against real Git repositories) and negative-security coverage in
  `apps/host/src/security.test.ts` (CORS, traversal, unapproved commands,
  transcript leakage, unsafe data locations, request cap). Both run inside
  `pnpm test`, so CI exercises them on Linux and Windows on every run.
- Accessibility is enforced two ways: axe scans across key fixtures (the
  color-contrast and layout-metric rules are disabled because jsdom cannot
  compute them), and keyboard-flow tests. The dialog now traps Tab, closes on
  Escape, and returns focus to the trigger.
- `WorkspaceService.stop()` awaits any in-flight reconciliation before closing
  the store. Found by the new suites: a background refresh could previously touch
  a closed database during shutdown.
- The host build uses `tsconfig.build.json` (excludes tests and test helpers)
  and wipes `dist` first; `copy-assets.mjs` clears the web bundle before copying.
  A packed tarball therefore contains only the CLI, its assets, and the schema
  documents. The smoke test pins this with `pnpm pack --dry-run`.
- The packed-install smoke runs the built CLI as the shipped artifact would be
  run. A true tarball-install smoke waits until the `@review-workspace` packages
  are published; the CLI/HTTP surface and pack shape are already covered.

## 2026-09-27 - Browser checks are host-owned, replayable, and advisory

- A browser check is a host-owned recipe tied to a run and step, never a
  user-authored free-form script. It prefers deterministic role/text/testId
  locators and structured assertions; a CSS locator is flagged.
- Its result is bound to the Git diff fingerprint it ran against. Re-running the
  same recipe on unchanged code reuses the prior result and marks it `replayed`
  without opening a browser or calling a model, so replay is free.
- A browser result **informs review only**. It never enters `readinessReasons`,
  so it can neither block nor unblock acceptance; Git and trusted checks remain
  the sole acceptance authority.
- The browser is behind a `BrowserCheckExecutor` port. The product surface treats
  the service as optional (`Effect.serviceOption`), so a build without a preview
  runtime still serves and returns a clear refusal instead of a silent pass.
- A `visual` assertion cannot be auto-decided without a model or a human and is
  recorded as `error` with a reason, and the screenshot is captured for review.

## 2026-09-27 - Route provenance is linked, fingerprint-exempt, and best-effort

- A plan built from a routing suggestion carries `routeRecordId` so the run's
  human outcome can be written back to the deterministic route ledger. This is
  the only link from a proposal to what actually ran.
- The route id is deliberately **outside `computePlanFingerprint`**: it is
  provenance, not execution semantics, so routing metadata can never change what
  the operator approved. A test pins this.
- Writing the outcome back is **best-effort**. A missing link, an unknown run, or
  a failed ledger update is logged and never undoes or blocks an acceptance or
  rejection the operator already made. The ledger is evidence about routes, not
  authority over work.
- Cost recorded is honest: dispatched-call count and elapsed time. Token usage is
  not tracked yet, so `tokens` stays unknown rather than guessed.

## 2026-09-27 - Provisional route outcomes never override a human decision

- A linked run that fails or is cancelled writes a *provisional* outcome to the
  route ledger, but only when the route has no outcome yet. An operator
  acceptance or rejection is authoritative and always overwrites it, and a later
  provisional write can never undo that decision.
- Completed runs do not write a route outcome at terminalization; the human
  decision does. This keeps "what actually happened" a single human-sourced fact
  rather than two writers racing.
- The provisional write is best-effort and swallowed on failure: the ledger is
  evidence about routes, never authority over work.

## 2026-09-27 - Usage is provider-reported and never fabricated

- The provider-neutral harness carries a turn's usage only when the provider
  reported it. A provider that reports nothing yields no usage field, and a run
  shows "not reported" rather than a zeroed total.
- Provider-reported cost (`totalCostUsd`) is passed through untouched. The
  product never prices tokens it did not measure; app-side pricing via the
  LiteLLM rate table is a separate transcript-scan concern.
- A summed run total is `partial` whenever any turn was partial or lacked cost,
  so a UI can never present a partial sum as exact. This mirrors the same
  honesty rule as unknown values elsewhere in the product.

## 2026-09-27 - An execution budget bounds what was approved, and exceeding it is explicit

- The operator's call/spend ceiling lives on the immutable plan and is inside
  the plan fingerprint when set, so dispatch enforces exactly the bound that was
  approved. A plan with no budget keeps its prior fingerprint.
- The ceiling is checked before any lease is held or call is sent, in one shared
  `evaluatePlanBudget`, so both dispatch paths agree and a refused call never
  leaves a lease or dispatch record behind.
- A cost ceiling is enforced only against provider-reported spend; unreported
  cost never triggers it. A single call can still overshoot a cost ceiling
  because cost is known only after a turn — accepted and documented rather than
  guessed.
- Exceeding the ceiling requires an explicit, durable override with a reason. It
  lifts the ceiling for the plan; there is no silent bypass and no per-call
  override bookkeeping.


## 2026-09-30 - Claude SDK supplied by the operator

The operator explicitly selected a separately installed SDK while retaining Claude.
The SDK must not be a production dependency or bundled into release artifacts;
server runtime loads the operator-selected absolute SDK entry. Missing setup is
an explicit provider error. Native notices and artifact checks remain release gates.

## 2026-10-10 - Upstream V2 and native terminal evidence

The update pins upstream main at `784b5625f9e228cca8dd67e6e24e402325672544`.
The product uses that native V2 runtime, provider registry, persistence and
project store rather than maintaining removed v1 services. The custom bounded
review workspace, approved-plan dispatch, trusted Git checks, and human
acceptance remain authoritative.

An interrupt request or synthetic failure is not a provider acknowledgement.
Only an adapter-origin terminal callback records `providerTerminalObserved`;
writer release also requires the exact run/attempt/latest turn and quiescent
native background state. Pre-prompt rejection is a separate guarded receipt.
Ambiguous start RPC failures and old receipts without this evidence retain the
writer lease. Provider-reported usage/cost are passed through without estimates.

The separately supplied Claude SDK remains a dev-only dependency and a lazy
production import. Cursor SDK source support is retained, but its three
unresolved redistribution findings keep the strict release gate closed.
