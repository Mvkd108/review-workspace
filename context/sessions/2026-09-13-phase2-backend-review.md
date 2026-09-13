# Phase 2 (backend) — project-first review surface — 2026-09-13

Owner: continuation of `codex/t3-foundation` (implementation) and
`codex/t3-continuation-context` (context). Implementation commit `216fa3f20`.

## Outcome

The `/workspace` interface gains a server-derived, project-first review
backend. This is the backend half of Phase 2; the interface integration follows.

## What was added

- `ProjectReview` service (`apps/server/src/product/projectReview.ts`):
  - `overview(projectId)` → project + worktrees (canonical path, branch, short
    HEAD, dirty count, ahead/behind), runs per worktree (state, evidence
    staleness vs current git fingerprint, acceptance outcome), and attention
    items (awaiting-approval, blocked-on-question/permission,
    needs-recovery-decision, failed, stale-evidence, completed-but-unaccepted).
  - `archiveWorktree` / `restoreWorktree`: persisted read-and-restore flags
    (migration 9 `review_archived_worktrees`); archive validates the worktree
    belongs to the project's repository; never touches the worktree on disk.
- Git helpers (`apps/server/src/product/gitEvidence.ts`): `worktreeList`
  (porcelain), `currentBranch`, `headShort`, `dirtySummary`, `aheadBehind` —
  all native git with `shell: false`.
- Store: `saveArchivedWorktree` / `listArchivedWorktrees` /
  `removeArchivedWorktree` (typed `SqlSchema.findAll`).
- HTTP: `GET /api/product/projects/:projectId/overview`,
  `POST .../worktrees/archive`, `POST .../worktrees/restore`; all
  `EnvironmentAuthenticatedAuth`; error mapping (404 unknown project, 400
  unknown worktree).
- `ProjectReviewLive` composed in `server.ts` and in all five product HTTP
  integration test route layers.

## Path normalization

Git porcelain emits forward slashes on Windows; the store keys the archive by
canonical path (`canonicalPath` from product-domain). All comparisons in the
service canonicalize both sides.

## Tests

- `projectReview.test.ts` (3, live over a real temp Git repo + real worktree):
  worktree list + git state + run/evidence/attention linkage; archive/restore
  flags never touch disk and round-trip; blocked + awaiting-approval attention.
- `productHttp.integration.test.ts`: overview/archive for an unknown project →
  404 (route wiring + error mapping).
- Focused suites: product-store + projectReview + verification + credential
  redaction → 92 passed. Server + product-store typecheck clean (pre-existing
  suggestions only).

## Next recommended action

Interface integration: add the project rail (project → worktrees → review) and
the review surfaces to `/workspace`, reusing the new overview API, then Phase 3
state coverage + visual polish + browser verification.
