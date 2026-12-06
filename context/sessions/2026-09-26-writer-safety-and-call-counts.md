# 2026-09-26 — Writer safety and preset call counts

## Changed

- In `review-workspace-next`, `ProductRunLive.terminalizeRun` now accepts an
  explicit lease-release choice. Force termination and terminal
  ambiguous-delivery recovery decisions retain the writer lease. Their run
  detail and the force-terminate control explain that provider stop is
  unconfirmed and the worktree stays locked. A fresh isolated worktree is the
  current safe continuation. An explicit provider-stop recheck endpoint and UI
  control inspect the original session. Only a reported terminal turn unlocks
  the old worktree; a silent or missing session keeps it locked.
- `expectedFrameworkCalls` now matches `buildFrameworkPlan` output: manual
  parity 1, balanced 2, full review 3 dispatched sessions. The builder's
  prompter label and preview state that the role is saved but not run by this
  path. No prompt-generation handoff is claimed.
- Updated the focused product-domain, product-store, web, and HTTP tests. The
  force-termination test verifies that a second writer cannot acquire the
  quarantined worktree. The workspace reloads the selected run after terminal
  decisions and provider-stop rechecks so the lock status updates immediately.
- Updated `context/CURRENT.md`, `context/NEXT.md`, and `context/DECISIONS.md`.

## Verification

- `pnpm exec vitest run` on the six focused suites: 72 passed.
- `pnpm exec vp run` typecheck on product-domain, product-store, web, and server: exit
  0. Product-store emits existing nonfatal Effect suggestions.
- `git diff --check`: clean.
- Targeted formatter check on the edited web files: clean. After the final UI
  refresh adjustment, the two affected web suites passed again (23 tests).

## Limits and first next action

The provider may stop later. The operator can recheck and unlock when the
original provider session reports a terminal turn; the new path has fake
harness coverage but no live provider or real-browser verification. Test those
cases next. Then implement a real, explicit prompter output handoff and measure its
call/token cost against the user's manual workflow. Browser verification,
live Codex stall reproduction, and the Anthropic SDK license decision remain
launch gates. All successor changes remain uncommitted alongside prior work;
do not discard or overwrite that work.
