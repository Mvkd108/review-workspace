# Conductor — architecture

Status: frozen design, 2026-09-01. Implementation not started.
Governed by `LAUNCH_CONTRACT.md` (pivot freeze, same date).

## Shape

```mermaid
flowchart LR
  Operator[Operator] --> CommandUI[CommandCenterUI]
  CommandUI --> GeneralAgent[GeneralPurposeAgent]
  GeneralAgent --> Intent[TypedActionPlan]
  Intent --> Frameworks[VersionedFrameworkRegistry]
  Frameworks --> Policy[DeterministicPolicyEngine]
  Policy --> ApprovalGate[RequiredApprovalGate]
  ApprovalGate --> Pipeline[ApprovedPipeline]
  Pipeline --> Registry[AgentAndSessionRegistry]
  Registry --> Codex[CodexAppServerAdapter]
  Registry --> Cursor[CursorSDKAdapter]
  Registry --> Claude[ClaudeCLIAdapter]
  Registry --> OpenCode[OpenCodeServerAdapter]
  Registry --> Copilot[CopilotACPAdapter]
  Codex --> Worktrees[IsolatedWorktrees]
  Cursor --> Worktrees
  Claude --> Worktrees
  OpenCode --> Worktrees
  Copilot --> Worktrees
  Worktrees --> Verify[ReviewWorkspaceGitAndGates]
  Verify --> ReviewGate[ReviewGate]
  ReviewGate --> Operator
  Pipeline --> EventJournal[LocalEventJournal]
  EventJournal --> CommandUI
```

The load-bearing property of that diagram: **the general-purpose agent never
reaches an adapter.** It produces a typed action plan and stops. Everything
downstream of `TypedActionPlan` is deterministic, and the approval gate sits
between the plan and any protected side effect.

## Controlled orchestrator, not a free-running supervisor

The distinction is the whole design.

A supervisor would decide, on its own initiative, which agent does what and when
to stop. That is precisely the judgement the operator is keeping, and a
supervisor is also free to route around a review gate — which would make the
gate decorative.

A controlled orchestrator interprets and proposes. It renders targets, messages,
permissions, worktrees, and gates for approval. After approval it executes what
was approved and nothing else. A run is reproducible from its plan plus its
pinned framework version, which a supervisor's runs would not be.

The model earns its place in interpretation, not authority.

## Packages

**`packages/conductor-schema`** — the control contract, versioned independently
of the review contract so orchestration churn does not move the review schema.
Carries: agent and session capabilities, versioned framework definitions,
normalized events, pipeline states, approvals, questions, and durable run
records.

**`packages/conductor-core`** — the mechanism, with no vendor knowledge: the
agent and session registry, the framework registry and compiler, the
deterministic pipeline state machine, worktree writer leases, adapter contracts,
event normalization, cancellation, and restart recovery.

**`apps/host`** — composes the conductor **beside** `WorkspaceService`, not
inside it. The review service keeps working if the conductor is absent or
disabled. One loopback API and event stream; conductor state in host-owned
SQLite alongside review state.

**`apps/web`** — adds a command timeline, plan approval, live run cards, routed
questions, and review and rework actions, reusing the existing project rail and
review detail rather than replacing them.

## Sessions and routing

Every available agent or resumable chat is a registry entry: real identity,
provider, model, session id, project and worktree, capabilities, optional roles.

**Sol is one entry, backed by GPT-5.6 Sol, with no privileged position.** It is a
name the operator uses, not a component. Any registered agent can hold the
prompter, reviewer, or executor role.

Named target → route there, always. Unnamed → the controller may select from
declared capabilities and must justify the choice in the approval preview.
Silent substitution is forbidden; a missing model or capability stops at approval
with an explicit choice.

Conversation context is preserved through vendor session identifiers. An existing
GUI chat can be reused **only** when its vendor exposes it through a supported
SDK or CLI. Otherwise the conductor creates a persistent managed session. No
scraping, no clicking.

## Frameworks

A framework is a reusable named workflow. `Framework-1` might assign GPT-5.6 Sol
as prompter and reviewer with Grok 4.6 executing; `Framework-2` might assign Opus
as prompter and reviewer with Kimi executing. The two share no models and both
must work.

Stored versioned. Every run pins the version it started with, so editing creates
a new version and history stays reproducible. Global with per-project overrides.
Permissions may narrow global policy, never widen it. Export and import as
validated JSON without credentials or session tokens.

## Adapter strategy

Capability-based, because the backends are genuinely not uniform: create, resume,
fork, stream, cancel, permission handling, local or cloud runtime, subscription
or API-key auth. A backend declares what it supports; the conductor routes around
limits rather than failing at them, and the diagnostics screen explains an
unsupported operation *before* a run is approved.

Implementation order, each contract-tested against the same suite:

1. **Codex** — `codex app-server` JSON-RPC for threads, turns, streaming,
   approvals, resume, fork. Cached ChatGPT/Codex login or `CODEX_ACCESS_TOKEN`.
   `app-server generate-ts` emits TypeScript bindings for the protocol, so the
   adapter is generated against the real contract rather than hand-written.
   `codex mcp-server` is **not** the backbone.
2. **Cursor** — the TypeScript `@cursor/sdk` local-agent path with explicit
   `cwd`, streaming, resume, sandbox and hooks; user API key on the user plan.
   Agent CLI print/stream-json only if the SDK spike exposes a blocker.
3. **Claude Code** — unmodified `claude -p --output-format stream-json --resume`,
   so the operator's own supported login works. The Agent SDK / API-key path is
   an optional adapter mode, not the subscription MVP.
4. **OpenCode** — local server and TypeScript SDK for sessions, prompts, aborts,
   permissions, events. Do not depend on its explicitly unsupported Claude
   subscription OAuth path.
5. **Copilot** — ACP where session semantics suffice, CLI programmatic mode
   otherwise.

Verified on this machine 2026-09-01: `codex app-server` and `codex exec` present;
`opencode serve`, `opencode acp`, `opencode session` present; `copilot -p`,
`--acp`, `--name`, `--continue` present. Claude Code CLI not on PATH here.
`@cursor/sdk` **unverified** — an earlier claim that Cursor could not be driven
was made from the editor launcher's `--help` and was wrong about the SDK, which
that test could not have shown. Verify before relying on it.

## Delivery stages

1. Fake adapter, framework registry, durable pipeline core. Prove framework
   versioning and compilation, plan approval, routing, restart recovery,
   cancellation, question policy, and worktree locking with deterministic tests.
2. Codex and Cursor vertical slices: interpret a command, address a named or
   selected agent, relay the exact reply, send follow-ups, stream activity,
   resume after host restart.
3. Approved fan-out to two isolated implementer worktrees; on finish, trigger
   Git inspection and trusted checks rather than trusting completion text.
4. Framework builder and review loop: route Git, diff, and check evidence to the
   framework's reviewer, present its advice as advisory, require operator
   acceptance or rework.
5. Claude Code, then OpenCode, then Copilot behind the same contract.
   Unsupported capabilities degrade visibly.
6. Real-use pivot test across at least two projects and three backends.

Stage 1 uses a fake adapter deliberately. The mechanism — approval, locking,
recovery, cancellation — must be provably correct before a real vendor call makes
failures expensive and non-deterministic to reproduce.

## What stays true from the review half

Git is authoritative. Agent claims never advance work. Checks are host-owned and
hash-pinned. Risk shows reasons, never a score. Worktrees are never implicitly
destroyed. These are not renegotiated by the pivot; they are the reason the
control half can be trusted at all.
