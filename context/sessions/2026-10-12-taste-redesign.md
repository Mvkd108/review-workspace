# October 12 — Taste/shadcn review UI refinement

## Request, skills and design read

The operator requested improving/redesigning the app using UI guidance, naming
Taste and shadcn, and installing missing skills. Relevant missing skills were
installed with the existing skill-installer helper into personal Codex skills:

- `C:/Users/madha/.codex/skills/design-taste-frontend/SKILL.md`
- `C:/Users/madha/.codex/skills/redesign-skill/SKILL.md`
- `C:/Users/madha/.codex/skills/minimalist-skill/SKILL.md`
- `C:/Users/madha/.codex/skills/shadcn/SKILL.md`

Sources: [Taste repository](https://github.com/Leonxlnx/taste-skill) and
[official shadcn skill](https://github.com/shadcn-ui/ui/tree/main/skills/shadcn).
The curated GitHub API listing was rate-limited; direct public skill downloads
worked. Skills are installed personally, outside product source. Provenance/file
hashes: `%LOCALAPPDATA%/ReviewWorkspace/taste-redesign-skills-20261012.json`.

Reading this as a calm, compact desktop developer workspace, evolving the existing
Jaali Ink review shell and shadcn/Base UI component system. Design variance 3,
motion 1, density 6. No new animation package, image assets or design system.
Taste's core skill explicitly excludes dense dashboards; its marketing-specific
rules do not govern this surface. Used the app redesign audit, restrained
minimalist direction and official component APIs instead. Kept existing Lucide,
system fonts, saved palette choices, navigation, approvals and evidence authority.

The shadcn CLI's read-only info confirms Vite, Tailwind v4, `base-mira`, Base UI,
Lucide and existing components. Read docs for Empty, InputGroup, ToggleGroup,
Select and Button. No component overwrite, preset switch, project dependency or
lockfile update. The lockfile timestamp remains October 10.

## Implemented scope

Active repository: `C:/Users/madha/projects/review-workspace-next`.

- `apps/web/src/features/workspace/WorkspaceShell.tsx`: house InputGroup search,
  clearer heading/context, neutral local-workspace icon, concise attention/evidence
  copy, model setup only on task/plan screens, removed duplicate budget action and
  promotional serif signoff. Keeps existing navigation and project/worktree actions.
- `workspace.css`: readable type/rhythm, larger navigation rows, selected-project
  surface, quieter empty notices and less nesting. Removed obsolete input-restyling,
  budget/signoff CSS. Existing scoped tokens, responsive and forced-color behavior
  remain. No new global theme or caller styling on Button/Select/ToggleGroup.
- `WorkspacePage.tsx`: house ToggleGroup and Select for layout/run selection, model
  items with human-readable account/model labels, associated coordinator label,
  Skeleton loading and an actionable idle card. The full adaptive safety surface
  remains when approval/attention/evidence/error/selected-plan state needs it.
- `WorkspacePage.lifecycle.test.tsx`: updates component mocks and two real behavior
  cases: template navigation sends no model request; pending approval prevents the
  idle card from replacing safety controls.

Chats, provider settings and upstream onboarding keep their existing components.
This slice refines the Review UI and its entry/task journeys; it does not rebuild
every upstream screen or change safety/backend/provider behavior.

## Verification and launch

Final 33 tests across page lifecycle/page/presentation pass; web typecheck passes.
Changed-file formatting and diff check pass. Scoped production lint passes with
inherited warnings. Final web production build passes. No repo-wide checks or
unneeded server/desktop rebuild. Client assets staged after the final build.

The first GUI pass exposed a missing label association on the coordinator picker;
fixed it before the final build. The new approval behavior test also caught an
incomplete idle-card guard; the final guard explicitly checks approval state.

Final isolated Electron check passes 13 journeys: first-run links, skip focus,
Direct template default/no planning call, account retry, named project search,
history outage/retry without approval, project isolation, chosen palette,
light/dark/narrow layouts, project retry, keyboard layout selection, idle template
navigation, compact/narrow overflow, readable/accessible model picker, provider
settings and Chats round-trip. Zero page errors and zero product POSTs.
Controlled read fixtures establish UI behavior, not live account continuity.

Evidence under `%LOCALAPPDATA%/ReviewWorkspace/`:

- `check-taste-redesign-20261012.cjs`
- `taste-redesign-preview-20261012/result.json` and final screenshots
- `taste-redesign-web-final-20261012.log`, `taste-redesign-lint-20261012.log`

Use final result and final images; older failure artifacts in that preview folder
record the superseded missing-label timeout, not the final state. New-task fixture
images may show an intentionally unavailable optional endpoint; no live outage is
inferred from that fixture response.

Normal source app opened with the existing `.t3-review-app` home, captured PID
10608, port 3774. Actual native Windows accessibility inspection shows the rebuilt
Review overview, existing project and three registered worktrees. No model task
submitted. The app is left open on Review Workspace.

Private `Start-ReviewWorkspace.ps1` changed to Normal window style because the
interactive app's first launch was hidden until a second-instance reveal. Asset
staging remains intact. A separate private copy at port 3780 (captured PID 37256)
rendered its native welcome screen on first launch, then closed normally with
Alt+F4. User app remains running. Evidence: `taste-launch-probe-20261012.json`;
launcher original saved as `Start-ReviewWorkspace.before-taste-20261012.ps1`.

## Preservation and next action

Before files: `taste-redesign-before-20261012/` outside Git. Final four-file source
snapshot plus SHA-256 manifest: `taste-redesign-source-20261012/manifest.json`.
HEAD `48e06510d43e95290bf4e48aeb48311e1496c9a3`, branch `codex/t3-foundation`, empty
index. No commit, push, PR, installer, publication, credential/config edit,
database replacement, implicit worktree deletion or new live model cost.

Preserve this reviewed slice privately before preparing an authorized checkpoint;
never stage the entire mixed upstream/custom tree. Next acceptance work remains
real second-account continuity, complete manual/app consumption measurement and
redistribution/installer gates. Visual refinement does not close those gates.
