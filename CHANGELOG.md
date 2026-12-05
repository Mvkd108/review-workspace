# Changelog

Notable changes to Review Workspace. Versions refer to the published workspace
schema, which is the project's public contract.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
the project uses [semantic versioning](https://semver.org/spec/v2.0.0.html).
While the project is pre-1.0, minor versions may change the schema.

## [Unreleased]

### Added

- **Desktop app** (`apps/desktop`) for macOS, Windows, and Linux: the host and
  the interface in one window. It runs the host on its built-in Node, takes
  `PATH` and the rest of the environment from your login shell so `claude`,
  `codex`, and `git` are found when opened from the Dock, reuses a host already
  running on port 4317, shows a dock badge and notifications for what needs you,
  and stops agents cleanly on quit. Installers are built by the `Desktop app`
  GitHub workflow; `pnpm desktop` runs it from source.

### Changed

- The host clears `ELECTRON_RUN_AS_NODE` at startup so agents never inherit
  it; the MCP bridge config carries it explicitly when the host runs inside the
  desktop app (Claude Code `env`, Codex `mcp_servers.workspace.env`).

## [0.10.0] — 2026-12-05

Auto-attack and housekeeping: adversaries start on their own, and the host
cleans up after itself.

### Added

- **Auto-attack.** When a task moves to review — set by a person or by the
  worker itself — the host starts an adversary from a different provider
  against the change. It waits for the builder's turn to end and for a free
  agent slot, never attacks the same diff twice, and stops after a per-project
  number of automatic rounds (3 by default), posting a blocker so a person
  decides. Rounds record `trigger: "auto" | "manual"`; the Lens marks automatic
  ones. Each project has a switch and a rounds limit in its header
  (`Project.settings.autoAttack`, `maxAutoRounds`; `PATCH /projects/{id}`).
- **Housekeeping.** Every 6 hours, and on **Settings → Clean up now**
  (`GET`/`POST /api/v1/housekeeping`), the host removes what it made and no
  longer needs: adversary checkouts beyond the newest two per change, mutation
  and probe checkouts unused for 7 days, scratch for unregistered changes or
  changes archived for 30 days, checkpoints beyond the newest 300 per change
  (refs and rows), and run files orphaned by a crash. It shows what it would
  remove before it does. It never removes a registered worktree, never follows a
  symbolic link, and refuses paths outside its own folders. Tune it with
  `REVIEW_WORKSPACE_SCRATCH_IDLE_DAYS`, `REVIEW_WORKSPACE_ARCHIVE_RETENTION_DAYS`,
  and `REVIEW_WORKSPACE_MAX_CHECKPOINTS`; turn it off with
  `REVIEW_WORKSPACE_HOUSEKEEPING=off`.
- **A generated, living mark: the diff grid.** A mirrored 5×5 of added and
  removed cells, seeded by hashing the product name, drawn by code
  (`apps/web/src/brand/mark.ts`). In the topbar and the browser tab its centre
  cell turns red when something needs you, the grid dims when no agent is
  working, and it follows the accent and theme. The static `favicon.svg` is
  generated from the same function.

### Changed

- **Appearance** is now **Settings**, with Appearance and Housekeeping sections.
- Database schema version 8 (project settings, host state).

### Removed

- References to the external project this one was modelled on, and the local
  reference clone. No code from it was ever vendored.

## [0.9.0] — 2026-12-04

Views: a GUI each person shapes by asking for it.

### Added

- **Views** built from a fixed catalog of twelve widgets (numbers, needs you,
  changes, tasks, agents, activity, map, collision radar, track records, house
  rules, orchestrator, note), each scoped by project, provider, state, or
  metric. Views are declarative data validated by the host, never code.
- **Ask for a view in words** (`POST /views/compose`): "what needs me in
  Billing, codex agents, and collisions" builds it at once and says how it was
  understood. Inside a view, sentences edit it: "make the map full width,
  remove activity, add track records, move the map to the top".
- **Designer agents**: pick "Refine with Claude Code/Codex" and an agent with
  the `designer` role refines the draft through MCP `save_view` and
  `configure_workspace`. It sees only those tools and can save only the view it
  was asked to design.
- **Twelve templates** for ways of working: morning triage, swarm control,
  release captain, test integrity watch, provider showdown, conflict
  prevention, product owner, team lead, deep focus, audit hour, night-shift
  handover, and a blank canvas. Each can be scoped to one project.
- **Customize mode**: add from the catalog, retitle, resize, reorder, rescope,
  remove, write notes. Share a view with the team; others see it as a tab and
  can make a copy, but only the owner edits it.
- **Preferences** per person: theme (light, dark, system), density, five
  accents, and the home the app opens on, set by hand, by sentence ("dark mode,
  compact, ocean accent, make this my home"), or by a designer agent.
  `GET/PATCH /preferences`.
- Storage migration 7 (views, preferences); `views.changed` events.

## [0.8.0] — 2026-12-04

Governing intent: contracts, adversaries, test strength, memory, and attention.

### Added

- **Contracts** on tasks: intent, invariants, check commands, blast radius,
  behaviour probe. Agent-proposed (MCP `propose_contract`), person-approved and
  hash-pinned, judged clause by clause on the exact diff.
  `PUT /tasks/{id}/contract`, `POST /tasks/{id}/contract/approve`,
  `GET /work-units/{id}/proof`, `POST …/proof/checks`.
- **Adversaries** from another provider in scratch checkouts, reporting
  findings with MCP `report_finding` (optionally naming the invariant broken);
  breaks are delivered to the builder. `POST …/proof/attack`.
- **Mutation testing** of changed lines and **behaviour probes** before/after,
  in host-owned scratch checkouts. `POST …/proof/mutation`, `…/proof/behaviour`.
- **Reversibility** level, reasons, and undo plan.
- **House rules** learned from comments (`rule: true`) and accepted flags,
  told to every agent and enforced by the Lens (`policy` flag).
  `/policies`, `POST /work-units/{id}/dismiss`.
- **Track records** per provider and kind of work, and `provider: "auto"`
  routing. `GET /track-records`, MCP `track_records`.
- **Attention queue** (needs you / audit sample / cleared) with seeded audit
  sampling and a 95% defect bound; **the Brief** as mission control's front
  page. `GET /attention`, `POST /work-units/{id}/audit`, `GET /brief`.
- **Planning**: MCP `plan_order`, `GET /projects/{id}/plan`, and `predicted`
  collisions on the map.
- Thread role `adversary`; a Codex stand-in used by tests speaks the
  `codex exec --json` protocol with MCP passed through `-c` flags.
- Storage migration 6.

## [0.7.0] — 2026-12-04

The Lens, Replay, review-to-agent comments, and the living map.

### Added

- **The Lens**, the default review tab: a verdict and attention budget;
  integrity flags for gamed checks (bent expectations, removed assertions and
  tests, skipped or focused tests, CI and test-config changes, test-mode
  branches, suppressions, swallowed errors, secrets, out-of-scope and
  unexplained work); hunks sorted into read first, source, and skippable; and
  provenance tracing each hunk to the agent turn, instruction, and rationale
  that produced it. `GET /work-units/{id}/lens`.
- **Replay**: a checkpoint after every managed turn as a hidden Git ref
  (`refs/review-workspace/checkpoints/…`), taken through a private index; a
  scrubbable timeline; and the Lens over any slice. `GET /work-units/{id}/timeline`,
  `?from=&to=` on the lens.
- **Review comments to agents**: line comments and "ask about these flags" are
  delivered as the agent's next instruction and posted to the board.
  `POST /work-units/{id}/comments`.
- **The living map** in mission control: a treemap of each repository with
  branch changes, claims, live agent positions, and a **collision radar** that
  runs `git merge-tree` between active branches to predict conflicts before
  either merges. `GET /projects/{id}/map`, `GET /projects/{id}/map/tree`.
- Tool calls record the files an edit wrote and the text it added
  (`paths`, `added`), which is what makes provenance possible.
- Storage migration 5 (`checkpoints`).

## [0.6.0] — 2026-12-02

Orchestration, shared context, mission control, and team access.

### Added

- **Projects and tasks.** A project groups a product's repositories. Starting
  an agent on a task creates its own branch and worktree and registers it.
- **Shared board over MCP.** The host serves an MCP endpoint every agent gets
  through a stdio bridge: board overview, tasks, path claims, updates, and tools
  to start, follow, message, and stop other agents. Every write is attributed.
- **Orchestrator and swarms.** One orchestrator per project plans and drives
  agents across providers; agents can start sub-agents; a finished agent wakes
  the one that started it. Limits: depth 3, 8 concurrent agents, 25 automatic
  turns.
- **Supervised mode** for Claude Code: tool use waits for a person's Allow or
  Deny in Needs you or the transcript.
- **Mission control** UI: projects, needs-you, task board, agents, orchestrator
  chat, and activity feed.
- **Team access:** `--lan`, users and tokens (`review-workspace users`, Team
  dialog), sign-in with an HttpOnly SameSite=Strict cookie.
- `--worktrees-dir`; `REVIEW_WORKSPACE_MAX_AGENTS`.
- Schema `0.6.0`: `Project`, `Task`, `BoardEntry`, `Approval`, `User`, `Actor`,
  `ProjectOverview`; `Thread` gains `role`, `projectId`, `taskId`,
  `parentThreadId`, `createdBy`, and `workUnitId` becomes optional.

### Changed

- Unknown `/api/*` routes return a JSON 404 instead of the app shell.

### Removed

- The launch plan: the launch contract, Phase 0a/0b gates, the seven-day kill
  test, and the frozen exclusions, including their documents.

## [0.5.0-beta.0] — 2026-12-01

Managed agent threads, by owner decision.

### Added

- **Managed threads.** Start Claude Code or Codex in a registered worktree from
  the new **Thread** tab, follow the turn live, send follow-ups that resume the
  provider session, and stop a running turn. Permission modes: Plan,
  Auto-accept edits (default), Auto, Full access. One running turn per worktree.
- Schema types `Thread`, `ThreadEvent`, `ThreadItem`, `ThreadDetail`,
  `ProviderKind`, `RuntimeMode`, and the threads routes in OpenAPI:
  `GET|POST /work-units/{id}/threads`, `GET /threads/{id}`,
  `POST /threads/{id}/turns`, `POST /threads/{id}/stop`, and the SSE stream
  `GET /threads/{id}/events?after=<seq>`.
- Storage migration 3 (`threads`, `thread_events`). Turns cut off by a host
  restart are recorded as interrupted.
- A running managed turn shows as `working` agent activity in the queue.

### Security

- Mutating requests with a non-loopback `Origin` are refused with 403. A
  text/plain POST from any web page previously skipped CORS preflight.

### Changed

- Archiving or unregistering a work unit stops its running turn first.

## [0.4.0-beta.0] — 2026-08-25

First public release. This is a **beta**: the software is used daily against
real worktrees and every automated check passes on Linux and Windows, but the
seven-day kill test defined in `context/LAUNCH_CONTRACT.md` is still running —
day 1 of 7 was recorded on 2026-08-24. Beta completion is not claimed, and the
managed-agent work the kill test gates has not begun.

All published package versions now match `WORKSPACE_SCHEMA_VERSION`, and a
contract test enforces that, so the version a consumer pins always describes the
schema it receives.

### Fixed

- **The host-data-directory containment guard could fail open on Windows.**
  Windows exposes one directory under both an 8.3 short alias
  (`C:\Users\RUNNER~1`) and its long form, and `path.resolve` preserves whichever
  spelling it is given. Git reports the long form, so a worktree registered
  through a short path compared unequal to the same directory reached the long
  way. Two consequences: the guard that refuses to place the host database inside
  an observed worktree answered "not contained" and allowed the registration, and
  one repository could receive two different `repositoryId` values, orphaning its
  approved gates. Paths are now canonicalised through the native `realpath`
  before comparison and before identity is derived. Found by the first CI run of
  the integration and security suites on a Windows runner.

### Added

- Open-source project documentation: contributing guide, security policy with a
  threat model, code of conduct, and this changelog.
- Continuous integration on Linux and Windows covering typecheck, tests, build,
  and the context handoff check.
- `--version` on the CLI, and expanded `--help` output.
- Agent activity is legible in every state: `working`, `stalled`, `idle`, and a
  distinct `no signal` are rendered as separate pills, and the activity panel
  carries a standing note that transcripts are advisory, never affect merge
  readiness, and that Cursor is not observed.
- End-to-end integration suite covering a clean first run, registration,
  archive/restore, gate-proposal approval, check execution and failure, stale
  results after an edit, reviewed-file invalidation, SSE with disconnect and
  recovery, an unavailable worktree, database migration plus restart, and a
  500-file review.
- Negative-security suite covering loopback-only CORS, static and API path
  traversal, unapproved commands never executing, transcript leakage through
  the snapshot API, unsafe data locations, and the request body cap.
- Accessibility: axe scans across key fixtures and keyboard-flow tests; the
  dialog traps Tab, closes on Escape, and returns focus to its trigger.
- A packed-install smoke test (`pnpm smoke`, run in CI) verifying the CLI
  surface without opening a database, the compiled daemon's HTTP surface, and a
  clean `pnpm pack --dry-run` for the host.

### Changed

- The host build excludes test files and clears stale assets, so a packed
  tarball contains only the CLI, its assets, and the schema documents.

- Published packages now expose generated declarations rather than TypeScript
  sources, and carry repository and homepage metadata.
- `AgentSession` no longer exposes the raw transcript path (`sourcePath` was
  removed from the public schema). Message content and tool output never entered
  snapshots and still do not; the reader now has explicit regression coverage.
  The schema version is `0.4.0-beta.0` because the removal is breaking.
- An `idle` agent is described as a turn that *ended*, never as finished or
  correct.

### Fixed

- `WorkspaceService.stop()` could close the store while a background
  reconciliation was still running, making a shutdown refresh touch a closed
  database. It now awaits any in-flight reconciliation before closing.
- `pnpm test` failed on a clean clone. The host imports runtime values from
  `workspace-schema`, which resolves to compiled output, so the suite could only
  pass where a previous build had left `dist/` behind. The test script now builds
  the library packages first. Found by the first CI run.
- The CLI options test asserted a hardcoded Windows path, so it failed anywhere
  else: `C:\workspace` is not absolute on POSIX, and `path.resolve` therefore
  prefixed the runner's working directory. The suite now derives an absolute path
  for the current platform. Parser behaviour was correct throughout; only the
  test was wrong. Found by the first CI run on Linux.

## [0.2.0] — 2026-08-20

### Added

- **Agent channel.** Reports whether an agent is still working in a worktree, by
  reading transcripts the agent already writes. Codex is observed through
  `task_started` / `task_complete` boundaries and the `cwd` in its `session_meta`
  header; Claude Code through the assistant `stop_reason` and its per-entry
  `cwd`. Sessions resolve to `working`, `stalled`, `idle`, or `unknown`.
- `agentActivity` on `WorkUnitView`, with `AgentActivity`, `AgentSession`, and
  `AgentActivityState` in the public schema.
- `agent-working` and `agent-stalled` attention kinds.
- Agent state in the web client: a queue and detail pill, and an evidence panel
  listing observed sessions.

### Changed

- Queue ranking accounts for agent state. A worktree with an open turn is
  demoted, because reviewing it is premature; one that stopped mid-turn is
  promoted. Agent state never affects merge readiness.

### Fixed

- Registering a worktree that contained a permission-locked directory killed the
  entire daemon. Chokidar emitted an unhandled `error` event for an `EPERM` on
  `realpath`, which is fatal in Node, so a single unreadable path took down every
  other work unit. The watcher now reports each distinct failure once and falls
  back to interval polling for that path.

### Known limitations

- Cursor is not observable. It stores chat in a VS Code SQLite database rather
  than transcript files.
- `stalled` cannot distinguish an interrupted agent from one inside a long tool
  call. The threshold is three minutes of transcript silence.
- Transcript formats are undocumented and may change. The reader degrades to
  `unknown` rather than guessing, so a format change looks like an absent agent.

## [0.1.0] — 2026-08-18

### Added

- Initial release: the repo channel.
- Unmanaged worktree registration for Codex, Claude Code, Cursor, or any other
  tool, with no agent integration required.
- Native Git inspection for branch and base identity, dirty state, committed and
  untracked changes, ahead/behind counts, diffs, fingerprints, and non-mutating
  merge-conflict checks.
- Deterministic reason-first risk ranking. The internal numeric score is never
  rendered.
- Host-owned trusted gates: SQLite-stored definitions, structured `shell: false`
  execution, environment allowlisting, output limits, timeouts, definition
  hashing, exact diff fingerprint binding, stale detection, and unchanged-result
  reuse.
- `.review-workspace-gates.json` read as a hash-stamped proposal that requires
  explicit approval before the host will persist or execute it.
- React desktop client with a ranked queue, evidence panels, unified diff,
  reviewed-file tracking, gate management, and live updates over ordered SSE.
- Public workspace schema published as JSON Schema and OpenAPI.
- Localhost-only binding; `--lan` refused pending pairing and device security.
