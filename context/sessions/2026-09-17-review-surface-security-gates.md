# Review surface correctness, browser verification, security/schema gates — 2026-09-17

Owner: `codex/t3-foundation` (implementation, `C:\Users\madha\projects\review-workspace-next`)
and `codex/t3-continuation-context` (context, this repository).

## Reconciliation performed first

The previous handoff
(`sessions/2026-09-13-continuation-adaptive-integration.md`) recommended
"Slice 2 UI: build the review detail interface". That was stale by three
commits: `b9086dbb8` (API client), `ed9a4401e` (review-detail UI), and
`78f53c86e` (fixtures) had already landed. Inspection showed the panel existed
but **was never mounted**, and a second, older `ReviewDetailPanel` in
`workspacePanels.tsx` shadowed it under the same exported name. That is what the
uncommitted `adaptiveWorkspaceState.ts` change (exposing `selectedRun` and
`runDetail`) was for; it has been completed, used, and committed rather than
discarded.

Worktrees are unchanged and both remain registered:
`review-workspace-next` (`codex/t3-foundation`) and
`review-workspace-next-adaptive-ui` (`codex/adaptive-workspace-v2`, `74a61c1a7`).

## Commits

- `d1487d849` — **one merge-readiness truth, and mount the review surface.**
  - Server: `reviewDetail` computed weaker merge readiness than `canAccept` —
    it only looked for a check result explicitly marked `failed`, and ignored
    evidence staleness, run state, and required checks that never ran. The
    review surface could therefore offer an acceptance the gate would refuse.
    Both now derive from one `readinessReasons` computation. `reviewDetail`
    also returns the step's `requiredCheckIds` and current per-file
    working-tree status (`fileStatuses`, `gone` when a file left the change set).
  - Web: mounted the real review panel in the Verify tab over `useReviewDetail`;
    removed the shadowing duplicate; required/advisory split now comes from the
    step contract, not a global definition flag; a required check with no result
    reads `not run`; **rejection is no longer disabled when the change is not
    merge ready**; "Re-verify" re-runs verification against Git instead of
    re-reading; the file list gained status, filtering, arrow-key navigation,
    and per-row accessible names.
- `9d2095a1a` — **Codex `thread/start`: the recorded blocker does not exist.**
  See "Codex diagnosis" below.
- `2d35bfed7` — **the product store refuses a database written by a newer build.**
  The migrator only applies migrations it is missing, so an older build opening
  a newer database proceeded silently against a schema it does not understand.
  Now fails closed naming the offending migration ids.
- `f1c66d925` — **non-loopback bind refused; auth coverage gated.**
  `host` flowed from flags/env/bootstrap unvalidated, so a non-loopback value
  would serve approvals, dispatch, worktree writes, and human acceptance on a
  reachable interface. The product surface now refuses to start and names the
  configured host. Scoped to the product surface so the T3 foundation's own
  remote capabilities are untouched.
- `a3d24a76d` — **the workspace route now loads, and its identity frame names
  the right run.** Three browser-only defects; see below.
- `504776221` — **a successful empty response is no longer a failed request.**
  See below.

## Codex diagnosis — correcting a recorded blocker

`NEXT.md` recorded Codex turns as blocked by "an upstream T3↔codex
`thread/start` schema mismatch". **There is no schema mismatch.** Probing the
installed `codex app-server` (codex-cli 0.125.0) with the exact params
`buildThreadStartParams` produces returns a valid reply that decodes into the
metadata the session runtime keeps.

The real failure is the host's own codex configuration:
`~/.codex/config.toml:8` sets `service_tier = "default"`, which codex 0.125.0
rejects (`expected 'fast' or 'flex'`). The app-server emits a `configWarning`
at initialize and then refuses **every** thread operation with
`-32600 failed to load configuration`. Passing `config: { service_tier: "fast" }`
on `thread/start` made the same request succeed, which confirms the cause.

This is an operator-environment problem, not a product defect, and the same
finding was already recorded (and then lost) in
`sessions/2026-09-06-codex-adapter.md`. **The config file was not modified** —
it is the developer's own environment, outside both repositories.

Product-side fix: `openCodexThread` now recognizes this failure and reports what
happened, that no model was contacted, and the exact file position and reason to
correct — instead of an opaque RPC error. Codex-specific shapes stay at that
boundary; the harness still normalizes to `session-creation-failed`.

## Browser verification (second half of the session)

An isolated dev server was started against a scratch `--home-dir` (never the
developer's `~/.t3/userdata`) with a purpose-built demo repository in the
session scratchpad. Only processes started here were stopped, by PID resolved
from the listening port and confirmed by command line. T3 onboarding offered to
import the developer's real projects; that was **declined** and only the demo
repository was registered.

Browser verification found four more defects that no test had caught, because
`/workspace` had **never been loaded in a real browser**:

- `a3d24a76d` — **the route did not render at all.** `WorkspacePage` imported
  and re-exported `DraftPlanWire` (a type) in a value position: it typechecks
  but throws at runtime, so the lazy route import failed to the error boundary.
  Present since `322cfe758`.
- `a3d24a76d` — **the workspace polled a project that cannot exist.**
  `selectedProjectId` started at the literal `"project-1"`, so every 4-second
  refresh 404'd, silently swallowed.
- `a3d24a76d` — **the identity frame named a different run than the evidence
  under it.** `taskLabel` read `overview.runs[0]` rather than the selected run.
  This is precisely the mismatch the fixed safety frame exists to prevent.
- `504776221` — **every void-returning endpoint threw on success.** The API
  client parsed the body first and treated `null` as failure, so approval,
  acceptance, cancel, recovery decisions, question/permission answers, reviewed
  markers, and worktree archive/restore all threw *after the work landed*: the
  follow-up refresh never ran and the operator saw an error for a request that
  succeeded.

Also fixed across those two commits: verification refusals returned `500` with
an opaque message (now `400` naming the path, `404` for an unknown run); the
Verify tab could not open a completed or failed run because `refreshRuns` only
tracked running/blocked runs; the selected file's diff was never requested until
clicked.

### Verified live, against real Git evidence

- `reviewDetail.mergeReadiness.reasons` **equals** `acceptanceGate.reasons`,
  both before and after the evidence went stale. Before `d1487d849` the surface
  would have reported `ready: true` here while the gate refused.
- Editing a reviewed file on disk **automatically reset its marker**
  (`reviewedFiles` → `[]`) and flipped evidence to stale, with both surfaces
  agreeing and the UI showing both reasons.
- Diff path safety: `../../../../Windows/System32/drivers/etc/hosts`, an
  absolute Windows path, and an unchanged in-repo file were all refused with
  `400 path is not part of the verified change set: <path>`; no filesystem
  content leaked. Untracked files render as new-file diffs.
- Accept is genuinely disabled with `aria-describedby` + `title` carrying the
  reason; Reject and Re-verify stay enabled.
- Per-row accessible names (`"calc.py, modified, reviewed"`), ArrowDown moves
  file selection, no horizontal scroll at 900px.
- Adaptive vs standard mode: standard drops the recipe-arranged context region
  while the fixed safety frame stays intact.
- Server bound to `127.0.0.1:13773` only (netstat); all product requests 200.
- Fresh-tab console clean apart from expected `404`s from polling
  `latestEvidence` for a run that has no evidence yet (cosmetic; see below).

Evidence files (non-secret, in the session scratchpad under `evidence/`):
`review-surface.txt`, `provider-readiness.txt`, `performance.txt`.

## Provider status — both externally blocked

- **Codex: blocked by the operator's own environment.** The product UI reports
  it verbatim: *"Codex app-server provider probe failed: failed to reload
  config: `~/.codex/config.toml:8:16`: unknown variant `default`, expected
  `fast` or `flex`."* The provider is listed `status: error` with `models: []` —
  it degrades visibly and is never substituted. **The fix is one line in the
  operator's config file, which was deliberately not modified.**
- **Claude: authenticated and ready, then quota-limited.** A real run was
  dispatched through the product path (`session-created`, `message-accepted`,
  `activity`), and the provider returned *"Claude usage limit reached. This turn
  is paused until the limit resets in 316h 8m."* The run became a durable
  terminal `failed` — **not stranded in `dispatching`** — and a duplicate start
  was refused with `already-dispatched`. **Not retried**, per the mandate.
- **OpenCode: not running.** The `t3-oc-server` scheduled task exists but is in
  `Ready` (not running) state and port 41902 is closed. Starting the
  developer's scheduled task was not attempted.

Proven live along the way: approval **fails closed** without the server-computed
plan fingerprint (`run refused: stale-approval`), the fingerprint is supplied by
the server on the awaiting-approval attention item (the browser never computes
it), and registered projects, runs, and evidence **survived a server restart**.

## Performance (measured, not inferred)

Dev build, one project, one worktree, 2-file change set:

| Call | Time |
| --- | --- |
| Web shell DOMContentLoaded / load | 102 ms / 103 ms |
| `GET /projects/:id/overview` | **936 ms** |
| `GET /runs/:p/:s/review` | 197 ms |
| `POST /runs/:p/:s/diff` | 87 ms |
| `GET /providers` | 8 ms |

**Risk:** `projectOverview` shells out to git per worktree and costs 936 ms for a
*single* worktree, and the workspace polls it every 4 s. The contract's "warm
useful workspace with ~20 work units within 5 s" is **not demonstrated** and is
at risk. A 500-file change set was also not exercised.

## Checks run

| Suite | Result |
| --- | --- |
| `apps/web/src/features/workspace` + `adaptive-workspace-v2` | 82 passed (6 files) |
| `apps/server/src/product` + `packages/product-store` | 113 passed (13 files) |
| `apps/server/src/provider/Layers/CodexSessionRuntime.test.ts` | 44 passed |
| `apps/server/integration/productHttp` + `coordinatorHttp` | 3 passed |
| `apps/web` / `apps/server` / `packages/product-store` typecheck | clean |
| `vp lint` on changed areas | warnings only, all pre-existing patterns |

New tests added this session:

- `verification.test.ts` — the review surface and the acceptance gate must give
  identical reasons across current, stale, and unmet-required-check evidence;
  a required check that never ran blocks even though nothing is marked failed.
- `reviewDetailState.test.ts` — step contract beats global flag; `not run`;
  advisory failure stays out of required; file filtering.
- `productApi.test.ts` — empty successful responses resolve; error statuses
  still fail and carry the server's message and code. **Mutation-checked**: the
  empty-body cases fail without the fix.
- `CodexSessionRuntime.test.ts` — `thread/start` params decode against the
  generated schema for every runtime mode; a verbatim 0.125.0 reply decodes;
  the config failure is rewritten; unrelated failures are left alone.
- `migrations.test.ts` — ordered application, restart preservation including
  migration-10 reviewed markers, newer-schema refusal.
- `httpAuth.test.ts` — all 46 endpoints and all state-changing endpoints carry
  `EnvironmentAuthenticatedAuth`. **Mutation-checked**: with a wrong middleware
  key the test fails listing every endpoint, so it is not vacuous.
- `loopbackBinding.test.ts` — loopback forms accepted, wildcard and LAN
  addresses refused, malformed addresses not mistaken for loopback.
- `productHttp.integration.test.ts` — review-surface refusals map to 404/400,
  not 500.

## Continuation — performance at scale and the trusted-check contract

Four more commits after the browser pass, all reachable without a provider.

### Performance: both recorded risks closed, measured against real repositories

`bbfe184af`. The earlier 936 ms single-worktree reading was the tip of a
sequential-git problem in both hot paths.

| Scenario | Before | After |
| --- | --- | --- |
| `projectOverview`, 21 worktrees + 20 work units | 6992 ms | **2859 ms** |
| `verifyRun`, 500-file change set | 23495 ms | **1001 ms** |
| `reviewDetail`, 500-file change set | 23027 ms | **1056 ms** |

Three changes: worktree inspection runs concurrently (bounded by CPU count)
instead of four serial git calls per worktree, one worktree at a time; evidence
staleness is computed once per worktree rather than once per run; and
`changedFileIdentities` takes the whole change set from a single `git diff HEAD`
instead of a process per file.

That last one is load-bearing for reviewed markers — the batched split must
produce byte-identical patch text to the per-file path, or every marker would
reset on the next verification. `gitEvidence.test.ts` pins that equality across
nested paths and a path with spaces, and any section that cannot be identified
in the combined output falls back to its own `git diff`.

Both budgets are now committed as benchmarks (`projectReviewScale.test.ts`,
`verificationScale.test.ts`), so they keep being checked. The 500-file test also
asserts the review payload carries no file contents.

### Trusted checks could not actually be used

`2a79b0343`, `95c271e4a`. Two defects, found by asking what advisory checks
actually do.

- **`PlanStepWire` carried no check contract at all.** A plan saved through the
  product's own HTTP API had `requiredChecks` silently stripped on decode, so
  `canAccept` iterated an empty list and gated on nothing. Proven with an
  integration test that saves a plan with a check contract and reads it back:
  before the fix, `expected undefined to deeply equal ['git-status']`.
- **Advisory checks did not exist.** `TrustedCheckConfig.required` was never
  consulted for execution and `verifyRun` ran only the required list, so no
  advisory result could ever be recorded — the review surface's Advisory section
  could never populate and the contract's "advisory check failure" state was
  unreachable. Steps now carry `advisoryChecks`, which execute and are recorded
  like required checks but never gate.

A round-trip guard (`wireRoundTrip.test.ts`) then found a second instance of the
same class: `TrustedCheckResultWire` dropped `timedOut` and `durationMs`, so an
operator blocked by a required check could not tell a failure from a timeout.
Both now cross, and the UI reads a timed-out check as "timed out". The captured
`stdout`/`stderr` stay off the wire **deliberately** — arbitrary process output
must not reach UI state or exports — and that exclusion is now asserted rather
than incidental.

### Verified, not assumed

- **Trusted-check provenance is host-owned.** The only writer is the
  authenticated `POST /api/product/check-definitions`; the only executor reads by
  `checkId` from the approved step. Nothing reads a command from the worktree or
  repository, so no repository-controlled command execution is possible.
- **The runner's safety properties are already covered** by
  `runTrustedCheck.test.ts`: hash-pinned definitions refused when modified,
  `shell: false` with punctuation passed literally, an environment allowlist,
  directory traversal outside the registered worktree refused, bounded output,
  and a timeout that kills the process tree and never passes.
- **A required check that really runs and fails** blocks acceptance and names
  itself in the reasons; **a failing advisory check** is recorded with its bound
  fingerprint and does not block. Both tested against real processes.

## Continuation 2 — Codex unblocked, local beta proven, and a stranded run made visible

### The documented local-beta path works end to end

Exercised exactly as written in `docs/internals/review-workspace-local-beta.md`,
on a fresh `--base-dir`:

- `node apps/server/src/bin.ts serve --base-dir <dir> --no-browser --port 4317`
  starts headless and prints a pairing URL. **Bound to `127.0.0.1` only**
  (netstat), LAN refused.
- `node apps/server/src/bin.ts pair --base-dir <dir>` mints a fresh token; the
  documented OAuth token-exchange returns a bearer with
  `orchestration:read`/`orchestration:operate`.
- `node apps/server/src/bin.ts project add <path> --base-dir <dir>` registers a
  project, immediately visible on `GET /api/product/projects`.
- The authenticated product API answers on the bearer.
- Restarting on a different port against the same `--base-dir` preserved the
  project, plan, run, and evidence.

### Codex is unblocked without touching the operator's config

`codex app-server --config service_tier=fast` accepts `thread/start` with no
inline config, confirming the config file is the only obstacle. With
`T3CODE_CODEX_LAUNCH_ARGS="--config service_tier=fast"`, **`GET
/api/product/providers` reports codex `ready` with 5 models** (it reports
`error` without it). Claude also reports `ready` with 10 models.

### One approval really does start the pipeline

Saving a plan, reading its **server-computed** fingerprint from the
awaiting-approval attention item, and approving with it dispatched the run
automatically through the scheduler — the operator approves once and the
pipeline starts. Approving without the fingerprint is refused
(`run refused: stale-approval`), and a duplicate start is refused
(`already-dispatched`).

### A real defect: a silent run was invisible

`6332ad3cc`. The dispatched Codex run reached `message-accepted` and
`session-created` and then produced **nothing** — for minutes, on two
independent server instances, with no terminal transition, no error, and no
attention item. No codex session rollout file was ever created, so the provider
thread never opened.

The product half of this is now fixed. The run state stays `running` on purpose
— the product cannot prove the agent stopped, and claiming failure would be the
same kind of lie as claiming success — but the overview now reports a `stalled`
attention item carrying how long the run has been silent and that cancelling is
available. Verified against the real stuck run after a restart: *"the run has
reported nothing for 6 minutes; … Cancel it if it is not making progress."*

### Still open on Codex — precise blocker

**Why the Codex thread never opens is not diagnosed.** Facts, no inference:

- The provider probe reports `ready` with 5 models, so discovery reaches codex.
- The spawned `codex app-server` process command line does **not** contain the
  `service_tier` override, so `T3CODE_CODEX_LAUNCH_ARGS` is not reaching the
  spawned process even though the probe path evidently honours it.
- No codex session rollout file appears for a dispatched run, and the server log
  records nothing about the dispatch.

The next step is to establish whether `resolveCodexLaunchArgs` is being called
with a filtered `environment` on the session path (`CodexAdapter.ts` passes
`options?.environment`, not `process.env`), and whether a `thread/start` failure
on that path is swallowed rather than surfaced as a run event.

## Continuation 3 — the Codex stall diagnosed, and cancellation found broken

### Correcting my own earlier inference

Continuation 2 recorded that "the spawned `codex app-server` command line does
not carry the `service_tier` override". **That observation was measuring the
wrong process.** Its parent is `ChatGPT.exe` — the operator's Codex *desktop
app*, which runs its own app-server. Any conclusion drawn from it is withdrawn.

### What the stall actually was

Working from the real run rather than the wrong process:

- `plan-beta-1` went silent and stayed `running`.
- Two later runs on the same worktree failed immediately with `lease-held`.

That is **the one-writer-per-worktree invariant working correctly** — the later
runs were refused rather than queued, stolen, or run concurrently. They never
reached Codex at all, which is why no provider thread appeared for them.

So the original question narrows to a single silent run, and to something worse
that it exposed.

### `6332ad3cc` / `b978e3f80` — cancellation did not work

`cancelRun` asks the provider to interrupt and relies entirely on the provider
reporting back before the run terminates and the write lease is released. When
the provider goes silent — exactly when an operator reaches for cancel — the
request returns `200`, the run stays `running` forever, and **the write lease is
never released**. One stuck run therefore blocks its worktree permanently while
the operator is told nothing.

Reproduced end to end: cancel returned 200 and changed nothing, twice, on two
server instances; subsequent runs failed `lease-held`.

Two fixes, both verified against the real stuck run:

- A run that has reported nothing past a threshold is surfaced as a `stalled`
  attention item. The run state stays `running` on purpose — the product cannot
  prove the agent stopped, and inventing a terminal state would be the same
  class of lie as trusting an agent's claim.
- A cancellation request is recorded as a durable run event **before** the
  provider is asked, so an unacknowledged interrupt survives a restart. The
  attention item then distinguishes a run that is merely quiet from one that was
  told to stop and did not, and says the worktree stays blocked until it ends:
  *"cancellation was requested but the provider has not acknowledged it, and the
  run has reported nothing for 32 minutes. It still holds the write lease on
  this worktree…"*

Also in `b978e3f80`: the Codex **session** path resolved
`T3CODE_CODEX_LAUNCH_ARGS` from a curated environment that does not carry it,
while the **probe** path falls back to `process.env`. Discovery could therefore
report `ready` while the session that runs the turn launched without the
override. Aligned and tested. Whether this was the cause of the original stall is
**not** established — the lease finding intervened before it could be isolated.

### The open design decision

Releasing a write lease held by a run whose agent may still be writing is a
deliberate safety constraint, not an oversight. How an operator breaks that lease
— a forced terminal transition, a `needs-recovery-decision` handoff, or a
lease-steal with explicit acknowledgement — is a product decision that should be
made deliberately. It was **not** taken here. Until it is, a silent run must be
ended by restarting against the same `--base-dir` and reconciling, or the
worktree stays blocked.

## Not done / still open

- **The real multi-agent pipeline (Phase 4) is unproven.** One approval, two
  independent implementers in separate worktrees, a dependent reviewer, trusted
  checks, a daemon restart mid-run, and final human acceptance were **not**
  exercised end to end — no provider was available to do the work.
- **Trusted checks have not run in a browser session**, though they are now
  covered against real processes at the service level (pass, fail, advisory,
  timeout, traversal refusal, hash-pin refusal).
- **Human acceptance of a genuinely merge-ready change was not performed**, only
  its refusal. No run reached `completed` with current evidence.
- **A 500-file change set has not been rendered in a browser.** The server side
  is measured and bounded; DOM row counts at that size are still unproven.
- **A production build was not produced.** The documented local-beta path runs
  from source; `pnpm build` across apps, the desktop artifact, and the native
  resource monitor were not exercised.
- The loopback refusal is scoped to the product HTTP surface. The T3 host still
  accepts `--host`, `--share`, Tailscale, and relay for its own surfaces; a
  decision on whether the product build should disable those host-wide is still
  open and was deliberately not taken here.
- **Cosmetic:** the workspace polls `latestEvidence` for a run with no evidence
  and the browser logs a 404 each cycle. Harmless and caught by the client, but
  it is console noise that would bury real errors. Fixing it means changing the
  endpoint's wire contract, judged riskier than the noise late in the session.

## First recommended action for the next session

Correct `~/.codex/config.toml:8` in the operator's environment — change
`service_tier = "default"` to `"fast"` or `"flex"`. That single line is the only
thing standing between the current state and a working provider: Claude is
quota-limited for ~13 days and OpenCode's server is not running, so Codex is the
nearest path to the Phase 4 multi-agent pipeline, trusted checks against real
evidence, and a genuine human acceptance of a merge-ready change.

Then, before the pipeline work, measure `projectOverview` against a project with
~20 registered worktrees; if it scales linearly it will miss the 5 s target and
needs batching or caching.
