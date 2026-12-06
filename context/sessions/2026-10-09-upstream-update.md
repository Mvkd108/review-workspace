# Latest T3Code source update — October 9, 2026

User request: pull the latest T3Code and update our project. This note records
the preparation state. Application and final validation continued after midnight
in `2026-10-10-upstream-completion.md`, which is the authoritative continuation.

Active successor: `C:/Users/madha/projects/review-workspace-next`, branch
`codex/t3-foundation`, original committed HEAD `48e06510d`. Upstream main was
fetched and pinned at `784b5625f9e228cca8dd67e6e24e402325672544`, October 9.
GitHub's latest stable release was v0.0.45 (`6c8fed35dded9ff71c5b46807125457acbb76be6`);
the source update intentionally uses the newer main revision.

## Preservation and working location

The active checkout had 102 changed/untracked files and an empty index.
Backup folder:
`C:/Users/madha/AppData/Local/Temp/review-t3-upstream-20261009-880d9dabcd2f4f98984a13c46908fc6b`.
It holds literal copies, SHA-256 manifest, binary working diff, original index,
and original HEAD. Private pointer contents are not reproduced in this handoff.

Source-only recovery snapshot: `7638ad993ce360e3c0a1bb758726479473f64edb`,
`refs/review-workspace/backups/20261009-before-upstream`. This is a private recovery
object, not a commit on the user's active branch. Four `.t3-review-*` proof pointer
files were excluded; their original files remain untouched.

Integration worktree:
`C:/Users/madha/projects/review-workspace-next-upstream-20261009`, detached at the
recovery snapshot with an uncommitted merge of upstream main. It is retained;
no registered worktree may be deleted implicitly.

## Migration

Upstream deletes v1 orchestration/provider adapters and uses native V2 services,
domain events, run attempts, provider threads, and provider turns. The custom
harness/backend and host are being ported to that surface. The review workspace
route and product-specific durable flows stay in place. Effect 4.0.1 and
TypeScript 7.0.2 replace the earlier beta/native-preview dependencies; custom
package typecheck scripts and scoped HTTP/SQL imports follow upstream.

Memory-store fixtures now use the upstream SQLite layer's `:memory:` filename.
Persisted synchronous fingerprint contracts retain the same SHA-256 behavior.
The new compiler found a plain Vitest callback returning an unevaluated Effect;
it now uses `it.effect`, and its real assertions pass.

Separately supplied Claude SDK support and all four attribution files survive
the new provider/CLI/archive/npm/desktop packaging paths. Latest upstream native
Cursor staging is retained. SDK remains dev-only and external in production.

## Intermediate checks

- Core: 92 tests / 7 files; additional domain/store: 182 tests / 19 files.
- Harness V2: 31 tests / 4 files, including new event trust-boundary checks.
- Web selected settings/workspace/API/consumption/review tests: 67 tests / 5 files.
- Packaging: 100 tests / 4 files, including Cursor emitted-package loading.
- Server product/SDK selected tests: 60 tests / 8 files.
- Scoped harness, domain, store, harness-t3, contracts, web, scripts typechecks pass.
- Server typecheck still needs v1 integration fixtures ported to V2.

Pinned pnpm 11.10.0 installed the lockfile with lifecycle scripts disabled in the
isolated worktree; a full workspace dependency install is still finishing.
Effect's compiler patch was applied to the isolated TypeScript installation.
Use direct Node tool entrypoints: `pnpm exec` unexpectedly attempts a full
workspace auto-install after a filtered install.

Strict licensing and changed-file lint were initially blocked by dependencies
omitted from the selective install. Do not bypass either gate. No live-provider,
browser, SEA executable, installer, publication, push, PR, or user-branch commit
is claimed. System Node 24 is below the latest SEA builder requirement.

## First continuation

Finish V2 durable native-terminal receipt and no-start failure proof, migrate
the five old v1 integration fixtures, pass scoped server checks, then apply the
validated merge result to the active checkout after verifying saved identities.
Amend CURRENT/NEXT/this session with the actual applied result and limitations.
