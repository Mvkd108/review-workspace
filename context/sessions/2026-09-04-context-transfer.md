# Context transfer — 2026-09-04

Written to hand this project to another person or agent. Read
`context/README.md` for the standing order of context files; this is the
compressed current standpoint.

## What this project is now

A **multi-agent command center** for one operator on one machine, in two halves:

- **Drive** — a conductor turns an operator command into a typed action plan, a
  deterministic policy engine gates it on approval, and an executor runs it
  against registered agents in isolated worktrees.
- **Verify** — Git inspection, trusted checks, risk reasons, and merge readiness
  decide whether the resulting work is safe to accept.

It began as a review workspace (the verify half). It pivoted on 2026-09-01 when
the larger cost became clear: verification was solved, but the operator was still
the router between Codex, Claude Code, Cursor, OpenCode, and Copilot.

Governed by `context/LAUNCH_CONTRACT.md` (pivot freeze, 2026-09-01), which
replaced the observation-only freeze of 2026-08-22 rather than being bypassed.

## The one thing to know before touching anything

**No agent has ever been driven.** `FakeAdapter` is the only implementation of
`AgentAdapter`. Every conductor test runs against a scripted fake. The mechanism
— approval, locking, recovery, cancellation, question routing — is proven; the
vendor integration is not started.

That was deliberate: a real vendor call makes a mechanism failure expensive and
non-deterministic to reproduce. But it means nothing here has met a real agent,
and the first adapter will find things.

## Repository state

| | |
| --- | --- |
| Branch | `main`, **10 commits ahead of origin, nothing pushed** |
| Tags | `pre-pivot-checkpoint` (`29ca8d1`), `v0.4.0-beta.0` |
| Workspace schema | `0.5.0-beta.0` |
| Conductor schema / core | `0.1.0`, versioned independently |
| Published | GitHub prerelease `v0.4.0-beta.0` only. **npm scope unreserved, nothing published** — the README's `npx` line does not resolve |

Tests, all passing: conductor-core 87, host 100, web 94, workspace-schema 6,
conductor-schema 3. Build, packed smoke, and strict context check pass.

`pre-pivot-checkpoint` holds the observation-only product, still independently
buildable. Conductor work starts after it and is not mixed into it.

## What exists

**`packages/conductor-schema`** — control contract: agent capabilities, framework
definitions, normalized events, run states, approvals, run records.

**`packages/conductor-core`** — the mechanism, no vendor knowledge:

- `policy.ts` — the only component permitted to authorise execution. Structural
  rejections no approval can override; fan-out derived from the plan's shape
  rather than trusted; `final-acceptance` never pre-approvable.
- `leases.ts` — one writer per worktree, keyed on the canonical path. Breaks only
  when a heartbeat lapsed **and** the process is gone.
- `pipeline.ts` — run state machine, illegal transitions throw. Restart recovery
  refuses to resend a dispatched step with no recorded outcome.
- `run-store.ts` — durable runs. `recordDispatch` is separate and synchronous so
  it cannot be batched behind the send it must precede.
- `compiler.ts` — framework + command → plan, pinning the framework version.
- `questions.ts` — implementer questions route to reviewer, then prompter; scope
  changes and escalations reach the operator.
- `executor.ts` — drives a plan; `answer()` continues a blocked run in the same
  vendor session.
- `fake-adapter.ts` — the only adapter.

**`apps/host`** — `ConductorService` composed *beside* `WorkspaceService`, behind
`--conductor`, off by default. Routes under `/api/v1/conductor`: agents,
diagnostics, frameworks, preview, runs, answer, cancel, recovery, SSE events.

**`apps/web`** — project-first navigation, review detail with five tabs, and
generated review surfaces (`viewSchema.ts`, `generateView.ts`,
`GeneratedReview.tsx`) that arrange panels by the shape of the change. No
conductor interface yet.

## Invariants that must not be broken

These are load-bearing. Each has a test, and several were learned by getting them
wrong first.

1. **Git is the only completion authority.** An agent saying it finished is not
   evidence. Only fresh Git inspection and current checks advance work.
2. **Interpretation cannot execute.** A model may propose a typed action plan;
   only the deterministic policy engine acts on one.
3. **Posting a plan is not approving it.** The executor re-derives what a plan
   requires, so no API path can approve its own side effects.
4. **One writer per worktree**, on canonical paths.
5. **Worktrees are never deleted, reset, or cleaned.** Creation is now allowed;
   removal never was and still is not.
6. **A dispatched step with no outcome is never resent.** Surfaced for a decision
   instead. A *blocked* step is different — its outcome is known, so it resumes.
7. **No vendor chat UI is automated.** Only surfaces vendors ship for
   programmatic use.
8. **Generated surfaces are arranged, never authored.** A description the
   renderer does not understand falls back to the hand-built surface.
9. **`--summarize` is the only path that reads message content in the review
   half**, off by default, loopback-enforced. The conductor stores relayed
   content by design; `SECURITY.md` keeps those two promises separate.

## Verified backends, 2026-09-01

Checked by running the CLIs on this machine, not from documentation:

| Backend | Headless | Resumable session | ACP |
| --- | --- | --- | --- |
| Codex | `codex exec` | `codex resume` / `fork` | via `app-server` |
| OpenCode | `opencode run` / `serve` | `opencode session` | `opencode acp` |
| Copilot | `copilot -p` | `--name` / `--continue` | `copilot --acp` |
| Claude Code | CLI **not on PATH here** | `--resume` once installed | — |
| Cursor | unverified | unverified | unverified |

`codex app-server generate-ts` emits TypeScript bindings for its protocol — use
those rather than hand-writing the adapter. Two backends speak ACP natively,
which resolves the "AHP reducer spike" the old contract gated Phase 0b behind and
which never had a definition.

**Cursor is unresolved in both directions.** An earlier claim in this project
that Cursor could not be driven came from running the editor launcher's `--help`,
which could never have revealed `@cursor/sdk`. Verify before building on it.

## Gotchas that cost real time here

- **Windows 8.3 short paths.** `C:\Users\RUNNER~1` and its long form are the same
  directory, and `path.resolve` preserves whichever it was handed. This made the
  host's data-directory guard **fail open**, and gave one repository two
  identities. Everything comparing paths now canonicalises through
  `realpathSync.native`. This machine's temp path has no 8.3 alias, so the bug is
  invisible locally — reproduce by pointing `TEMP` at a short alias (recipe in
  `2026-09-01-path-canonicalisation.md`).
- **Unhandled rejections kill the daemon.** Node's default policy ends the
  process. A background callback that returned `void somePromise()` took the
  whole host down silently. Callbacks invoked from queues or timers must catch.
- **`pnpm test` needs the library packages built.** The root `pretest` handles it;
  do not remove it or a clean clone fails.
- **Host suites are filesystem-heavy on Windows**; `apps/host/vitest.config.ts`
  raises the hook timeout to 30s for that reason.

## Open decisions, not open code

1. **Ambiguous steps after a restart.** When a step dispatched and nothing says
   whether it landed, the options are to ask the agent's own session what it saw,
   or to ask the operator. This shapes the recovery interface. Currently it is
   only surfaced.
2. **Pushing.** Ten commits are unpushed. The network was down for most of the
   pivot work and is back now.
3. **npm scope.** `@review-workspace` is unreserved; owner account action.

## Next work, in order

1. **The conductor interface in `apps/web`** — command timeline, plan approval,
   live run cards, routed questions. The host API is complete enough to build
   against. This is the largest remaining stage-1 item.
2. **The Codex adapter** via `codex app-server`, with generated bindings. First
   contact with a real agent.
3. **Cursor**, once `@cursor/sdk` is verified either way.
4. **The real-use pivot test** in `LAUNCH_CONTRACT.md`: two projects, three
   backends, recording incorrect routing, duplicate execution, lost resumes, and
   unsafe permissions.

The seven-day kill test from the old contract is **closed as superseded**, neither
passed nor failed. It recorded one real day against a product that no longer
exists. What it proved is preserved in `context/kill-test/README.md`; what it
never proved — gate states in real use — carries forward.
