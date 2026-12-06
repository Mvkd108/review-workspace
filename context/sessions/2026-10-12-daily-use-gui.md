# October 12 — daily-use GUI, reliability and local launch

## Scope and outcome

The operator authorized the application-improvement roadmap and continuation.
Implementation remains in `C:/Users/madha/projects/review-workspace-next`.
This slice completes the practical first-run/navigation/retry journey and fixes
project isolation and duplicate keyboard submission. It does not complete the
real account pilot, spending comparison or installer/release roadmap.

Add project uses the existing Chats project-creation flow. Settings & accounts
opens the provider panel. Native project titles are optional through the existing
harness/HTTP contract and fall back to the folder name; storage and identities
are unchanged. Review chrome consumes existing app palette variables, retaining
Jaali Ink fallback. The composer and settings retain upstream controls.

Plan-run history failures preserve the preview with an explicit retry. Failed
project/account reads have retry controls, and unavailable providers cannot send.
Plan/run reads are fenced against project changes and superseding requests.
Project changes clear legacy conversation/plan/run state; late coordinator replies
are ignored. Reconciled legacy runs must belong to the current project overview.
A synchronous sending ref prevents repeated keyboard sends. Splitting provider
selection at the first slash preserves namespaced model IDs.

Four small server compiler fixes widen replay placeholders to their existing
transcript type and map PubSub/Deferred branch results to void. These were exposed
by the scoped server typecheck; no new telemetry behavior or dependency was added.

## Files in this slice

- `apps/web/src/features/workspace/WorkspacePage.tsx`
- `apps/web/src/features/workspace/WorkspacePage.lifecycle.test.tsx` (new)
- `apps/web/src/features/workspace/WorkspacePage.test.tsx`
- `apps/web/src/features/workspace/WorkspaceShell.tsx`
- `apps/web/src/features/workspace/workspace.css`
- `apps/web/src/features/workspace/workspacePanels.tsx`
- `apps/web/src/features/workspace/adaptiveWorkspaceState.ts`
- `apps/web/src/features/workspace/adaptiveWorkspaceState.test.ts`
- `apps/web/src/features/workspace/productApi.ts`
- `apps/web/src/features/workspace/workspacePresentation.ts`
- `apps/web/src/features/workspace/workspacePresentation.test.ts`
- `packages/harness/src/service.ts`
- `packages/harness-t3/src/T3Harness.ts`
- `packages/harness-t3/src/createSession.test.ts`
- `packages/product-store/src/http.ts`
- `apps/server/scripts/record-muse-msp-replay-fixture.ts`
- `apps/server/scripts/record-pi-rpc-replay-fixture.ts`
- `apps/server/src/background/HostPowerMonitor.ts`
- `apps/server/src/resourceTelemetry/NativeTelemetryClient.ts`

## Verification

Final focused tests: **130 passed across 16 files**:

- Web: 76 / eight files (page lifecycle/page/state/notification/API/templates/
  affordability/presentation).
- Affordability domain/store: 14 / two files.
- Operation inspection and native stop evidence: 22 / two files.
- Project-title adapter/create-session and HTTP authentication: seven / two files.
- Host power and native telemetry: 11 / two files.

Web, harness-T3 and server typechecks pass. The initial default-heap server run
exhausted memory; the final run with an 8 GB heap passes after the four fixes.
Scoped lint passes with existing warnings; scoped diff-check passes. Final web
production build and server pack pass; fresh web assets are staged into desktop's
server client directory. No repository-wide test/build/check was run.
The context handoff check also passes after updating CURRENT, NEXT and this note.

Isolated Electron daily-use checks pass: first-run links, keyboard skip without
hash-router navigation, Direct default/no planning call, account retry, saved
project title/search, history outage/retry, foreign-project run exclusion, chosen
palette, light/dark/narrow layouts, project retry, provider settings and Chats
round-trip. Final notification regression passes top-centre placement, concurrent
sessions, exact project/run navigation, question/plan-preview display, dismissal,
deduplication and timeout; authenticated live feed returned 200. Both runs record
zero page errors and zero product POSTs. Product reads were controlled fixtures;
no real provider turn or account switch was exercised.

Evidence under `C:/Users/madha/AppData/Local/ReviewWorkspace/`:

- `daily-use-preview-20261012/result.json` and final screenshots.
- `daily-use-notification-preview-20261012/result.json`.
- `daily-use-web-final-20261012.log`, `daily-use-server-final-20261012.log`,
  `daily-use-server-typecheck-20261012.log`, `daily-use-lint-20261012.log`.
- `check-daily-use-20261012.cjs` and notification check script.

The preliminary `failure.png`/`failure.txt` in the preview directory record an
earlier test selector timeout, superseded by the final passing result. Do not
present them as final product evidence.

## Backup and local source app

Node's built-in SQLite backup opened the existing source database read-only and
produced a WAL-aware snapshot. Restoring to a new private probe file passed
`PRAGMA quick_check` and schema equality (241 schema entries). Original database
was not replaced. Evidence: `daily-use-recovery-20261012/result.json`, with private
backup/probe files beside it. This proves integrity/readability, not an application
restore or migration. These databases may contain local chats; keep them private.

Private launcher: `Start-ReviewWorkspace.ps1`; Desktop shortcut:
`C:/Users/madha/Desktop/Review Workspace (Local).lnk`.
The same launcher was invoked successfully. Captured Electron PID **44184** has
window title **Review Workspace (Alpha)** and nonzero native window handle.
Correction: the operator subsequently supplied a blank-window screenshot. These
process checks did not prove rendering; final server packing had removed the
staged web client. Actual-screen recovery is recorded in
`2026-10-12-blank-launch-fix.md` and supersedes the initial launch claim.
Loopback backend port **3774** returned HTTP 200 (listener PID 24288).
Home: `C:/Users/madha/projects/review-workspace-next/.t3-review-app`, with separate
Electron profile and automatic updates disabled for this source build. The app
is left open. Evidence: `daily-use-launch-20261012.json` and
`daily-use-launch-result-20261012.json`. No installer was built.

## Provider and redistribution evidence

The operator requested searching existing files under madha. Metadata-only search
found `C:/Users/madha/.codex/auth.json` and
`C:/Users/madha/.claude/.credentials.json`; no second regular authenticated profile
was identified. An old temporary Codex test auth file is not second-account proof.
Credentials were not read/copied. `claude auth status` reports authenticated;
Codex login status reports ChatGPT authentication with a temporary
`service_tier=fast` override. Personal config still contains unsupported
`service_tier=default`; it was not edited. No model turn was sent.

Strict license audit still exits 1: 1,382 allowed packages and three unresolved
Cursor SDK packages (`@cursor/sdk`, Linux x64 and Windows x64 at 1.0.35).
All 12 notice checks pass. Existing release CI already includes the strict gate.
No bypass, release, installer, publish or cost-saving claim was made.

## Checkpoint and continuation

Branch `codex/t3-foundation`, HEAD
`48e06510d43e95290bf4e48aeb48311e1496c9a3`, index empty. Existing mixed upstream/
custom changes and registered worktrees remain. No commit/push/PR was requested.
Before-change files: `daily-use-backup-20261011/`; final 19-file SHA-256 verified
snapshot: `daily-use-source-20261012/manifest.json`. Both are private outside Git.
Do not stage the full mixed tree or include proof databases in a checkpoint.

First next action is obtaining separately authenticated second profiles and
running the real isolated continuity pilot. Then collect the five-category manual/
app receipts and finish redistribution, migration/recovery, performance and
installer gates. Learnable routing and computer-use expansion remain evidence-gated.
