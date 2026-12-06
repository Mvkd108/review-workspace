# October 12 — blank source desktop fixed

The operator supplied a screenshot of an entirely blank app. The prior report
incorrectly treated a titled native window and HTTP 200 as successful GUI launch.
Native Windows inspection reproduced the blank renderer at `t3code://app/`.

## Cause and fix

`apps/server/dist/client` was absent. The final server pack ran after client
staging, and the pack configuration uses `clean: true`; the attempted Vite build
flag did not preserve this pack output. Electron serves the production renderer
directly from that folder, separately from backend HTTP readiness. The earlier
isolated GUI checks preceded the final server pack and could not catch it.

Restored the existing `apps/web/dist` into `apps/server/dist/client` with a
non-deleting copy, then reloaded the existing app. Its Chats screen rendered with
the existing project/chat. Opened Review Workspace and inspected the actual
Windows screen showing overview, project/worktrees, Needs you and evidence trail.
No data reset, database replacement, credential change or provider turn.

Changed only the private local launcher:
`C:/Users/madha/AppData/Local/ReviewWorkspace/Start-ReviewWorkspace.ps1`.
It checks the built web entry, stages assets before opening Electron, refuses
copy failures with a visible message, and clears ambient `VITE_DEV_SERVER_URL`.
The Desktop shortcut already targets this launcher and needs no replacement.
Previous launcher retained as `Start-ReviewWorkspace.before-assets-fix-20261012.ps1`.
No implementation source/dependency changed. No server/web rebuild needed.

The repo already has a canonical `apps/server/scripts/cli.ts build` path which
packs first and then copies the built web client; future source builds should
use it. Do not pack again after staging or after final renderer validation.

## Verification and remaining scope

Built index references its entry asset; file existence assertions pass. Launcher
PowerShell parsing has zero errors, and invoking the repaired launcher succeeds.
It uses the existing source profile and single-instance app. Original captured
PID 44184 stays open on the rebuilt Review Workspace screen at port 3774.

A separate clean-start Electron check uses a private home and unmodified product
reads, without intercepting endpoint responses. Evidence is under
`C:/Users/madha/AppData/Local/ReviewWorkspace/blank-window-fix-20261012/`.
Its final `result.json` passes: Review renders, zero page errors and zero product
POSTs. `cold-start-review.png` shows the rendered UI. Only the owned test app is
closed; the user's app remains open. No live model work is sent.

The earlier 130 tests/typechecks/builds remain their original scoped evidence;
they were not rerun for a local staging/launcher fix. Real second-account
continuity, spending parity and three Cursor SDK redistribution findings remain
open. No commit/push/PR/installer or registered-worktree removal. Preserve the
mixed tree and private backups, and check rendering after the final build step.
