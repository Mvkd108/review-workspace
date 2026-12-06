# 2026-09-27 — Task 0: baseline secured, 62 uncommitted entries grouped into 5 local commits

Owner: `codex/t3-foundation` implementation at
`C:\Users\madha\projects\review-workspace-next`; handoff here.

## Why

The last audit found the successor worktree carrying 43 modified tracked files
and 19 untracked entries with nothing committed. A single interrupted step could
have lost a month of coherent slices. This session ran the focused checks,
grouped the work into coherent local commits with **no content lost**, and
recorded the remaining red checks. No PR or push was made. No worktree was
deleted, reset, or cleaned.

## Commit map (base `b978e3f80` → HEAD `49385c2e7`)

All 62 entries are committed; `12 + 7 + 17 + 18 + 8 = 62` matches the audited
count exactly. Every commit is on `codex/t3-foundation`.

| Commit | Concern | Contents |
| --- | --- | --- |
| `a656665f6` | Licensing & provenance | `LICENSE-APACHE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `licensing/`, `docs/internals/licensing.md`, `docs/oss-reuse-launch-pack.md`, `scripts/check-licenses.mjs` (`pnpm licenses:check`), `license: Apache-2.0` on the four new packages |
| `d80cc6dde` | Provider-neutral usage | `NormalizedUsage`, `summarizeRunUsage` (`packages/harness`), `turn.completed`/`turn.aborted` tokenUsage + totalCostUsd (`harness-t3`), createSession effort test |
| `4be40867d` | product-domain models | `routing.ts`, `frameworkRouting.ts`, `frameworkPresets.ts`, `budget.ts`, `browserCheck.ts` + tests and the pure-type threading they need |
| `7fefc49d6` | product-store + server | route ledger (migration 11), browser recipes/evidence (migration 12), budget override, `evaluatePlanBudget`, dispatch refusal before lease/send, stalled/force-terminate/edit-recovery, `BrowserChecks`+preview executor wiring |
| `49385c2e7` | web surfaces | Frameworks tab (presets, route suggest, reasoning effort, prior outcomes), Run budget/usage, Verify browser checks, recovery/stalled next actions |

One edit was needed before committing: `scripts/check-licenses.mjs` used named
`node:*` imports, which the repo's canonical-import lint rule rejects; converted
to namespace imports (`NodeFS`, `NodePath`, `NodeURL`, `NodeChildProcess`).

## Checks run and result

- product-domain `vp test run` — **124 passed** (13 files).
- product-store — **108 passed** (9 files).
- harness — **5 passed**; harness-t3 — **8 passed**.
- server `integration/productHttp.integration.test.ts` — **3 passed**.
- web (`@t3tools/web` unit) — **4303 passed, 1 failed** (see below).
- typecheck exit 0 for product-domain, product-store, harness, harness-t3, web,
  and server.
- targeted lint over the 51 changed source files — **0 errors**, 35 warnings.
- `git diff --check` clean; `vp fmt` clean after fixing one doc.
- `pnpm licenses:check` — **fails as designed**: 1272 production deps, 1263
  allowed, 8 reviewed (LGPL/MPL obligations), 1 unresolved
  (`@anthropic-ai/claude-agent-sdk`). Not hidden or relabelled.

## Unresolved failures (recorded, not fixed here)

1. **Web: `src/components/settings/ProviderSettingsForm.test.ts`** expects the
   old OpenCode `serverPassword` description ("Stored in plain text on disk.")
   while `packages/contracts/src/settings.ts` now says the env-var wording from
   the Phase-1 credential move. The test file and the contract are both
   **already committed** and untouched by the uncommitted set, so this is a
   stale-preserving red test on the committed baseline, not a regression from
   this checkpoint. Fix: update the test's expected description.
2. **License gate red** on the proprietary Anthropic SDK — an owner decision,
   tracked by Task 4.

## Wording conflict flagged

Two instructions disagree and both are live:

- `review-workspace/AGENTS.md` still says: *"The product is a coding-agent
  **review workspace, not an agent orchestrator**. Git and trusted gates are
  authoritative for change and merge-readiness claims. Never delete a registered
  worktree."*
- `context/LAUNCH_CONTRACT.md` (pivot freeze, 2026-09-01) supersedes the older
  observation-only freeze and defines the **Drive-and-Verify command center**
  that drives agent sessions: managed sessions, plan→approve→dispatch, one
  writer lease per worktree.

Resolution recorded in `DECISIONS.md`: the Drive-and-Verify contract governs the
product scope. The review-only AGENTS wording is stale and should be amended or
scoped to the review half, not read as forbidding the control half. The approved
workflow is preserved as-is: interpretation is separate from execution, only the
deterministic policy engine executes, final acceptance is never pre-approved,
one writer per worktree, and a worktree is never implicitly deleted or reset.
**Do not expand this into a general-purpose agent orchestrator** — the product
stays personal/local, project-first, and bounded to registered backends.

## First recommended action next session

Start Task 1 in a **separate checkout** (`packages/harness-t3/**`,
`apps/server/src/product/t3Runtime.ts`, `packages/product-store/src/ProductRun*`):
reproduce the Codex run that reaches `message-accepted` and then goes silent,
identify the first missing provider event, and fix the confirmed cause. Do not
revert another worker's edits and do not replace the T3 harness.
