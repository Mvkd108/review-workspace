# Harness implementation — October 3, 2026

The user explicitly authorized implementation with multiple agents after the
harness plan. Work remains local on successor `codex/t3-foundation`, committed
HEAD `48e06510d`. Preserve the previous uncommitted changes and temporary pointer
files; no commit, push, PR or publication was authorized or performed.

## Implemented scope

- Provider worker: exact durable-operation delivery/terminal/session inspection,
  provider runtime version and optional clean Git baseline, honest subscription
  token completeness and missing child-agent usage, background event authority.
- Domain/store worker: immutable consumption ledger, matched comparison and
  five-category pilot rules, migrations 17–18, pinned version/effort/baseline
  metadata and coordinator-overhead lookup; server-derived app capture and tests.
- UI worker: custom Consumption tab, manual attestations, app run capture,
  condition reuse, unknown-aware provider metrics and paginated reports.
- Primary: authenticated wire/HTTP endpoints, dispatch metadata and operation
  recovery guards, provenance/truncation integration regressions and handoff.

Capture includes linked correction ancestry and descendants, preserves failure
and retry costs, derives task/check identities, and reads exact human acceptance,
current Git evidence and current trusted readiness. No model or trusted command
is run by capture. Manual evidence remains operator-attested. Subscription
dollars are not inferred; a token pass cannot establish unknown quota parity.
Unknown effort/version/baseline, omitted planner/subagent usage, unfinished runs,
shared sessions or ledger truncation prevent a passing comparison.

## Verified evidence

- Capture/domain/store: **49 tests / five files**, both package typechecks,
  changed-file format, lint and diff checks passed.
- UI: **44 tests / three files**, web typecheck, format and diff checks passed;
  lint passed with warnings. No integrated browser verification.
- Harness/consumer: **42 tests / four files** (16 operation/cancellation,
  eight translation, seven contract, 11 consumer), both harness typechecks,
  formatting, scoped production lint and diff checks passed.
- Primary operation recovery: **46 tests / one file** passed.
- Authenticated product HTTP integration: **three tests / one file** passed,
  including manual provenance spoof refusal, subscription-dollar rejection,
  missing-plan refusal and truncated-ledger false-pass prevention.
- Host interrupt: **five selected tests / one file** passed; 58 unrelated
  cases were not run. Production lint passed. Whole-file test lint reports two
  inherited manual-runtime errors in the unchanged stale user-input callback
  test; no new runtime lint error was introduced by the interrupt regression.
- Final server typecheck passed. The six scoped typechecks cover domain, store,
  harness, harness-t3, server and web. Root six-file formatting and lint passed
  with existing warnings. Advisory context validation and diff checks passed.
- Fresh real Codex isolated test failed with local HTTP connection reset after
  a long cold import. It proves neither a new successful run nor parity. No
  retries/extra live calls are being launched while final checks contend for
  local resources. October 1 remains the latest successful Codex Direct/Manual
  evidence.

The final disjoint suites above total **189 tests across 15 files**. Earlier
rechecks and the SDK/create-session/stream checks are not added to that total.
This is scoped implementation evidence; no repository-wide suite was run.

## Additional safety behavior and practical limits

Stop-request projection can mark an orchestration turn interrupted before the
native provider has stopped. The adapter now exposes no terminal receipt until
a persisted native session is quiescent; ProductRun cannot release the writer
from request intent. Queued operations lacking a linked turn and superseded
operations cannot send an unscoped stop. Background terminal/question/permission
events trigger operation-scoped refresh instead of directly changing state or
persisting unrelated usage. The scan uses current time and refreshes active
streams so silent deadlines and delayed projection state can resolve.

Orchestration turn IDs cannot safely be substituted for provider-native turn IDs.
The host checks the active turn before session interruption, but an asynchronous
provider-session switch race has not been proven atomically eliminated. Preserve
the live cancellation/restart/lost-ack acceptance gate. Completed-run consumers
can retain idle subscriptions until the provider/server stream ends; this is a
resource-lifecycle follow-up, not evidence of cost parity or fresh live safety.

## Remaining work

The implementation slice is reviewable locally. Suggested checkpoint title:
`feat(product): record matched consumption and require operation-linked stop proof`.
Do not stage the mixed backlog or four temporary pointer/proof files blindly.
No commit/push/PR was made. Run real five-category manual/app
measurements rather than fabricate them. Claude external SDK configuration is
unset; the historical OpenCode endpoint is unavailable. Browser permission and
installer prerequisites remain outstanding. No launch-ready claim, automatic
learned routing, optimizer, new Rust runtime or arbitrary computer use was added.
