# Session handoff — 2026-12-02

## Outcome

The owner retired the launch plan and set the goal: a tool that is good for
their own use and for team use, built on T3 Code toward parity.

- `LAUNCH_CONTRACT.md`, `PHASE0A_KILL_TEST.md`, and `kill-test/` moved to
  `context/archive/launch-plan/` with a README marking them historical.
- `scripts/check-context.mjs` no longer requires the contract.
- `PRODUCT.md` has a Direction section (personal, then team use; T3 Code
  parity) in place of the phase gates. Kept principles: Git and gates decide
  readiness, no implicit worktree deletion, reasons not scores, localhost-only
  until authenticated team access, fast shell and bounded diff rendering.
- `NEXT.md` lost the kill-test plan; team access is now roadmap step 3.
- `CURRENT.md`, `README.md`, `CHANGELOG.md` (Unreleased), and `DECISIONS.md`
  updated. Host messages no longer cite Phase 0b; registering with
  `kind: 'managed'` is no longer refused (the unit is stored as unmanaged and a
  thread can be started on it).

## Exact continuation point

`NEXT.md` step 1 (run Codex for real), then step 2 (approvals), then step 3
(team access with authentication).

## Amendment — plan documents deleted

The owner repeated that the launch plan is gone, so the archive was deleted
too, along with remaining references in DECISIONS (plan-only entries removed,
others reworded), PRODUCT, CURRENT, NEXT, README, and two code comments. Git
history still holds the old documents. Old CHANGELOG release notes are left as
they were written.
