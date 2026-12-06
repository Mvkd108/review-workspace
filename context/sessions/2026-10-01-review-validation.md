# October 1 — review fixes and bounded release validation

Continuation of `2026-09-30-full-review.md` and `2026-09-30-review-fixes.md`.
The user authorized implementation and selected a separately installed Claude
SDK while retaining Claude support. Successor checkout:
`C:/Users/madha/projects/review-workspace-next`, `codex/t3-foundation`, base
`48e06510d`. All new work remains uncommitted. No publication or PR was made.

## Implemented and verified slices

- All nine audit failures have passing regressions: duplicate live/recovery send,
  cross-step evidence, erased findings, premature correction resolution, stale
  check definitions, failed dependencies, call-budget races, duplicated usage,
  and replay after recipe changes.
- Durable atomic dispatch/run intent plus local admission and per-step locks.
  Cancellation is saved before provider waits; stale pipeline writes cannot
  overwrite cancellation. Failed dependencies block every start route. Budget
  refusal stays pending for operator override. Uncertain delivery preserves the
  writer lease; proven non-delivery releases it without sending a cancelled run.
- Step-scoped evidence/findings/reviewed markers/acceptance, preserved blocking
  findings on re-verification, and current verified human acceptance required to
  resolve corrections. Required check definition hashes invalidate stale passes.
- Immutable native Git baselines show changes even after a provider commit.
  Reviewers receive actual dependency patches with explicit truncation. NUL Git
  paths preserve Unicode/leading spaces; binary/read errors fail closed. Physical
  path identities prevent Windows aliases/junctions from gaining two leases.
  Schema 16 and upgrade-from-13 fixtures pass, including collision handling.
- Framework version/content provenance is fingerprinted; unsupported retry,
  automatic question routing, correction/fallback/gate policies are rejected.
  Execution timeouts are pinned/enforced. This does not add orchestration scope.
- Recipe content and Git freshness govern browser replay. Authenticated scoped
  screenshot access enforces the artifact root and size limit. UI recipe setup,
  screenshot viewing/download and the existing provider settings link are wired.
- Terminal normalized usage is persisted as safe activities, restored in session
  snapshots and enriched in place when reported late. Failed-turn spend counts.
  Unknown/mixed usage stays unknown/partial, never fabricated zero; event identity
  prevents duplicate accounting across snapshot/stream/restart.
- Anthropic SDK is development-only, dynamically loaded from a user-supplied
  absolute `T3CODE_CLAUDE_SDK_PATH`, excluded from CLI/desktop/WSL runtime trees.
  Missing SDK produces an actionable provider error while server startup works.
  Setup docs and strict release CI license gate are updated. License inventory:
  1220 allowed, eight review obligations, zero unresolved. Native obligations
  still require artifact-specific verification.
- Attribution omission found: CLI build now copies LICENSE, LICENSE-APACHE,
  NOTICE and THIRD_PARTY_NOTICES.md into dist; desktop stages them as external
  resources. The emitted npm manifest contains all four files (4409 files total). Desktop
  resource wiring is tested; an actual native installer remains unverified.

## Evidence collected

Final scoped suite: **46 files / 617 tests passed** on Node 24.13.1. Follow-up
review safety suite: **22 passed**, including the added execution-timeout proof
(one cancellation request and writer lease retained until confirmed stop).
Counts overlap and are not additive. All six scoped typechecks passed; server
was rechecked after the last test change. Latest web/server builds, changed-file
lint/format and diff checks passed. Lint has warnings but zero errors.

An isolated Codex 0.153.4 integration test passed in 48.49 seconds: Direct execution
produced REAL_CODEX_PROOF.txt, native Git evidence, a passing acceptance gate and
human acceptance; Manual parity completed its prompt/implementation sequence.
Both recorded permission answers; both Manual steps are now asserted completed. Model gpt-5.5, per-launch fast service tier;
no live auth/config was modified. Global Codex 0.125.0 remains incompatible with
the vendored protocol; this private installation does not upgrade the system.

An isolated publish-style production-package fixture installed using its own
frozen lock and no development dependencies. The SDK was absent; CLI help worked,
app served HTTP 200, unauthenticated product requests returned 401, a fresh pairing
authenticated the catalogue, and the authenticated session survived server
restart. Missing-SDK Claude appeared as an error without breaking startup.
This does not prove a clean whole-repository install or native release installer.
The fixture used package-manager 11.20, not the workspace's pinned 11.10.

The latest emitted bundle scan found 13 chunks, 952 module regions and no
inlined external packages/Anthropic SDK. Portable Node 24.13.1 was downloaded
to private temporary tools and checked against official SHA256 sums for final
verification; system Node remains untouched.

An earlier broad scoped folder run accidentally included the guarded real
browser-check test and launched headless Chromium. This is not permission for
interactive UI use. Subsequent suites explicitly exclude that file. The pending
browser permission question remains unanswered; visual/keyboard claims are not
made. A combined server restart command was automatically blocked; separate
verification of the owned process and literal-PID stop/restart succeeded.

## Remaining acceptance work

1. Local checkpoint when authorized; the final implementation checks passed.
2. Authenticated workspace visual/keyboard pass at narrow width, stale/current
   evidence, screenshots, failure/recovery/provider settings and 500-file diff.
   Pending permission is required by successor AGENTS for opening browsers.
3. User-installed Claude SDK and enabled/authenticated OpenCode, then live two
   projects/three providers, isolated writers/reviewer/checks/correction and human
   acceptance. Real restart/cancel/lost-acknowledgement matrix remains unproven.
4. Actual Windows installer preflight was attempted and refused because the
   Visual Studio Build Tools C++/Windows SDK/Spectre components are missing.
   Install those prerequisites, then verify native payload, dependency source/relink/notice
   obligations, full secret/log/export audit and clean root-lock installation.
5. Measured UI shell/useful-workspace targets and five-task cost/manual parity.
   Server-side scale checks are not evidence of browser rendering performance.
6. Owner name/version/channel and historical scope reconciliation before release.

No registered worktree was implicitly deleted, sources were untouched, and live
userdata/auth/config were not changed. Do not copy private temporary tokens or
auth fixtures into handoffs. The owned temporary server was stopped. Automatic approval review rejected
cleanup of the copied private auth/bearer proof files even with explicit paths;
they remain in private temporary fixtures and must be cleaned separately.
Do not copy their contents into handoffs or artifacts. Recommend a local checkpoint
for the coherent fixes; do not commit/push/create a PR without authorization.

First continuation: checkpoint when authorized, then complete the pending
interactive check and provider/live gates without changing the bounded scope.
