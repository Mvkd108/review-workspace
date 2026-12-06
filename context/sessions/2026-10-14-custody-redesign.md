# October 14 — "Chain of custody" review UI redesign

## Request and direction

The operator asked for a full rework of the review UI with creative freedom, using
the Taste skill (https://github.com/leonxlnx/taste-skill). Its current v2 skill and
references (tells, type, colour, layout, motion) were read from the repository.
Taste targets marketing pages, not app screens, so its procedure was applied
selectively: an idea taken from the subject, tokens first, five far-apart type
sizes, tone steps instead of hairlines, no tracked-caps micro-labels, one live
signature element, and screenshot critique loops.

The idea comes from the product's own rule — agent claims never advance work, only
Git evidence and the operator do. That rule becomes the visual grammar:

- **Solid marks** are proven by Git or by the operator.
- **Hollow marks** are only claimed (an agent saying it finished, unverified or
  stale evidence, acceptance of an earlier revision).

The evidence ledger is promoted from a side panel to a five-link **chain of
custody** spine across the top of every screen: Plan → Run → Changes → Checks →
Acceptance. Each link is also navigation (Plan & approval, Run activity, Review
changes). Waiting is amber, failure red, live runs show a moving accent sweep
(static under reduced motion). The brand mark is one solid square beside one
hollow square.

## Implemented scope

Active repository: `C:/Users/madha/projects/review-workspace-next`.

- `workspacePresentation.ts`: `evidenceLedger` replaced by `custodyChain(facts)`
  with marks `open | live | waiting | claimed | fault | proven`. Completion by an
  agent is `claimed`, never `proven`; stale evidence demotes reviewed/checked/
  accepted links to `claimed`; missing checks or empty change sets never prove.
- `workspacePresentation.test.ts`: rewritten for the chain (same invariants).
- `WorkspaceShell.tsx`: frame + rounded sheet layout; side nav reduced to
  Overview, New task, Templates, Worktrees, Usage & budget; custody spine with
  key; overview headline answers "what needs me?" (attention count, attention
  label, required next action, or "Nothing needs you") at display size; project
  initials and branch-tree worktrees; project search appears only past four
  projects or while a query exists; inspector holds Needs you, Evidence on file,
  and Task setup. Shell props unchanged.
- `WorkspacePage.tsx`: idle overview is a "desk" of two lanes (Describe a change
  / Start from a template) plus a Repository state list (branch, folder,
  uncommitted count, ahead/behind, head). The layout toolbar shows only when the
  adaptive surface is shown. New task puts the composer first as a writing
  surface; the template route is a quiet line below. Unused Empty imports removed.
- `adaptive-workspace-v2/AdaptiveWorkspaceSurface.tsx`, `components.tsx`: only
  `data-aw` styling hooks added (identity, status, evidence, claims, context,
  panel). No behavior change.
- `workspace.css`: rewritten. Tokens still defer to `--app-theme-*`, so saved
  palettes win. Segoe UI Variable Display/Text. Badges become filled pills;
  verified evidence is a solid-edged surface, agent claims a hollow ring.
  Responsive at 1199px and 760px, reduced motion and forced colors handled.

## Verification

- `vp test run src/features/workspace src/features/adaptive-workspace-v2`:
  12 files, 150 tests pass. `tsc --noEmit` passes for apps/web.
- `vp fmt` on the seven changed files; `vp lint` shows only pre-existing
  effect-dependency/index-key warnings in WorkspacePage.
- Visual: a sandboxed dev server (`T3CODE_HOME` in %TEMP%, auto-bootstrapped
  project) driven by headless Edge via playwright-core. Real overview, New task,
  Templates, Worktrees, Usage captured in light and dark. Fixture states
  (awaiting-approval, running, completed-unverified, waiting-on-question,
  accepted) captured at 1440/1024/420 through a temporary `/rw-preview` route,
  which was then deleted; `routeTree.gen.ts` was confirmed byte-identical to its
  prior state. Zero page errors in every capture.
- Evidence and before/after screenshots:
  `%LOCALAPPDATA%/review-workspace/custody-redesign-20261014/`.
  Pre-change copies of the shell, CSS and page:
  `%LOCALAPPDATA%/review-workspace/custody-redesign-before-20261014/`.

`pnpm dev` ran `pnpm install`, which rewrote `pnpm-lock.yaml`'s mtime; its content
is byte-identical to `review-workspace-next-upstream-20261009/pnpm-lock.yaml`.
No dependency was added. No commit, push, provider turn, or worktree change.

## Next action

Rebuild web assets and stage them into the desktop client (pack then stage, per
the October 12 launch fix), then confirm the redesign in the real desktop window.
Inner panels (Templates builder, Usage form, plan/run/verify panels) inherit the
new tokens but keep their original layouts; a second slice could recompose them.

## Rebuild and desktop staging (same day)

- `apps/web`: `vp build` passes; output contains the custody CSS.
- `apps/server`: `node scripts/cli.ts build` (tsdown pack, then copies the web
  client) — `apps/server/dist/client` now holds the redesign. Desktop serves from
  that path (`DesktopEnvironment.clientAssetsDir`); no desktop source changed.
- The private launcher `%LOCALAPPDATA%/ReviewWorkspace/Start-ReviewWorkspace.ps1`
  and its research/evidence folder no longer existed (the Desktop shortcut pointed
  at a missing file). The launcher was recreated: checks the staged client entry,
  sets `T3CODE_HOME` to `review-workspace-next/.t3-review-app`, clears
  `VITE_DEV_SERVER_URL`/`ELECTRON_RUN_AS_NODE`, starts `apps/desktop` Electron with
  a Normal window.
- Launched via the shortcut's exact command (Electron PID 32004, window
  "Review Workspace (Alpha)"). A PrintWindow capture shows the Chats screen
  rendering with the project, so the renderer is not blank. Navigation into the
  Review view was not driven (posted clicks do not reach Chromium and the
  computer-use grant resolves to the separately installed T3 Code), so the
  redesigned review screen in the desktop window is not yet visually confirmed.

The research originals remain in Downloads (research pack, gallery, 223-pattern
library, mockups). The adaptive engine assessment is in the next section.

## Adaptive engine — current use (assessed, not changed)

- Facts are built live in `adaptiveWorkspaceState.ts`; the surface renders a
  deterministic recipe. `evaluateCandidate(undefined, …)` means the model
  shadow path is never exercised.
- Recipe `prominence` (featured/normal/compact) is computed but not rendered;
  adaptation only changes block order/region inside the overview card.
- The decision trace (why a block moved) is never shown.
- Operator controls exposed: Adaptive/Standard and reset only. Block pins and
  preferred view exist in `operatorControls.ts` but only the unrouted gallery uses
  them; overrides are not persisted.
- Measurement events go to `noopEventSink`; nothing records whether adaptation
  helps.

## Adaptive engine revamp (built, same day)

The operator approved the five-item revamp. AI-suggested layouts remain off.

- `adaptive-workspace-v2/layoutStory.ts` (new): `layoutStory(trace, overrides)`
  turns the highest-priority non-supporting rule into a templated sentence and a
  custody focus; `leadBlockId(recipe)` picks the first featured block, skipping
  next-action. No model or recipe text reaches the sentence.
- `generateRecipe.ts`: P150 fires for any complete run whose evidence is not
  current. Before, a finished run with no captured evidence matched no verify
  rule. `policies.ts` generator version bumped to `adaptive-generator-2`.
- `operatorControls.ts`: `unpin-block` action.
- `AdaptiveWorkspaceSurface.tsx`: renders the why line (`data-aw="why"`), wraps
  blocks with `data-aw-block`/`data-prominence` (`lead` for the lead block),
  folds compact blocks into `<details data-aw="compact">`, and, when
  `onOverride` is passed, shows pin controls. Blocks in the critical region or
  held there by `mustPlaceInCriticalRegion` get no controls.
- `workspace/layoutLog.ts` (new): per-project overrides
  (`rw.adaptive.overrides.v1.<projectId>`), event log (`rw.layout-log.v1`, last
  2000), JSON export. All storage access is try/catch; failures change nothing.
- `adaptiveWorkspaceState.ts`: loads overrides on project change,
  `applyOverride` reduces, saves and logs `mode-changed`/`arrangement-overridden`;
  `onEvent` logs surface events (`surface-shown`, `required-action-selected`).
- `WorkspacePage.tsx`: passes `onOverride`/`onEvent`; toolbar has "Reset layout"
  and "Export layout log".
- `WorkspaceShell.tsx`: the focus link gets `data-lead` (12px bar with a halo).
- `workspace.css`: why line, lead panel edge, compact rows, pin controls (shown
  on hover/focus, always on touch).

Verification: `tsc --noEmit` passes; `vp test run src/features/workspace
src/features/adaptive-workspace-v2` — 14 files, 158 tests pass (new: layoutStory,
layoutLog, unpin, surface no-pin-on-safety-block). Lint shows no new findings in
changed lines (existing ones are present upstream). Headless Edge on a temporary
`/rw-preview` route: lead links Plan/Checks/Changes/Acceptance match the story;
clicking "Keep next action near the top" pinned it and the why line gained "Your
pins are applied." Zero page errors. Route deleted; `routeTree.gen.ts`
byte-identical to its backup. Screenshots:
`%LOCALAPPDATA%/review-workspace/adaptive-revamp-20261014/`.

Not done: `review-completed` events are not logged (the accept/reject callbacks
lack the facts fingerprint). Compact prominence is rare in current rules, so the
fold is seen only in empty-workspace and agent-working states. The desktop
window still has not been visually checked by me.

## UI polish from the mkdir.directory survey (built, same day)

The operator asked what mkdir.directory (30 inspiration galleries, mostly
marketing sites) suggests for the review UI. Four fixes came from our own
screenshots, plus a collapsible sidebar from Navbar Gallery. All are implemented:

- **Next action stated once.** The status frame's "Next:" line, the duplicate
  "Verify" button (when the next-action button already verifies), and the
  `next-action` block's render were removed. The block stays in recipes (it is
  not safety-bound); the surface skips it because the fixed frame always shows
  the label as a button or badge, and the live region still announces it.
- **Tighter project card.** Project name and branch are on one line, with less
  padding. At 1440×900 the focused diff moved from about y=840 to y=690.
- **Quiet "Needs you".** No counter at zero; one line: "Nothing waiting on you."
- **Collapsible sidebar.** A topbar toggle shrinks the sidebar to a 64px icon
  rail (nav icons with titles, project initials, attention count as a corner
  dot), persisted in `rw.sidebar.collapsed`; desktop widths only.

Verification: `tsc` passes; 14 files, 159 tests pass (new: next action rendered
once). Headless Edge screenshots (full/rail, light/dark, 420px) show zero page
errors: `%LOCALAPPDATA%/review-workspace/ui-polish-20261014/`. The preview route
was deleted and `routeTree.gen.ts` matches its backup. Rebuilt and staged into
`apps/server/dist/client`.

Dev-server note: killing the sandbox server leaves a stale lock in its
`T3CODE_HOME`; the next start refuses ("already running"). Use a fresh temp home
(this run used `%TEMP%/rw-home2`).
