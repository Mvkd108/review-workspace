# Versioning and rollback

## Versioning

- Semver, `0.x` during beta. Breaking changes bump the minor.
- `@review-workspace/conductor-schema` is versioned independently of the
  review contract and carries a document-level `schemaVersion` constant that
  must match the npm version and the JSON Schema (`pnpm
  --filter @review-workspace/conductor-schema test` locks it).
- Framework versions are store-allocated ordinals and immutable; every run
  pins the framework version it started with. A schema bump ships its types,
  JSON Schema, OpenAPI document, and contract tests in the same commit.

## Storage

Host-owned data lives in the `--data-dir` (default: the OS application-data
directory). The SQLite database carries an explicit `PRAGMA user_version` and
applies ordered migrations in transactions. A database newer than the host is
refused rather than guessed at.

## Rollback procedure

1. Stop the host.
2. Restore the previous release's files.
3. Start the host. If the database is newer than the restored host, it is
   refused; restore the database too, or accept the newer schema by upgrading
   the host instead.
4. Worktrees, agent sessions, and provider threads are never touched by a
   rollback; they live outside host storage.
