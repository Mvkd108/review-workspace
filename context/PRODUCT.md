# Product context

## Thesis

This is a **multi-agent command center** for one operator on one machine.

Work is spread across several agent subscriptions — Codex, Claude Code, Cursor,
OpenCode, Copilot — each behind its own chat window. Moving a project forward
means switching apps, re-explaining context, and hand-carrying text between them.
The operator is the integration layer, and that is the whole cost.

The command center replaces that with one place to talk to, which drives the
others. The operator issues a command, approves a rendered plan, and watches. They
are asked questions at planning and review, and nowhere else.

The fundamental unit remains a work unit bound to a repository and worktree, not
a chat thread. Sessions may now be **managed** (created and driven by this
product) or **unmanaged** (observed only), and both are reviewed the same way.

## What completion means

An agent saying it finished is not evidence. Only fresh Git inspection and
current trusted checks can advance work to review-ready, and only the operator
can accept it. This rule survived the pivot unchanged and is the reason the
review half of the product exists.

## Two halves of one product

**Drive** — a conversational controller turns a command into a typed action plan;
a deterministic policy engine validates it, gates it on approval, and executes it
against registered agents in isolated worktrees.

**Verify** — Git inspection, trusted checks, risk reasons, and merge readiness
decide whether the resulting work is safe to accept.

Neither half is useful alone. Driving without verification produces unreviewed
output faster; verifying without driving is the observation-only product this
pivoted away from.

## Durable principles

- Git CLI output is authoritative; do not substitute a JavaScript Git model.
- Agent claims never advance work. Only Git evidence and current checks do.
- Gate definitions are host-owned and hash-pinned.
- Interpretation and execution are separate. A model may propose; only the
  deterministic policy engine may act.
- Show risk reasons, never the internal numeric score.
- Never invent monetary cost estimates from token usage.
- Never delete, reset, clean, or overwrite a worktree implicitly.
- One writer per worktree.
- Drive agents only through vendor-supported programmatic surfaces. Never
  automate a vendor chat UI.
- Keep stable navigation, diff, approval, and stop surfaces hand-built.

## Origin

The project began as a review workspace, from the gap between chat-shaped coding
harnesses and a malleable higher-level workspace: dispatch was widely served
while verification, review throughput, merge safety, and interruption handling
remained the operator bottleneck.

Building the review half made the larger bottleneck visible. Verification was
never the whole problem — the operator was still the router between agents. The
pivot keeps the verification work intact and adds the control layer above it.
