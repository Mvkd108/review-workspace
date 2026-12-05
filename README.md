# Review Workspace

Run many coding agents across many products, and always know where everything
stands.

Give a project's orchestrator a goal. It splits the work into tasks and starts
Claude Code and Codex agents on them, each in its own branch and worktree; those
agents can start sub-agents of their own. Every agent works from a shared board
— who is on what, which paths are claimed, decisions, blockers — and everything
lands in **Mission control**, where whatever needs you shows up first. Then the
**Review queue** ranks each worktree by concrete reasons, runs only the checks you
approved, and says whether a branch is ready, with the evidence attached.

Agents' reports are claims. Git and your approved checks decide merge readiness,
and the workspace never deletes a worktree.

**Desktop app:** download the installer for your system from the
repository's **Actions → Desktop app** run (or a `desktop-v*` release), or build
and open it from source with `pnpm install && pnpm desktop`. See
[Desktop app](#desktop-app).

```
pnpm start -- --data-dir .review-workspace
# then open http://127.0.0.1:4317
```

## Why it exists

Dispatching work to agents is a solved problem. Absorbing the output is not.
The bottleneck is verification: which branch needs attention, why, and is it
safe to merge. Review Workspace treats the reviewable unit as a **worktree**
rather than a chat thread, so work from Codex, Claude Code, Cursor, or a human
is reviewed the same way, with no migration and no agent integration required.

## Two channels

**The repo channel** reads Git and only Git. Branch and base identity, dirty
state, committed and untracked changes, ahead/behind counts, diffs, and
non-mutating merge-conflict checks. Git output is authoritative; there is no
JavaScript reimplementation of Git behind the merge claims.

**The agent channel** reads agent-owned transcript files to answer the one
question Git cannot: *is the agent still working, or did it stop?*

| Agent | Observed | How |
| --- | --- | --- |
| Codex | yes | `~/.codex/sessions` — `task_started` / `task_complete`, `cwd` in `session_meta` |
| Claude Code | yes | `~/.claude/projects` — assistant `stop_reason`, `cwd` per entry |
| Cursor | no | stores chat in a VS Code SQLite database, not transcript files |

A worktree whose agent is mid-turn drops to the bottom of the queue, because
reviewing it is premature. One whose agent stopped mid-turn is raised, because
something probably broke. Activity never feeds merge readiness — a transcript
reports what an agent *believes* it did, and only Git says what changed.

Anything the agent channel cannot determine reads as `unknown` rather than a
guess. An absent agent and an unrecognised transcript format look the same on
purpose.

## Mission control

- **Projects** group the repositories of one product. The left rail shows every
  project with how many agents are running, how many tasks are open, and how
  many things need you.
- **Tasks** move through To do, In progress, Blocked, Review, and Done. Starting
  an agent on a task creates a branch `rw/<task>-<id>` and a worktree beside the
  data directory (change it with `--worktrees-dir`) and registers it, so the
  Review queue covers the agent's work from its first edit.
- **The orchestrator** runs read-only, plans with the board tools, starts agents
  on any provider, and is woken with each agent's result. Agents it starts can
  start sub-agents up to a depth of 3. At most 8 agents run at once
  (`REVIEW_WORKSPACE_MAX_AGENTS`), one per worktree.
- **The shared board** is an MCP server the host gives every agent: `board_overview`,
  `list_tasks`, `get_task`, `create_task`, `update_task`, `claim_paths`,
  `post_update`, `start_agent`, `agent_status`, `read_agent_output`,
  `message_agent`, `stop_agent`. Every write is attributed to the agent or person
  who made it.
- **Needs you** collects pending approvals, failed turns, blocked tasks, work an
  agent says is ready for review, merge conflicts, and failed checks.

## Governing intent

You approve what must be true; agents prove it to each other; the system
remembers your judgement.

- **Contracts.** Each task can carry a short contract — intent, invariants
  that must never break, check commands that must pass, the paths it may touch,
  and an optional behaviour probe. Agents may propose one (the orchestrator does
  so by default); only a person approves it, which hash-pins it so no agent can
  change it afterwards. The Lens judges each clause on the exact current diff:
  satisfied, violated, or unproven, with the evidence.
- **Adversaries.** "Attack with an adversary" starts an agent from a
  *different provider* on a scratch copy of the change whose only job is to
  break it, reporting findings — demonstrated breaks pinned to the invariant
  they break. Breaks go straight back to the builder. **Auto-attack** does this
  by itself when a task moves to review: once per diff, after the builder's
  turn ends, within the agent limit, and at most three automatic rounds per
  change (set per project in its header) before it asks you.
- **Test the tests.** Mutation testing plants small deliberate bugs in the
  changed lines (in a scratch checkout) and runs the contract's check. A bug the
  tests don't notice is shown with the exact line, proving "tests pass" says
  nothing about it.
- **Behaviour, not text.** A probe command runs on the base and on the change;
  you review the outputs that changed.
- **If this goes wrong.** Every change is rated reversible, behind a flag, or
  hard to take back (migrations, destructive SQL, infrastructure, public API,
  version bumps), with an undo plan.
- **House rules.** Tick "make this a house rule" on a comment, or mark a flag
  "fine here", and the workspace learns it: every agent is told the rules, and
  the Lens enforces the ones with a pattern on every product.
- **Track records.** Each provider earns a record per kind of work — gamed
  checks, contracts kept and broken, adversary attacks survived, test strength.
  `provider: "auto"` routes new work to whoever earned it.
- **The Brief.** Mission control opens on what happened since you last looked,
  across every product, and sorts every change into *needs you*, a random
  *audit sample*, or *cleared* — with reasons, never a score. Audits produce a
  stated bound: "30 audits, 0 defects: with 95% confidence, at most 10% of
  cleared changes are defective." One key per decision.
- **Planned collisions.** `plan_order` groups tasks into waves whose claimed
  paths never overlap, and the map's radar shows planned work that would
  collide before anyone writes code.

## Views you ask for

The workspace has no fixed dashboard. Click **New view** and say what you want
to see — "what needs me in Billing, which codex agents are working, and
collisions" — and it builds the view at once from its widgets, on live data,
telling you how it understood each part. Change it the same way: "make the map
full width, remove the feed, add track records, dark mode". Choose **Refine
with Claude Code** (or Codex) and a designer agent reworks the layout through
two MCP tools, `save_view` and `configure_workspace`, which can touch only that
view and your own appearance.

Twelve templates start you off — morning triage, swarm control, release
captain, test integrity watch, provider showdown, conflict prevention, product
owner, team lead, deep focus, audit hour, night-shift handover, blank — each
scopable to one project. **Customize** adds, resizes, reorders, rescopes, or
removes widgets by hand. Views can be shared with the team; appearance (theme,
density, accent) and where the app opens are per person.

A view is data, never code: twelve hand-built widgets with closed filter sets,
validated by the host.

## The Lens

Every work unit opens on the **Lens**, a review built for someone reading many
agents' changes a day. It is deterministic: no model judges your code.

- **A verdict and an attention budget.** One sentence says what to read first;
  a bar shows how many changed lines need you, how many are ordinary source,
  and how many are skippable (lockfiles, generated output, snapshots,
  whitespace).
- **Integrity flags for gamed checks.** Agents under pressure make checks pass
  instead of making code right. The Lens flags test expectations bent to match
  the code, removed assertions or test cases, skipped or `.only` tests, CI and
  test-config changes, code that behaves differently under test, suppressed
  type or lint errors, swallowed exceptions, and likely secrets — always
  judged against the base, never against the agent's own earlier edits.
- **Provenance for every hunk.** Each hunk is traced to the agent turn whose
  edit wrote it. "Why?" shows what the agent was asked and what it said just
  before editing. A hunk no recorded agent action wrote — a shell script, a
  hand edit — is called out, as is work outside the task's claimed paths.
- **Replay.** After every agent turn the host snapshots the worktree into a
  hidden Git ref. Scrub or play the timeline and the whole Lens re-judges just
  that turn's slice: which turn bent the test, and what it was told to do.
- **Comments go to the agent.** Click a line number, write a comment, and
  **Send to agent**: it becomes the agent's next instruction (queued if it is
  busy). **Ask the agent about these flags** sends every flag at once.

## The living map

**Mission control → Map** shows a project's code as territory: tiles sized by
bytes, painted by the branches changing them, outlined where a task has
claimed ground, with each live agent pulsing where it last wrote. The
**collision radar** asks Git's `merge-tree` whether any two active branches
already conflict with each other — before either merges — and lists the files.
Click a folder to zoom; click a changed file to review its branch.

## Threads

A thread is a durable conversation with one agent; each message runs one turn,
and later turns resume the provider's own session. Start one from a task, from
the orchestrator, or from a work unit's **Thread** tab.

| Provider | Launched as | Resumed with |
| --- | --- | --- |
| Claude Code | `claude -p --output-format stream-json` | `--resume <session>` |
| Codex | `codex exec --json` | `codex exec resume <thread>` |

Each thread has a permission mode — **Plan** (read-only), **Supervised** (asks
you before each tool; Claude Code only), **Auto-accept edits** (the default),
**Auto**, or **Full access** — mapped onto the provider's own flags. Only a
person can grant Full access; an agent starting a sub-agent cannot. Only one turn runs per worktree at a time, **Stop** interrupts it, and the
agent's edits appear in Files, Diff, and Checks like any other change. Set
`REVIEW_WORKSPACE_CLAUDE_BIN` or `REVIEW_WORKSPACE_CODEX_BIN` if the CLI is not
on your `PATH`; it must already be installed and signed in.

## Trusted gates

Gates are the checks that back a merge-readiness claim — your test suite, your
linter, your build.

- Definitions live in host-owned storage **outside** the worktree, so a branch
  cannot alter the checks that judge it.
- A repository may ship `.review-workspace-gates.json`, but it is only ever a
  **proposal**. The host normalises and hashes it and will not execute it until
  you approve it explicitly.
- Execution is structured (`shell: false`), with an environment allowlist,
  output limits, and timeouts.
- Results are pinned to the exact diff fingerprint they ran against, so a result
  goes stale the moment the code moves under it.

## Requirements

- **Node.js 24 or newer.** The host uses the built-in `node:sqlite` module.
- **pnpm 11 or newer.**
- **Git** on your `PATH`.

## Desktop app

Review Workspace is also a desktop app for macOS, Windows, and Linux. It is the
same host and interface in one window: open it and you are in Mission control.

- **Finds your tools.** Apps opened from the Dock or Start menu don't get your
  terminal's `PATH`, so the app asks your login shell for its environment once
  at startup. `claude`, `codex`, `git`, and anything else your terminal can run
  are found, with the same API keys and settings.
- **Brings its own runtime.** The host runs on the app's built-in Node, so
  Node.js and pnpm are not needed to use it. Git and the agent CLIs (installed
  and signed in) still are.
- **Shares your workspace.** It uses the same data folder as the command-line
  host. If a host is already running on port 4317 it opens that one instead of
  starting a second.
- **Tells you when you're needed.** The dock badge counts what needs you, and a
  notification appears when something new does while the window is in the
  background.
- On macOS, closing the window leaves agents running; quit the app to stop
  them. **File → Restart Workspace** restarts the host; **Help → Open Workspace
  Log** shows its log.

**Get it.** In GitHub, open **Actions → Desktop app → Run workflow**; when it
finishes, download the installer for your system from the run's artifacts
(`.dmg` for macOS, `.exe` for Windows, `.AppImage` or `.deb` for Linux). Pushing
a tag such as `desktop-v0.10.0` also attaches them to a release.

The builds are not yet signed with an Apple or Microsoft certificate. On macOS,
the first time, right-click the app and choose **Open** (or run
`xattr -dr com.apple.quarantine "/Applications/Review Workspace.app"`). On
Windows, choose **More info → Run anyway**.

**From source:** `pnpm install && pnpm desktop` builds everything and opens the
app; `pnpm desktop:dist` builds installers for the system you are on, into
`apps/desktop/release/`.

## Install and run

```bash
npx @review-workspace/host
```

Nothing is installed permanently and no configuration is needed. Review state and
approved checks are stored in your OS application-data directory, deliberately
outside every observed worktree.

Open `http://127.0.0.1:4317`, choose **Observe worktree**, and point it at any
existing Git worktree. Registration is the only manual step — after that, edits
show up on their own, within about 350ms of a file settling.

To work on Review Workspace itself, build from source instead:

```bash
pnpm install && pnpm build && pnpm start
```

```
review-workspace [--data-dir PATH] [--worktrees-dir PATH] [--port PORT] [--lan] [--open] [--version]
review-workspace users add NAME [--owner] | list | remove NAME | token NAME
```

By default the server binds to `127.0.0.1` and you need no sign-in.

## Housekeeping

The host cleans up only what it created. Every 6 hours, or from **Settings →
Clean up now**, it removes adversary scratch checkouts beyond the newest two
per change, mutation and probe checkouts unused for 7 days, scratch for changes
that are unregistered or archived for 30 days, checkpoints beyond the newest 300
per change, and run files left by a crash. Settings shows what would go first.
Registered worktrees are never removed.

| Variable | Default |
| --- | --- |
| `REVIEW_WORKSPACE_SCRATCH_IDLE_DAYS` | `7` |
| `REVIEW_WORKSPACE_ARCHIVE_RETENTION_DAYS` | `30` |
| `REVIEW_WORKSPACE_MAX_CHECKPOINTS` | `300` |
| `REVIEW_WORKSPACE_HOUSEKEEPING` | on; `off` disables the timer |

## Team use

Run the host with `--lan` and add people with `review-workspace users add NAME`
or the **Team** dialog. Each person signs in once with their token; everything
they and their agents do is attributed on the boards. Rotate a token to revoke
it. Traffic is plain HTTP, so use a trusted network or a VPN such as Tailscale.
A signed-in teammate can run agents on the host machine, so an account is
equivalent to shell access there — see [SECURITY.md](SECURITY.md).

## Design principles

- Git and trusted gates are authoritative.
- Risk is shown as **reasons**, never as a score. The numeric sort key exists but
  is never rendered.
- Existing worktrees are never deleted implicitly.
- Never invent monetary cost estimates from token usage.
- Control is explicit: an agent runs only in a thread the operator started, and
  its claims never stand in for Git evidence.

## Project status

Version `0.8.0`. Used daily against real worktrees, with integration,
security, accessibility, and packaging suites green on Linux and Windows.

Pre-1.0, so the schema may still change. `stalled` uses a fixed three-minute
threshold of transcript silence and cannot yet distinguish an interrupted agent
from one inside a long tool call, so expect the occasional false positive.

Projects, tasks, the shared board over MCP, the orchestrator with sub-agent
swarms, supervised approvals for Claude Code, mission control, and team access
are implemented, alongside the repo and agent channels. Commit/push/PR from the
UI, per-turn checkpoints, terminals, more providers, and mobile clients are
**not** yet. See
[`context/`](context/) for the full state, the decision log, and the ordered next
steps; it is the durable handoff for both people and agents.

The public integration artifact is the workspace schema, published as
[JSON Schema](packages/workspace-schema/schema/workspace.schema.json) and
[OpenAPI](packages/workspace-schema/openapi.json), and kept independent of any
particular agent protocol.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the architecture map, the development
loop, and how to add support for another agent's transcripts. Security reports
go through [SECURITY.md](SECURITY.md) — please do not open a public issue for a
vulnerability.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
