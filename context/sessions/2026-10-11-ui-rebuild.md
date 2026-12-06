# October 11 — research-led Review Workspace UI

The operator asked to inspect Downloads and apply all relevant harness/UI
research to the Review Workspace GUI. Implementation is in
`C:/Users/madha/projects/review-workspace-next`, not the archived frontend in
this context repository. Preserve both repositories' accumulated work.

## References inspected

Downloads remains untouched. Relevant archives/PDFs were copied/extracted under
`%LOCALAPPDATA%/ReviewWorkspace/ui-research-20261011`:

- `harness-docs-tokens-mockups.zip` and its identical `(1)` copy: research
  markdown, Jaali Ink tokens, three palettes, 55 components, three original
  mockups and five contact sheets.
- `harness-gallery-with-index.zip`: 199 catalogued screenshots across 40 products.
- `harness-ui-research-pack.pdf` and identical `(1)` copy: 21 pages. Page 9
  rendered/visually inspected for cross-product patterns and the Jaali table.
- `review-workspace-ui-library.zip`: the older 50-pattern reference.
- `review-workspace-ui-library-v2.zip` and `review-workspace-ui-library (1).zip`:
  223 patterns in 13 areas, source notes, batches, priorities and layout guidance.
  The two v2 pattern catalogs have identical SHA256
  `DCB3563991F149D7FA20405224025C8690BA29957899FEA196A67D8AEED69262`.
- `review-workspace-ui-patterns.pdf`: 135 pages. Page 122 rendered/inspected
  for Git-review layout and decision notes.

All three original mockups and all five gallery contact sheets were visually
inspected. Catalogs/patterns are references, not a promise to implement 223
features. No vendor screenshot, external font, or new UI dependency ships.

## Result and boundaries

The Jaali Ink shell has warm stone/ink themes, a project/worktree rail, focused
task/review navigation, a Needs you inbox and four separate evidence facts:
agent finished, changes reviewed, required checks, and human acceptance.
This applies the library's RW08-04 principle: reported completion cannot imply
review/check/acceptance success. Empty required-check/file lists never turn green;
stale evidence invalidates review/check/acceptance claims.

The working task, plan approval, run, diff, verification, acceptance, templates,
usage and worktree controls remain connected. New task navigation sends no model
request. Existing chat/project history and account settings keep their storage.
Chats links to Review Workspace and the workspace links back. The review route
owns its navigation; the outer Chats sidebar is hidden there and restored on
return, preserving saved sidebar preferences and global navigation services.

Invalid/missing product data is an error, not an empty success. The native
desktop client now uses the existing primary-origin and desktop bearer helpers;
the previous relative request hit the packaged HTML fallback and published an
undefined provider catalog. The shared transport rejects that response, including
for approval mutations, while retaining successful empty POST responses.
Late responses from the prior project/run cannot repaint the active selection.

The native display name and visible sidebar/title branding are Review Workspace.
Profile/protocol/application identities remain unchanged. Chat composition and
upstream setup/settings components retain their existing implementation. No
Rust/Tauri/WinUI migration, installer, automatic acceptance, new backend workflow,
account login, live provider turn or cost-parity claim is included.

## Source scope and recovery

Changed/new source files:

- `apps/web/src/features/workspace/WorkspaceShell.tsx`, `workspace.css`,
  `workspacePresentation.ts`, `workspacePresentation.test.ts`.
- `apps/web/src/features/workspace/adaptiveWorkspaceState.ts` and its new tests.
- `apps/web/src/features/workspace/WorkspacePage.tsx`, `productApi.ts`,
  `productApi.test.ts`.
- `apps/web/src/components/AppSidebarLayout.tsx`,
  `apps/web/src/components/sidebar/SidebarChrome.tsx`, `apps/web/index.html`.
- `apps/desktop/src/app/DesktopEnvironment.ts`, `DesktopAppIdentity.test.ts`.

Pre-UI copies are in `%LOCALAPPDATA%/ReviewWorkspace/ui-rebuild-backup-20261011`.
The fourteen final source files and SHA256 manifest are copied to
`%LOCALAPPDATA%/ReviewWorkspace/ui-rebuild-source-20261011`. Pre-slice Git recovery
remains `refs/review-workspace/slices/20261010-project-accounts`.
The real Git index/HEAD were not changed, and nothing was committed, pushed or
submitted as a PR. Never commit app data; the two owned local app homes are
excluded in the successor's local `.git/info/exclude`.

## Validation

- Seven focused web files: 89 tests pass (presentation, project-state boundaries,
  page, review-detail state, adaptive surface, overrides, product transport).
- Two desktop identity/environment files: 15 tests pass.
- Web typecheck passes; scoped lint passes with existing warnings; scoped
  whitespace checks pass.
- Fresh production web build and desktop pack pass. Client assets are copied
  into `apps/server/dist/client` without deleting registered worktrees or user
  data. A Windows asset-copy/build overlap was corrected by doing those steps
  sequentially; final builds use `--emptyOutDir false`.
- Final isolated Electron visual checks pass: light, dark, New task, 900-pixel
  compact and approximately 390-pixel narrow layouts, Chats round-trip,
  populated project/worktree/attention test responses, and unavailable data.
  No page errors or product POST mutations occurred. The screenshot and JSON
  results are under the private research folder's `ui-preview/`; the dark
  preview was opened in Codex. Windows display scaling can round narrow content
  bounds by a pixel; the check permits two pixels and separately rejects
  overflow of the review shell.
  The earlier screen checks caught and fixed the native transport
  crash and duplicate/clipped layout rather than treating screenshots as proof
  merely because they were generated.

Private check scripts/logs/screenshots are outside Git. Test-only HTTP responses
exercise populated projects/attention and unavailable overview data without
seeding the user's database. The isolated check home is
`review-workspace-next/.t3-ui-check-20261011`, with its own Electron profile.
No runtime is started against `~/.t3/userdata`.

The previous owned October 10 desktop PID 35572 had exited. The rebuilt user
desktop was launched with its existing `.t3-review-app` home and Electron profile,
with auto-update disabled and port 3774 requested. Captured PID, launch time and
private logs are in `%LOCALAPPDATA%/ReviewWorkspace/launch/desktop.json`.
Captured user-app PID is 33848; its native title is **Review Workspace (Alpha)**,
and the backend root on port 3774 returned HTTP 200 after launch.
Only the isolated test profile's onboarding flag was set for screen checks;
the user profile's setup/account choices were not modified. The test app was
closed through Playwright's owned app handle. No registered worktree was deleted.

## Next action

Use the updated desktop's Review Workspace entry and evaluate the actual review
workflow on a real project. Keep the separate-account/history and token-parity
pilots from the October 10 handoff explicit and isolated. Preserve the upstream
integration and uncommitted custom work when preparing the next authorized Git
checkpoint. Installer/distribution and the existing Cursor license blockers
remain separate gates.
