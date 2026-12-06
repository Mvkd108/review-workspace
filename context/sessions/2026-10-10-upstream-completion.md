# Latest T3Code source applied — October 10, 2026

The user requested the latest T3Code update and then said continue. Source
integration is applied to `C:/Users/madha/projects/review-workspace-next` on
`codex/t3-foundation`. It targets upstream main
`784b5625f9e228cca8dd67e6e24e402325672544` from October 9; observed latest stable
was v0.0.45, not a new stable release claim.

## Preservation and Git state

Before application, all 102 saved changed/untracked file hashes, original HEAD,
and empty index were rechecked. No concurrent modifications were found.
The prior custom work is merged into the update, and all four private proof
pointers retain their original hashes. HEAD stays
`48e06510d43e95290bf4e48aeb48311e1496c9a3`; the active index stays empty. This is
an uncommitted source update, not a completed Git merge on the user's branch.

Private recovery commit: `7638ad993ce360e3c0a1bb758726479473f64edb`, ref
`refs/review-workspace/backups/20261009-before-upstream`. Literal recovery copies,
manifest, original index/HEAD and binary integration patch remain in
`C:/Users/madha/AppData/Local/Temp/review-t3-upstream-20261009-880d9dabcd2f4f98984a13c46908fc6b`.
The source-only snapshot excludes private pointer contents.

Retained integration worktree:
`C:/Users/madha/projects/review-workspace-next-upstream-20261009`.
Verified source tree `11dd5f84de8c08f7412cf38837544f1fd3f611ec` is retained at
`refs/review-workspace/integrations/20261009-verified-tree`. An alternate-index
comparison confirmed the applied source matches that tree. Windows case-only
Dns/DNS and Sql/SQL reference-directory changes were backed up and applied
explicitly; upstream reference sync is the only change to `.repos`.
No registered worktree was removed, and original `sources/` remains read-only.

## Implemented integration

- Native V2 replaces deleted v1 services. `packages/harness-t3/src/backend.ts`,
  `T3Harness.ts`, and `translate.ts` preserve exact command/run/attempt/turn
  identity. Normalized events trigger scoped inspection rather than minting
  terminal proof or usage by themselves.
- `apps/server/src/product/t3Runtime.ts` uses the native provider registry,
  project store, orchestration, session manager, Git and persistence. Existing
  approved-plan dispatch, consumption, writer safety, Git verification, and
  human acceptance are retained.
- `nativeStopEvidence.ts` requires exact native terminal acknowledgement,
  quiescent provider state and no background work. An interrupt request or
  synthetic failure cannot mint this receipt. Guarded pre-prompt rejection is
  explicit; ambiguous failed RPCs conservatively retain the writer lease.
- Old durable-dispatch, vertical-slice and HTTP integration fixtures now use
  native V2 deterministic replay with temporary databases/worktrees. Live
  Codex fixtures require an explicit `T3_REAL_CODEX_HOME`; they never fall back
  to ambient user credentials.
- Custom `/workspace`, review, approval, consumption, and adaptive GUI remain.
  Provider package moves and upstream MCP scope changes are integrated.
- Effect 4.0.1/TypeScript 7.0.2 and the pinned pnpm 11.10.0 lock are integrated.
  Custom HTTP/SQL imports and memory-store fixtures follow upstream. SHA-256
  fingerprint behavior is preserved. A previously unevaluated Effect test now
  executes its assertions.
- Claude SDK remains dev-only, lazy-loaded from the operator-supplied entry.
  A type-only import prevents accidental eager loading in the built CLI.
  All four notices are preserved in server, desktop, CLI archive and npm
  platform packaging. Upstream native Cursor staging is retained.

## Validation

Focused suites in the isolated integration passed. Counts overlap where a
focused follow-up reran a file; do not add them into a claimed unique total.

- Core: 92 tests / 7 files; additional domain/store: 182 / 19 files.
- Harness V2: 31 / 4 files; web selected suites: 67 / 5 files.
- Packaging: 100 / 4 files; server product/SDK selected suites: 60 / 8 files.
- Native stop evidence: 5; guarded start rejection: 5; native ingestion receipt
  distinction: 1 selected test.
- Durable native restart and vertical slice: 2; production runtime HTTP: 1.
- Upstream foundation migration/importer: 6 / 3 files using test databases.
- Scoped harness/domain/store/harness-t3/contracts/web/scripts typechecks pass.
  Final server typecheck exits 0 with no errors or warnings after correcting
  three fixture-composition sites. The deterministic HTTP test was rerun and
  passed; upstream advisory suggestions remain.
- Targeted lint/formatting and fork delta whitespace checks pass. Whitespace in
  unchanged upstream dependency patch files is not attributed to this fork.
- Isolated web and server production builds pass. Built CLI `--help` succeeds
  with Claude SDK resolution deliberately blocked; this proves module loading,
  not full server boot or provider authentication.

Active frozen-lock installation completed in 8m 41.7s with lifecycle scripts
disabled. Effect's compiler patch was applied locally. Active server production
build and scoped server typecheck exit 0; the four focused native runtime files
pass all 8 tests. Active built CLI loads with Claude SDK resolution deliberately
blocked (exit 0). Active web build passes in 1m 49s (8450 modules); the generated
manifest includes the custom workspace route. Existing large-chunk warnings
remain. A post-build alternate-index check confirms exact source identity with
`11dd5f84de8c08f7412cf38837544f1fd3f611ec`; active index is still empty and HEAD
is unchanged. System Node is 24.21.0; no system prerequisites were upgraded.

Strict license audit: 1394 production dependencies, 1382 allowed, 9 reviewed,
3 unresolved Cursor SDK packages. All 12 notice checks pass. The gate remains
closed: redistribution permission is not established by the package notices,
and no permissive override was invented.

## Remaining gates and next checkpoint

No browser/native GUI exercise, live-provider turn, user-database migration,
SEA executable, installer, publication, push, PR, or active-branch commit was
performed. Two opt-in live tests were skipped. System Node 24 is below the
upstream SEA builder's Node 25.7 requirement; installer verification remains
open. Native dependency lifecycle rebuilds were not run during installation.
Provider-reported terminal receipt is not stronger OS process-kill evidence.
No cache, token, subscription or spending savings are claimed.

The source update is complete. Prepare an explicitly authorized commit strategy
preserving upstream ancestry plus local
custom work, using the retained recovery and integration objects. Do not stage
the mixed active working tree wholesale or include private proof pointers.
Resolve Cursor redistribution before any release. Keep the existing isolated
live/browser/installer and operator-attested affordability gates in NEXT.md.
