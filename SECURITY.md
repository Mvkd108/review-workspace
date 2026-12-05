# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's **Report a
vulnerability** button on the repository's Security tab, rather than opening a
public issue.

Include what you did, what happened, and what you expected. A proof of concept
helps. You will get an acknowledgement, and a fix or an explanation of why the
behaviour is intended.

This is a small project without a paid security team, so please allow reasonable
time before public disclosure.

## What this software does on your machine

Review Workspace is a local daemon. Understanding its points of contact with
your system is the fastest way to judge whether a report matters.

**It executes processes you approved.** Trusted gates run real commands. They
are spawned with `shell: false` and an explicit argument vector, so there is no
shell interpolation, and they run with an environment allowlist, an output cap,
and a timeout. Definitions are stored outside the observed worktree and pinned by
hash. A repository may *propose* gates via `.review-workspace-gates.json`, but a
proposal is inert until a human approves it — this is the boundary that stops a
malicious branch from running code by being cloned.

**It reads agent transcript files.** Those files can contain whatever was said to
or by an agent, including secrets a user pasted into a chat and credentials that
appeared in tool output. Review Workspace reads only the working directory and
turn-boundary markers, and puts neither message content, tool output, nor the raw
transcript path into its snapshots or its API. Treat any change that widens what
the agent channel reads or exposes as security-relevant.

**It runs Git against your repositories.** Inspection is read-only and
non-mutating, including conflict detection, which uses `merge-tree` rather than
an actual merge. Two writes exist. `git worktree add` runs when an agent starts on a task,
creating a new branch and worktree outside your checkouts. And after each turn
in a worktree the host runs agents in, it takes a **replay checkpoint**: the
working tree is written as a commit object through a private copy of the index
(`GIT_INDEX_FILE`) and referenced from `refs/review-workspace/checkpoints/…`.
The worktree, its real index, HEAD, and every branch stay untouched; those
hidden refs are removed when the work unit is unregistered. Observed worktrees
the host does not run agents in are never checkpointed. Worktrees are never
deleted implicitly.

**It runs coding agents.** Threads launch Claude Code or Codex with a working
directory in a task's worktree, the prompt on stdin, and `shell: false`. An
agent's permission mode decides what it may do; **Full access** runs commands
without prompts, and only a person can choose it — an agent starting a
sub-agent cannot. Agents reach the host through its MCP endpoint at `/mcp`,
which accepts only loopback connections bearing a per-turn token. The token is
written to a `0600` run file under the data directory, never to argv or the
environment, and stops working when the turn ends.

**It runs contract commands, mutants, probes, and adversaries.** A task's
contract may carry check and probe commands. An agent may *propose* them, but
they run only after a person approves the contract, which hashes it; an agent
cannot change an approved contract. Commands run with `shell: false`, an
environment allowlist, an output cap, and a timeout. Checks run in the agent's
worktree, like trusted gates. Mutation testing, behaviour probes, and
adversary agents run in **host-owned scratch checkouts** (detached worktrees
under the worktrees directory's `.scratch` folder, reset to a snapshot before
each use), so the agent's worktree is never modified. Dependency folders such
as `node_modules` are linked into scratch checkouts from the agent's worktree.

**The desktop app runs the same host.** It starts the host as a child
process on loopback with the same data folder and rules as the command line, and
shows it in a sandboxed window with no Node access. Links to anything but the
host open in your browser. At startup it runs your login shell once
(`$SHELL -ilc 'env'`) to read the environment a terminal would have, and passes
that to the host, so agents see the same variables (including API keys) your
terminal does. Builds are currently signed ad hoc on macOS and unsigned on
Windows; verify where you downloaded them from.

**It removes only what it created.** Housekeeping deletes scratch checkouts
under `.scratch`, checkpoint refs under `refs/review-workspace/checkpoints/`
with their rows, and orphaned files in its own run directory. Before removing a
path it resolves the scratch root, refuses anything outside it, and refuses any
path that is a registered worktree. It never follows a symbolic link, so a
linked `node_modules` folder in an agent's worktree survives. Archived changes
keep their scratch and checkpoints for 30 days.

**It serves an HTTP API.** By default the server binds to `127.0.0.1` and the
person at the machine needs no sign-in. A request counts as local only when it
arrives on the loopback interface *and* names a loopback host, so DNS rebinding
cannot pose as it. Mutating requests with a foreign `Origin` are refused.

With `--lan` the server listens on every interface for team use. Everyone not
at the host machine must sign in with a token created by
`review-workspace users add` or the Team dialog. Tokens are stored only as
SHA-256 hashes, can be rotated (revoking the old one) or removed, and a sign-in
sets an `HttpOnly; SameSite=Strict` cookie. Traffic is **plain HTTP**: use a
trusted network or a VPN such as Tailscale, or put a TLS proxy in front.

**Every signed-in person can run agents on the host machine**, including with
Full access, so a teammate's account is equivalent to shell access as the user
running the host. Members differ from owners only in managing users. Only give
accounts to people you would give that access.

**Views are data, not code.** A view, whether composed from a sentence or
saved by a designer agent, is a list of widgets from a fixed catalog with
closed filter sets; the host refuses unknown widget types and drops unknown
filters, so no agent can put markup or script on the page. Designer agents run
read-only, see only `save_view`, `configure_workspace`, and `whoami`, may save
only the view they were started for, and change only the appearance of the
person who asked. Only a view's owner can edit or delete it; shared views are
read-only to others.

## Things that are in scope

- Executing a gate that was never approved, or executing a definition that
  differs from the approved one.
- Escaping the argument vector into a shell.
- Message content, tool output, or other transcript payload leaking into the
  API, the snapshot, or the UI.
- Path traversal out of the static asset root or an observed worktree.
- Any mutation of an observed repository, including a stray commit, checkout,
  reset, or worktree removal.
- Reaching the API from off-host in a default configuration, or without a
  valid token under `--lan`.
- Calling `/mcp` without a live agent token, from off-host, or acting as a
  different agent than the token's.
- An agent starting another agent with Full access.
- A checkpoint changing a worktree's files, index, HEAD, or branches, or being
  taken in a worktree the host only observes.
- A contract command running before a person approved the contract, or after
  the contract changed without re-approval.
- Mutation testing, a probe, or an adversary modifying an agent's worktree
  rather than a scratch checkout.
- Housekeeping removing a registered worktree, a path outside the host's
  scratch or run directories, or anything reached through a symbolic link.
- A merge-readiness claim that reports `ready` for a branch Git says conflicts.

## Things that are not vulnerabilities

- Anything requiring an attacker who already has your user account. A local
  daemon cannot defend against that.
- The absence of authentication for the person at the host machine on
  `127.0.0.1`. That is the design.
- A signed-in teammate running commands on the host through an agent. That is
  what an account grants.
- Token interception on a network you chose to run `--lan` over without TLS.
- A gate you approved doing something destructive. Approval is the control, and
  the definition is shown before you approve it.
- Reading transcripts from your own home directory. That is the feature.
- `unknown` agent state when a transcript format changes. Declining to guess is
  intended behaviour.

## Supported versions

Pre-1.0. Fixes land on the default branch; there are no maintained release
branches yet.
