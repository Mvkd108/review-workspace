# Current state

Last updated: 2026-12-05 (desktop app; CI fixes for Windows and shutdown)

The work-unit vocabulary in the schema is:
`visibility` (`active`/`archived`) is persisted and operator-controlled, while
`lifecycle` (`observing`/`unavailable`) is derived observability. Review state
lives in `mergeReadiness` and attention, never in lifecycle.

The review workspace is implemented and usable locally. The canonical
repository is published on `main` at
`https://github.com/Mvkd108/review-workspace`; the initial source checkpoint is
commit `bebd094`. The repository was renamed from `GenUI-Harness` to
`review-workspace` on 2026-08-22, and the local `origin` remote tracks it.

The read-only agent channel and managed
threads are also implemented.

## Desktop app (2026-12-05)

The owner asked for a desktop app, taking what helps from T3 Code's desktop
app (MIT). Built `apps/desktop` (Electron 45, Node 24 inside):

- `main.ts`: single instance; loading page, then the host's URL in a sandboxed
  window (no preload, no Node); external links open in the browser; window
  bounds remembered; menu (Open in Browser, Open Data Folder, Restart
  Workspace, Open Workspace Log); macOS keeps running with no window; quit
  stops the host (SIGTERM, then SIGKILL after 6 s); the host is restarted up to
  twice if it dies, then an error page with the log tail.
- `shell-env.ts`: runs the login shell once (`-ilc`, markers around `env`,
  8 s timeout) and merges its environment and PATH over the app's, plus common
  CLI folders. Windows uses the inherited PATH. Idea from T3 Code; our own code.
- `host-process.ts`: reuses a Review Workspace host already on 4317
  (`/api/v1/workspace` probe), else picks 4317 or a free port and spawns
  `resources/host/cli.js` on Electron's binary with `ELECTRON_RUN_AS_NODE=1`;
  logs to the app's logs folder.
- `attention.ts`: polls `/api/v1/projects` every 8 s for the dock badge and a
  notification when a project's needs-you count rises.
- `scripts/stage-host.mjs` bundles the built host with esbuild into
  `dist-host/` (no node_modules; chunks beside `cli.js` so assets and the MCP
  bridge resolve). `scripts/make-icon.mjs` renders `build/icon.png` from
  `diffGrid`. `electron-builder.yml`: dmg+zip (arm64, x64, ad hoc signed),
  NSIS (x64, arm64), AppImage+deb. `.github/workflows/desktop.yml` builds them on
  each OS (manual run or `desktop-v*` tag).
- Host: clears `ELECTRON_RUN_AS_NODE` at startup; the MCP config carries it as
  `env` when running under Electron (Claude `env`, Codex `-c ...env={...}`).
- Verified here: the dev app and the packaged Linux AppImage (extracted) under
  xvfb with Playwright — host starts, a stand-in agent posts to the board over
  MCP, the UI renders, quitting stops the host. Not verified: macOS and Windows
  builds (no runners here), real CLIs.

## Auto-attack and housekeeping (2026-12-05, schema 0.10.0)

- **Auto-attack.** `BoardService.updateTask` calls `onTaskStatus`; on a move
  into review `ProofService.autoAttack(taskId)` checks, in order: project switch
  (`Project.settings.autoAttack`, default on), no running round, builder not
  mid-turn (else queued), automatic rounds below `maxAutoRounds` (default 3;
  one blocker post at the limit), a fingerprint not already attacked, and a free
  agent slot (else queued with one note). Queued attacks drain when any turn
  ends and on the host tick. Rounds carry `trigger`.
- **Housekeeping.** `apps/host/src/housekeeping.ts`: `plan()` builds scratch,
  checkpoint, and run-file actions; `run()` applies them one at a time and saves
  the report in `host_state`; `status()` adds a dry run and the policy. Archive
  time is recorded in `host_state` the first time housekeeping sees an archived
  change. Timer every 6h (first after 1 min), off with
  `REVIEW_WORKSPACE_HOUSEKEEPING=off`. Routes `GET`/`POST /housekeeping`.
- Migration 8: `projects.settings_json`, `host_state`.
- Web: the auto-attack switch and rounds selector in the project header;
  **Settings** dialog (was Appearance) with a Housekeeping section; the Lens
  marks automatic rounds.
- Tests: `apps/host/src/autonomy.integration.test.ts` (5), web
  `src/test/autonomy.test.tsx` (3), schema test for 0.10.0.

## Brand (2026-12-05)

The mark is generated: `apps/web/src/brand/mark.ts` (`diffGrid`, chosen by
the owner; confluence, aperture, and merge roots kept) and `BrandMark.tsx`
(live topbar mark and `useLiveFavicon`). The centre cell lights when something
needs you; the grid dims when no agent is working. The external reference project's name and its local clone are gone.

## Views (2026-12-04, schema 0.9.0)

The owner asked for a GUI each person shapes by describing it, configurable by
agents, with many templates. Built:

- Host `views.ts`: `WIDGET_CATALOG` (12 widgets), `validateWidgets` (closed
  types and filters, max 24), `composeFromPrompt` (keyword intents with project
  and provider detection, an "understood" line each), `editFromPrompt`
  (remove/add/wider/narrower/full width/move to top or bottom),
  `preferencesFromPrompt`, `VIEW_TEMPLATES` (12), and `ViewService` (CRUD with
  owner-only edits, shared views, compose, templates, preferences, designer
  refinement). Migration 7. Routes `/views*`, `/preferences`. MCP
  `save_view`/`configure_workspace` for the new `designer` role only.
  `BoardEvent` is a union: `board.changed` | `views.changed`.
- Web `features/views/`: `ViewCanvas` (ask bar, customize mode, 3-column grid),
  `widgets.tsx` (reuses Activity, OrchestratorPanel, TrackRecords, HouseRules,
  CodeMap), `useViewData`, `ViewStudio` (describe or pick a template) and
  `AppearanceForm`. View tabs and New view in the top nav; Appearance dialog.
- Theming: colour tokens (`--surface*`, `--ink-2`, `--on-ink`,
  `--accent-strong`, …) replaced hardcoded colours; `data-theme`,
  `data-accent`, `data-density` on `<html>`.

## Governing intent (2026-12-04, schema 0.8.0)

The owner asked for the 100x idea set to be built in full: contracts,
cross-provider adversaries, mutation testing, behaviour diffs, reversibility,
learned house rules, track records with routing, an attention queue with audit
sampling, a since-you-looked brief, and planned-collision prevention. All built.

- Host modules: `contracts.ts` (parse, normalize, hash, judge), `verification.ts`
  (scratch checkouts under `<worktrees>/.scratch`, checks, mutation testing with
  up to three distinct mutations per changed line and ten total, behaviour
  probe), `reversibility.ts`, `policy.ts` (rules, suppressions, recategorize,
  agent preamble), `trust.ts` (areas, track records, routing, audit bound,
  dispositions), `proof-service.ts` (orchestrates all of it; adversary rounds;
  outcomes; queue; brief; plan order). Storage migration 6. MCP tools
  `propose_contract`, `report_finding` (adversaries only), `plan_order`,
  `track_records`, `house_rules`; `start_agent` accepts `auto`.
- Invariants are violated only by breaks that name them; an unattributed break
  fails the "Survives an adversary" clause.
- Web: `features/proof/ProofPanel.tsx` in the Lens, flag acceptance and
  rule-making comments, contract badges on task cards, and
  `features/mission/BriefView.tsx` as mission control's front page (queue with
  j/k/Enter/c/d, audit statement, track records, house rules).

Checks: host 121 tests (unit tests for contracts, reversibility, rules, trust,
mutation planning; integration tests on real Git covering the whole loop, hollow
tests, and a Codex adversary through the Codex protocol), web 105, schema 10.
A live demo on the built host (checkout repo, SAVE10 discount) showed: checks
pass, the two surviving mutants were exactly the untested 50 boundary and the
untested quantity multiplier, the probe found 4 of 5 outputs changed, a Codex
adversary broke "Totals are never negative", and a house rule flagged float
money.

Limits: adversaries and builders were stand-ins here; the real Claude/Codex
CLIs must be run on the owner's machine. Mutation operators are text-based
and language-agnostic, so some mutants may not compile (counted as caught).
Track records start empty and need real use before routing means much.

## The Lens, Replay, comments to agents, living map (2026-12-04, schema 0.7.0)

Built with full creative freedom from the owner to make review exceptional.
Research before building found live agent dashboards common, codebase maps
rare, and no shipped review tool doing hunk-level provenance or baseline-anchored
test-integrity checks; those became the core.

- `apps/host/src/lens.ts`: unified-diff parser, sixteen deterministic flag
  detectors (see `LensFlagCode`), read-first/source/skippable sorting with
  lockfile/generated/snapshot/whitespace detection, provenance matching each
  hunk's added lines against recorded edit text (Claude `Write`/`Edit`/
  `MultiEdit`/`NotebookEdit`; Codex `file_change` paths only), verdict text.
  Byproducts (lockfiles, generated files) are exempt from unexplained and
  out-of-scope flags and from provenance tallies.
- `apps/host/src/checkpoints.ts`: snapshot via copied index + `add -A` +
  `write-tree` + `commit-tree`, hidden refs per work unit, numstat per turn,
  range diffs, `forget()` on unregister. Captured after each managed turn,
  before a woken parent's next turn starts.
- `apps/host/src/map.ts`: `ls-tree -r -l` index cached by HEAD, per-directory
  aggregates, overlay of changes/claims/presence (latest tool paths within 15
  minutes), pairwise `merge-tree --write-tree --name-only` between active
  branches cached by commit pair (300 pairs per repository max), overlaps from
  changed-file intersections.
- `WorkspaceService.lens/timeline/comment`; routes for lens, timeline,
  comments, map, map tree. Tool-call writes emit board changes so the map moves
  live.
- Web: `features/lens/` (LensPanel, lens.css) is the default review tab;
  `features/mission/CodeMap.tsx` + `treemap.ts` (squarified) + map.css behind a
  Board/Map toggle; `components/agentColor.ts`; demo data in
  `fixtures/insight.ts` and the "Agent swarm with the Lens" fixture.

Checks: host 107 tests (lens unit tests, replay/lens/comment and map/radar
integration with real Git), web 97, schema 9, typecheck, build, smoke, strict
context. Verified live against the built host with a scripted two-agent
scenario: the Lens flagged the bent assertion, the skipped test, the CI bypass,
and an unexplained script; replay slices re-judged per turn; the radar caught
the real conflict on `src/api/routes.ts`. Screenshots were reviewed.

Limits: provenance for Codex is file-level only (`codex exec` reports paths,
not text); edits made through shell commands are "unexplained" by design;
detectors are heuristics and can miss or over-flag — they direct attention,
they do not decide.

## Orchestration, shared board, mission control, team (2026-12-02, schema 0.6.0)

Verified in this slice:

- **Projects and tasks** (`apps/host/src/board.ts`, storage migration 4).
  Projects hold canonical repository roots; a work unit belongs to a project by
  repository identity. Tasks have status, parent, claims, assignee, creator.
  Starting a task runs `git worktree add -b rw/<slug>-<hex>` under
  `<data-dir>-worktrees/<project>/` (override `--worktrees-dir`), registers it,
  and starts a worker thread with a task preamble.
- **MCP server** (`src/mcp.ts`, `POST /mcp`): JSON-RPC tools for the board and
  for driving agents, authenticated by a per-turn bearer token held in a `0600`
  run file; loopback only. Agents launch it through `src/mcp-bridge.ts` (stdio),
  passed as `--mcp-config <file>` to Claude Code and `-c mcp_servers.workspace.*`
  to Codex. On Windows `.cmd` shims, turns run without the board tools and say so.
- **Orchestrator and swarms**: one orchestrator thread per project (plan mode,
  project root, no worktree). `start_agent` from any agent creates the task
  worktree and a child thread; a finished child wakes its parent with a summary,
  queued if the parent is busy; 25 automatic turns before a person must speak;
  swarm depth 3; 8 concurrent agents. Agents cannot grant Full access.
- **Supervised mode** (Claude Code): `--permission-mode manual
  --permission-prompt-tool mcp__workspace__approval_prompt`; the host holds the
  tool call until a person allows or denies (1 h timeout, denied on stop or
  restart). Codex refuses supervised because `codex exec` has no approval channel.
- **Mission control UI** (`apps/web/src/features/mission/`): project rail with
  counts, needs-you list with Allow/Deny, five-column task board with start-agent
  form and status control, agents list with Stop, orchestrator chat, activity
  feed with posting. Board changes arrive as `board.changed` events on the
  workspace stream. The Thread tab renders approval rows.
- **Team access** (`src/auth.ts`): `--lan` binds 0.0.0.0; users and hashed
  tokens; `POST /api/v1/session` sets an HttpOnly SameSite=Strict cookie; the
  host-machine user is the local owner without sign-in only when both the socket
  and the Host header are loopback; owners manage users (CLI `users` command and
  Team dialog). Same-origin writes from a signed-in teammate's page are allowed;
  foreign origins are refused.
- Unknown `/api/*` routes now return a JSON 404 instead of the SPA shell.

Checks: host 95 tests, web 88, schema 8, typecheck, build, smoke, strict context
check. A real-host screenshot of mission control with the fake agent posting
through the real MCP bridge looked right.

**Not verified live:** the real Claude Code CLI with the MCP board tools and
supervised approvals. This cloud environment's Claude Code loads no extra MCP
servers (its startup record lists none even for a trivial echo server), so the
board-tool and approval paths are verified only with the fake agent through the
real bridge. Codex has still never run against a real binary here.

## Managed threads (2026-12-01, schema 0.5.0-beta.0)

The owner decided to build managed agent threads (see the 2026-12-01 entry
in `DECISIONS.md`). The first slice is implemented and verified:

- `apps/host/src/thread-service.ts` runs threads on registered, non-archived
  work units: create (first turn), follow-up turns that resume the provider
  session, stop (SIGTERM then SIGKILL after 3 s; `taskkill /T` on Windows), one
  running turn per worktree (409 otherwise), and recovery of turns cut off by a
  host restart as `interrupted`.
- Provider adapters in `apps/host/src/providers/`: Claude Code via
  `claude -p --output-format stream-json` with host-assigned `--session-id` and
  `--resume`; Codex via `codex exec --json` and `codex exec resume <id>`.
  Prompts go on stdin. Tool output is capped at 16 kB per result before storage.
- Storage migration 3 adds `threads` and `thread_events` (dense per-thread seq).
- HTTP: `GET|POST /api/v1/work-units/{id}/threads`, `GET /api/v1/threads/{id}`,
  `POST .../turns`, `POST .../stop`, SSE `GET .../events?after=<seq>`.
- Any mutating request with a non-loopback `Origin` is refused (403).
- Running turns appear as `working` agent sessions; they never feed readiness.
- Web: a **Thread** tab (thread list, live transcript with paired tool
  call/output rows, reasoning, turn dividers, composer with agent and
  permission pickers, Stop). Transcripts render at most 300 rows until "Show
  earlier" is pressed.

Verified: 89 host tests (12 new: adapters, turns, resume, stop, 409, SSE
replay, failures, validation, CSRF, restart recovery), 81 web tests (4 new plus
an axe scan of the Thread tab), 7 schema tests, typecheck, build, smoke, and
context check. A live run against the real Claude Code CLI 2.1.333 completed a
plan-mode turn and a resumed follow-up that recalled the first turn.
**The Codex adapter is not verified against a real `codex` binary**: it was not
installed in the build environment, so its flags and event names come from the
documented `codex exec --json` format and unit fixtures only.

## Working behavior

- Apache-2.0 pnpm/TypeScript workspace with public schema, adapter API, Node
  daemon/CLI, React desktop application, OpenAPI document, and JSON Schema.
- Unmanaged worktree registration for Codex, Claude Code, Cursor, or other tools.
- Native Git inspection for branch/base identity, dirty state, committed and
  untracked changes, ahead/behind counts, diffs, fingerprints, and non-mutating
  merge-tree conflict checks.
- Deterministic reason-first risk ranking. The internal numeric score is never
  rendered by the web application.
- Host-owned SQLite gate definitions, structured `shell: false` execution,
  environment allowlisting, output limits, timeouts, definition hashing, exact
  diff fingerprint binding, stale-result detection, and unchanged-result reuse.
- `.review-workspace-gates.json` is read only as a hash-stamped proposal. A user
  must explicitly approve it before the host persists or executes the gate.
- Ranked queue, evidence panels, unified diff, reviewed-file tracking, trusted
  gate management and logs, ordered SSE snapshots, and watched reconciliation.
- The HTTP server starts before the first Git pass, so the shell is available
  almost immediately; reconciliation runs in the background and publishes
  ordered partial snapshots as each work unit completes.
- Filesystem changes reinspect only the affected worktree, coalesced and
  debounced by path. Git inspection is bounded to four concurrent processes.
  Agent activity re-derives on a periodic timer from cached Git evidence, so
  `working` decays to `stalled` without reinspecting every worktree.
- Snapshots expose `status` (`fresh`/`inspecting`/`stale`) plus `inspectedAt`
  and `staleReason`. A change awaiting reinspection, a degraded watch path, or
  a failed inspection marks the workspace `stale` so readiness is never
  presented as current on stale evidence. Degraded watch paths fall back to
  periodic Git polling.
- Review detail has five tabs — Summary, Files, Diff, Checks, Activity — with a
  fixed header and tab bar while the content region scrolls independently.
- The Files tab paginates large change sets (100 per page) and filters by
  reviewed status, file status, directory, and risk surface. The Diff tab shows
  one file at a time with previous/next navigation and an explicit Unified diff
  secondary view; per-file diffs are loaded on demand through
  `GET /work-units/{id}/diff?file=<path>`, which refuses anything outside the
  change set, so traversal is impossible and no Git operation mutates the repo.
- A reviewed marker is valid only while the patch it reviewed is unchanged: the
  host hashes each changed file during inspection and resets the marker when the
  content changes or the file leaves the change set.
- The web app is decomposed into feature directories under `apps/web/src/features`
  (workspace-queue, review, gates, activity, registration) with shared components
  under `components/`, a fixture registry under `fixtures/`, and styles split
  into tokens, layout, shared components, and per-feature stylesheets. `App.tsx`
  is primarily composition and data connection; the api is injectable through
  `ApiContext` so fixtures and tests substitute a stub.
- A fixture-driven development page (`?harness` URL) serves state
  snapshots through an in-memory api, code-split out of the main bundle.
- React component tests run in jsdom with Testing Library, covering render,
  error, loading, selection, tabs, the registration dialog, and fixture
  integrity.
- The queue is attention-first: compact rows grouped by repository, five views
  with live counts (Needs attention, In progress, Ready, All active, Archived),
  keyboard search across task/branch/repo/agent/file paths, and one primary state
  plus one recommended next action per row. Archived work is hidden by default,
  never deleted, and browsable through `GET /api/v1/work-units/archived`, which
  builds lightweight views without Git inspection. Archive, restore, bulk archive,
  and an explicit Unregister (files untouched) are available from the queue and
  the detail pane. First-run onboarding and per-view empty states guide a fresh
  workspace.
- The trusted-check experience is guided and evidence-backed: per-repository setup
  with a pre-approval preview of the exact command, directory, timeout, and
  requirement; repository proposals are promoted but inert until approval and
  never auto-run; "Run required checks" runs each approved required gate in order;
  check results render five visually distinct states (missing, running, passed,
  failed, stale) with a controlled output drawer; and a blocked merge readiness
  always states the next required action. Merge ready is shown only from the host's
  readiness verdict, which requires Git and every required current check to agree;
  internal numeric risk scores never reach the UI.
- CLI refuses `--lan`; LAN access stays closed until remote authentication exists.
- CLI accepts pnpm's standalone `--` argument separator, so the documented
  root-level start command forwards host options correctly.
- Storage defaults to the OS application-data directory. A relative `--data-dir`
  resolves against the directory pnpm was invoked from (`INIT_CWD`), so the root
  `pnpm start -- --data-dir .review-workspace` command lands in the repository
  root rather than `apps/host`.
- The SQLite database carries an explicit schema version (`PRAGMA user_version`)
  with ordered migrations. A legacy 0.2.0 database upgrades in place without
  losing registrations, gates, runs, or reviewed state.
- Host-owned storage is refused inside an observed worktree, both when a
  registration would enclose the data directory and when the data directory is
  moved into an already-registered worktree. Paths are canonicalised through the
  native `realpath` before any containment or identity comparison, so a Windows
  8.3 short alias or a symlinked path cannot make the same directory compare
  unequal to itself. Before this, that guard could fail open and one repository
  could take two `repositoryId` values, orphaning its approved gates.
- Work units persist operator-controlled visibility (`active`/`archived`).
  Archive and unarchive hide or restore a registration without touching the
  worktree; bulk archive and a lightweight `GET /api/v1/work-units/archived`
  view complete the read surface.
- Read-only agent channel. Codex and Claude Code transcripts are discovered under
  `~/.codex/sessions` and `~/.claude/projects`, bound to a worktree by the `cwd`
  each session reports, and reduced to `working`, `stalled`, `idle`, or
  `unknown`. Only the file tail is read, results are cached by mtime, and the
  state is re-derived every pass so `working` decays to `stalled` on time alone.
  Privacy boundary (M7): sessions expose no message content, tool output, or raw
  transcript path — `sourcePath` was removed from the public `AgentSession` (a
  breaking schema change to `0.4.0-beta.0`), and a changed or unrecognized
  transcript format degrades to `unknown` rather than a guess.
- Agent activity is advisory and legible (M7). The web UI renders all four states
  as distinct pills, including a muted `no signal` pill instead of hiding the
  unknown state; `idle` is worded as a turn that *ended*, never as finished or
  correct; and the activity panel carries a standing note that a transcript only
  reports what the agent says it did, never affects merge readiness, and that
  Cursor is not observed because it does not write transcript files. The web
  shows only a bounded session id, never a transcript path. Codex and Claude Code
  reader fixtures cover realistic full turns, aborts, tool output, and unreadable
  formats.
- A worktree whose agent is mid-turn drops to the bottom of the queue; one whose
  agent stopped mid-turn is raised. Activity never affects merge readiness.
- The watcher survives an unreadable path instead of taking the host down.
- Open-source project surface: README covering both channels, a security policy
  with a threat model, contributing guide, code of conduct, changelog, issue and
  pull request templates, and CI running typecheck, tests, build, a packed-build
  smoke test, and the strict context check on Linux and Windows.
- `--version` and full `--help` on the CLI, both of which run without opening a
  database; the smoke test asserts this by pointing `--data-dir` at an empty
  directory and confirming no database file appears.
- Integration and negative-security suites (M8). End-to-end HTTP scenarios cover
  a clean first run, registration, archive/restore, gate-proposal approval,
  check execution and failure, stale results after an edit, reviewed-file
  invalidation, SSE streaming with disconnect and reconnect, an unavailable
  worktree, database migration plus restart, and a 500-file review. Negative
  tests cover CORS loopback-only enforcement, static and API path traversal,
  never-running unapproved commands, transcript leakage through the snapshot
  API, unsafe data locations, and the one-megabyte request cap.
- Accessibility and keyboard flow (M8). The web app is scanned with axe across
  key fixtures (color-contrast and layout rules are disabled under jsdom); the
  dialog manages focus — it traps Tab, closes on Escape, and returns focus to
  the trigger. Keyboard-flow tests drive search, queue rows, views, detail tabs,
  bulk-archive checkboxes, and the dialog entirely by keyboard.
- Release hardening (M8): the host builds with `tsconfig.build.json` (test files
  excluded) after wiping `dist`, and `copy-assets.mjs` clears the web bundle
  before copying, so a packed tarball contains only the CLI, its assets, and the
  schema documents — verified by `pnpm pack --dry-run` in the smoke test.

## Verification evidence

- TypeScript checks pass for the schema, adapter API, host, and web app.
- Seventy-two host tests pass, covering CLI argument forwarding, risk evidence,
  exact gate binding, native Git inspection, clean-branch merge checks, unchanged
  gate reuse, stale invalidation, untrusted repo gate proposals, the store
  migration, the work-unit archive API including the archived listing endpoint,
  incremental reconciliation, the per-file diff endpoint with path-traversal
  refusals, reviewed markers that reset when a patch changes or a file leaves
  the change set, fourteen agent activity cases, the eleven end-to-end
  integration scenarios, and nine negative-security scenarios.
- Observed live against eighteen registered worktrees: the workspace correctly
  reported the Claude Code session editing it as `working` with an open turn,
  demoted it to the lowest queue tier, and raised the matching attention item.
- Registering the worktree that previously killed the daemon now logs
  `Watch degraded to polling for one path` and the host keeps serving.
- The schema/OpenAPI version contract test passes.
- The production web build succeeds.
- A compiled-daemon smoke test returns HTTP 200 for the app, workspace API,
  JSON Schema, and OpenAPI document.
- Browser QA with a temporary real Git repository verified ranked evidence,
  corrected checkbox sizing, unified diff rendering, gate approval/execution,
  reviewed-file persistence, and live updates. Temporary QA data was removed.
- Strict context validation passes.
- Windows integration-test cleanup guarantees service shutdown, retries removal
  of temporarily locked SQLite directories, and uses a 15-second timeout.
- Seventy-six web tests pass, covering empty, healthy, blocked, working/stalled
  agent, no-signal, archived, unavailable, 500-file, all four check-state
  fixtures, pending proposals, running checks, the 19-unit multi-repository
  dataset, plus global error, loading, queue selection, view filtering and
  grouping, search, per-view counts, archive/restore/bulk archive, diff-tab
  switching, the registration dialog, queueMeta derivations, the four distinct
  agent state labels, the advisory and Cursor copy, the agent-privacy guarantee,
  trusted-check setup and preview, inert proposals, run-required-checks order,
  the five distinct check states, the output drawer, blocked-readiness next
  actions, evidence-gated "Merge ready", the fixture harness, axe scans with no
  critical or serious violations, and keyboard-flow coverage of search, queue
  rows, views, tabs, bulk selection, and dialog focus management.
- The M8 packed-install smoke test passes: `--version`/`--help` open no database,
  the compiled daemon serves the workspace API, the SPA shell, the JSON Schema
  and OpenAPI documents, unknown GET routes degrade to the SPA shell, and
  `pnpm pack --dry-run` for the host contains the CLI and its assets with no
  test artifacts.
- Shutdown is now race-free (M8 fix): `WorkspaceService.stop()` awaits any
  in-flight reconciliation before closing the store, so a background refresh can
  no longer touch a closed database during shutdown.

## Run locally

The canonical working copy is `C:\Users\madha\projects\review-workspace`.
Open PowerShell in that directory before running the commands below.

```powershell
cd C:\Users\madha\projects\review-workspace
pnpm install --frozen-lockfile
pnpm build
pnpm start -- --data-dir .review-workspace
```

Open `http://127.0.0.1:4317`, choose **Observe worktree**, and register existing
worktrees. Gate arguments are entered one argument per line.

## Not built yet

- Interactive approvals, worktree creation per thread, commit/push/PR, per-turn
  checkpoints, terminals, ACP providers, and remote and phone access. (The
  desktop app now exists; see above.) These are the roadmap in `NEXT.md`.
- Cursor activity is not observable through transcripts.

## Known limitations

- `stalled` cannot distinguish an interrupted agent from one inside a long tool
  call. The threshold is a fixed three minutes of transcript silence. Record
  false positives before tuning it.
- Transcript formats are undocumented and may change without notice. The reader
  degrades to `unknown` rather than guessing, so a format change looks like an
  absent agent. Watch for a work unit that reports no agent while one is clearly
  running.
- The pre-M2 forty-second first snapshot is gone. On the reference benchmark
  dataset (twenty worktrees, five with five-hundred-file diffs) a cold start
  serves the shell in about 130 ms, the first useful partial snapshot in about
  1.6 s, and a fully fresh snapshot in about 4.4 s. Run
  `pnpm benchmark:startup` to re-measure.
- Node's `node:sqlite` experimental warning is filtered in the CLI. It is
  emitted while the import graph links, before user code runs, so the store,
  service, and server are imported dynamically after the filter is installed.
  Anything that imports the store directly will still see the warning.
- Risk scope matching is deterministic and intentionally conservative; record
  false positives rather than adding model judgment.
- Automatic post-turn gates do not exist yet; managed threads could trigger them.
- The CLI is npx-ready in shape and now carries publish metadata, but the
  `@review-workspace` npm scope has not been reserved and nothing is published.
  The GitHub repository is renamed to `review-workspace`; the npm scope remains
  the only outstanding publication action.
- The `needs review` and `clean` review states still have no single
  serialized schema value; they are derivable from review state, change presence,
  and gate results. This is a follow-up, not a contradiction.
