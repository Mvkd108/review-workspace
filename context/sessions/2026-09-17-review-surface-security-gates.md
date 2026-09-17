# Review surface correctness + security/migration gates — 2026-09-17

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

## Checks run

| Suite | Result |
| --- | --- |
| `apps/web/src/features/workspace` + `adaptive-workspace-v2` | 77 passed (5 files) |
| `apps/server/src/product` + `packages/product-store` | 113 passed (13 files) |
| `apps/server/src/provider/Layers/CodexSessionRuntime.test.ts` | 44 passed |
| `apps/server/integration/productHttp` + `coordinatorHttp` | 3 passed |
| `apps/web` typecheck (`tsgo --noEmit`) | clean |
| `apps/server` typecheck | clean (pre-existing suggestions only) |
| `packages/product-store` typecheck | clean |
| `vp lint` on changed areas | warnings only, all pre-existing patterns |

New tests added this session:

- `verification.test.ts` — the review surface and the acceptance gate must give
  identical reasons across current, stale, and unmet-required-check evidence;
  a required check that never ran blocks even though nothing is marked failed.
- `reviewDetailState.test.ts` — step contract beats global flag; `not run`;
  advisory failure stays out of required; file filtering.
- `CodexSessionRuntime.test.ts` — `thread/start` params decode against the
  generated schema for every runtime mode; a verbatim 0.125.0 reply decodes;
  the config failure is rewritten; unrelated failures are left alone.
- `migrations.test.ts` — ordered application, restart preservation including
  migration-10 reviewed markers, newer-schema refusal.
- `httpAuth.test.ts` — all 46 endpoints and all state-changing endpoints carry
  `EnvironmentAuthenticatedAuth`. Mutation-checked: with a wrong middleware key
  the test fails listing every endpoint, so it is not vacuous.
- `loopbackBinding.test.ts` — loopback forms accepted, wildcard and LAN
  addresses refused, malformed addresses not mistaken for loopback.

## Not done / still open

- **Browser verification and screenshots** were not reached in this session.
  Every state-coverage claim in `NEXT.md` Phase 3 remains unproven in a real
  browser.
- **Real multi-agent OpenCode pipeline (Phase 4)** not re-run this session.
- **Claude provider diagnostic** not run this session.
- **Performance measurements** (shell < 2 s, warm workspace < 5 s, 500-file
  bound) not measured this session.
- **Packaging / clean local-beta startup** not re-verified this session.
- The loopback refusal is scoped to the product HTTP surface. The T3 host still
  accepts `--host`, `--share`, Tailscale, and relay for its own surfaces; a
  decision on whether the product build should disable those host-wide is still
  open and was deliberately not taken here.

## First recommended action for the next session

Browser verification: start an isolated dev server against repository-local
state, walk the review surface and the adaptive workspace at ~900px and a normal
desktop width, exercise keyboard-only navigation, capture screenshots for the
launch states listed in `NEXT.md` Phase 3, and check the console for errors and
for any secret in rendered output.
