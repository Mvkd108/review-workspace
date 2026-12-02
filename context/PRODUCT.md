# Product context

## Thesis

A control room for one developer — and then a team — driving many coding agents
across many products at once, often fifteen products over a fifteen-hour day.
The system has to say, at any moment, what each agent is doing, what is done,
what is blocked, and what needs the person, without them opening a terminal.

- **Projects** are products (one or more repositories). **Tasks** are the units
  of work; each one an agent picks up gets its own branch and worktree.
- **An orchestrator agent** per project plans the work, starts agents from
  different providers, follows their results, and lets them start sub-agents.
- **The shared board** is the context every agent and person works from: who is
  on what, which paths are claimed, decisions, blockers. Agents read and write
  it through the host's MCP server.
- **Mission control** shows every project and what needs the person first; the
  **review queue** judges each worktree on Git evidence and trusted checks.

Agents' reports are claims. The work unit — a worktree judged by Git and gates —
stays the unit of truth, which is why unmanaged worktrees from any tool remain
reviewable too.

## Direction

Built for the owner's own daily use first, and then for a team sharing one
workspace. The project is built on top of T3 Code (`pingdotgg/t3code`) and works toward
feature parity with it: managed agent threads, approvals, worktree per thread,
Git actions, checkpoints, terminals, more providers, and eventually remote and
desktop surfaces. The review strengths of this codebase — Git evidence, trusted
gates, reason-first ranking — stay on top of that.

## Durable principles

- Git CLI output is authoritative; do not substitute a JavaScript Git model.
- Gate definitions are host-owned and hash-pinned.
- Show risk reasons, never the internal numeric score.
- Never invent monetary cost estimates from token usage.
- Never delete worktrees implicitly.
- Keep stable navigation, diff, approval, and stop surfaces hand-built.
- Bind to `127.0.0.1` until remote access has real authentication; team
  access comes through that authentication, never by opening the port bare.
- Keep the UI shell fast and never render one DOM row per file of a large diff.

## Origin

The project originated from the gap between chat-shaped coding harnesses and a
malleable, higher-level workspace. Research found that dispatch is widely served
while verification, review throughput, merge safety, and interruption handling
remain the operator bottleneck.
