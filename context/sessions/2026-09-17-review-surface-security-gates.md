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

## Not done / still open

- **The real multi-agent pipeline (Phase 4) is unproven.** One approval, two
  independent implementers in separate worktrees, a dependent reviewer, trusted
  checks, a daemon restart mid-run, and final human acceptance were **not**
  exercised end to end — no provider was available to do the work.
- **Trusted checks were never executed against real evidence** (the demo step
  declared none), so `requiredChecks` pass/fail/stale behaviour is covered only
  by focused tests.
- **Human acceptance of a genuinely merge-ready change was not performed**, only
  its refusal. No run reached `completed` with current evidence.
- **The ~20-worktree performance target is unmeasured** and at risk (above).
- **A 500-file change set** was not rendered; pagination is implemented and
  unit-tested but not measured.
- **Packaging / clean local-beta startup** not re-verified this session.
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
