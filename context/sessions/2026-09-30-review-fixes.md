# September 30 — authorized review fixes

Superseded continuation: `2026-10-01-review-validation.md` records completed
implementation, final checks and remaining acceptance gates.

The operator authorized implementation after the full review. Work is in
`C:/Users/madha/projects/review-workspace-next`, branch `codex/t3-foundation`,
base `48e06510d`; changes remain uncommitted. No registered worktree was deleted,
no synced source or live database was modified, and no release is claimed.

## Completed slice and evidence

- Shared admission lock prevents parallel allocation from overshooting call budgets;
  per-step delivery locks serialize live start and recovery. Successful dependencies
  are required. Cancellation is persisted before provider waits and cannot be
  overwritten by a stale scheduler pass. Budget refusal remains pending for override.
- Evidence/findings, reviewed markers and human decisions are step-scoped. Schema 14
  preserves legacy decisions and unscoped markers without applying them to siblings.
  Findings survive re-verification. A correction link is intent; verified human
  acceptance on current Git evidence is needed to resolve a blocking finding.
- Required check definitions and browser recipe hashes invalidate older passes.
  Plan usage is aggregated once; run summaries/handoffs select their session events.
- Operator chose separately installed Claude SDK, retaining Claude support. SDK moved
  to devDependencies, runtime loader supports an absolute T3CODE_CLAUDE_SDK_PATH,
  packaging excludes SDK, release CI runs strict licensing gate. User setup updated.
- Focused slice check: 6 files / 78 tests passed. Strict license inventory now passes:
  1220 allowed, 8 review-obligation packages, zero unresolved; notices pass. This does
  not prove the emitted release artifact or satisfy its native notice/source obligations.

## Active next slice

Native Git baseline capture, committed-change verification, exact dependency patches
for reviewer handoffs, unusual Git paths, further cancellation/budget/recovery tests,
then bounded framework policy truthfulness and release artifact/UX/live gates. New
schema 15 baseline work is not yet validated. Server test helper typing is being fixed;
the production changes have passed their scoped typechecks before this next slice.

## Still external gates

Node 24.13.0 remains below requested ^24.13.1. Installed Codex protocol mismatch and
OpenCode listener/auth need isolated validation. Scope remains the bounded review
workspace from LAUNCH_CONTRACT; no new agent orchestrator scope is inferred.
