# Product context

## Thesis

This is a coding-agent **review workspace** where review surfaces, rather than
the application shell, may eventually become generative. The immediate wedge is
absorbing agent output: what needs attention, why, and which branch is safe to
merge.

The fundamental unit is a work unit bound to a repository and worktree, not a
chat thread. Unmanaged work units make Claude Code, Cursor, Codex, and other
tools reviewable through Git and gates even when they cannot be controlled.

## Direction

Built for the owner's own daily use first, and then for a team sharing one
workspace. The project is built on top of T3 Code (`pingdotgg/t3code`) and works toward
feature parity with it: managed agent threads, approvals, worktree per thread,
Git actions, checkpoints, terminals, more providers, and eventually remote and
desktop surfaces. The review strengths of this codebase — Git evidence, trusted
gates, reason-first ranking — stay on top of that.

The earlier launch plan (phase gates, the seven-day kill test, the frozen
exclusions) was retired by the owner on 2026-12-02. It lives in
`archive/launch-plan/` as history only.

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
