# October 11 — session notification pill

## Request and implementation

The operator requested a transient top-centre pill, using their Muesli project
as a UI reference, when concurrent sessions need input/permission or finish.
Implementation is in `C:/Users/madha/projects/review-workspace-next`; this
context repository and synced `sources/` remain separate. Muesli was read-only.

The house Base UI toast system supplies a separate session manager/provider,
three visible pills, nine-second timeout with hover/focus pause, swipe/dismiss
and an Open session action. Generic toasts keep their previous positioning.
Native chat alerts now include subagents and new request IDs in the same run.
Existing sound, OS notification, archive and active-chat suppression remain.

Product runs use `GET /api/product/session-activity`, protected by the existing
authenticated middleware and read scope. It loads durable plans/runs and the
blocked session's latest matching request identity. It never scans Git, invokes
providers, reconciles or returns prompt/transcript text. Projects with missing
Git directories can still supply notification metadata. Explicit project IDs
scope runs and approval targets; unregistered projects are omitted.

One non-overlapping poll runs five seconds after the previous response across
all registered projects, including while on Chats or a different project. Failed
reads clear the baseline; old alerts do not replay on reconnect, initial load or
notification re-enable. Changed request IDs remain distinguishable even if the
state/detail are unchanged. Workspace-run pills require a visible focused app;
the existing native-chat OS notification behavior is unchanged.

The validated workspace search uses `workspaceProjectId`, `planId`, `stepId`
and an alert identity. Clicking selects the existing run on the overview or
opens its current plan preview. A URL supplies no approval authority; the fresh
overview supplies the fingerprint. No notification action executes a mutation.

## Source scope

- Web: `components/ui/toast.tsx`, `ThreadNotificationCoordinator.tsx` and its
  main/badge tests, `components/settings/SettingsPanels.tsx`, `routes/__root.tsx`,
  `routes/workspace.tsx`, `features/workspace/WorkspacePage.tsx`, `productApi.ts`,
  and new `ProductNotificationCoordinator.tsx` / `.test.tsx`.
- Server: `product/http.ts`, new `product/sessionActivity.ts` / `.test.ts`.
- Contract: `packages/product-store/src/http.ts`.
- No dependencies, native desktop code, provider implementation or credentials
  changed. No registered worktree was deleted.

## Verification

- Eight focused web files: 99 passed.
- `sessionActivity.test.ts`: one durable-store scenario passed, covering
  project/request/session isolation, legacy explicit-target fallback, permission,
  completion, absent Git paths and omission of prompts/acceptance/check claims.
- `packages/product-store/src/httpAuth.test.ts`: four passed, walking every API
  endpoint's authentication declaration.
- Web/server typechecks pass. Initial server diagnostics exposed a missing
  handler Effect context; providing the already-bound services fixed it.
- Scoped lint and diff-check pass; existing warnings remain plus the intentional
  route-selection effect warning. No repository-wide check was run.
- Web and server production builds pass; web assets were staged into the
  desktop server's client folder after both builds finished. The final server
  source formatting adjustment was whitespace only.
- Isolated Electron checks pass for centred placement, light/dark/narrow views,
  simultaneous projects, exact project/run navigation, displayed questions,
  dismissal, unchanged-state deduplication, the nine-second automatic timeout
  and opening the current plan preview without approving it.
  The live authenticated activity endpoint returned HTTP 200. The scenario used
  intercepted product fixtures: zero product POSTs and zero page errors.
  Private evidence: `%LOCALAPPDATA%/ReviewWorkspace/notification-preview-20261011`;
  screen-check script: `%LOCALAPPDATA%/ReviewWorkspace/check-notification-pill.cjs`.
  Preliminary harness attempts needed a route reload, a visible toast hover
  target, a displayed plan ID and the plan-run-history read fixture. The latter
  exposed an existing unhandled read rejection when the fixture returned 404;
  the final scenario supplies the actual endpoint's empty-history response and
  passes with zero page errors. Window resizing uses the exact Playwright-owned
  window handle. No live-provider proof is inferred from this fixture pass.

The isolated app is closed through its owned handle. No user desktop process
was stopped or restarted: the previous captured PID 33848 had already exited.
The production assets are ready for the user's next normal app launch. No
installer or release claim follows from a local build.

## Recovery and checkpoint

Before edits, eleven existing implementation files were copied to
`%LOCALAPPDATA%/ReviewWorkspace/notification-backup-20261011`.
The earlier upstream/UI work is preserved. Branch `codex/t3-foundation`, HEAD
`48e06510d43e95290bf4e48aeb48311e1496c9a3` remains unchanged; nothing staged,
committed, pushed or published. A coherent checkpoint is appropriate after this
slice, but preserve the earlier uncommitted integration and snapshot the slice
before staging anything. No Git write was requested by the operator.

The final fifteen-file source snapshot and SHA-256 manifest are in
`%LOCALAPPDATA%/ReviewWorkspace/notification-source-20261011`. The complete
mixed working tree remains unstaged; no unrelated changes were reverted.

## Remaining

Live provider/account sessions, system-level workspace-run notifications,
installer/distribution and token-parity measurement were not exercised. The
existing three Cursor SDK license blockers remain independent release gates.
