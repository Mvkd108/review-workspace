# Launch contract — pivot freeze

Freeze date: 2026-09-01
Supersedes: the observation-only freeze of 2026-08-22
Pre-pivot checkpoint: tag `pre-pivot-checkpoint` at commit `29ca8d1`

This document is the architecture freeze and scope guard for the multi-agent
command center. Every subsequent model must work from these definitions.
Changing this contract requires an explicit owner decision and a new dated
freeze.

## What changed, and why the previous freeze was replaced

The 2026-08-22 freeze defined a **local-only review workspace for unmanaged Git
worktrees** and listed agent control — launching, steering, approving,
cancelling, holding sessions — under explicit exclusions.

The product pivoted. The command center drives agent sessions by design, so that
exclusion is no longer a boundary the product respects; it is the product. Rather
than quietly building past a frozen contract, the contract is replaced.

What the old freeze got right is kept verbatim: Git as the only completion
authority, host-owned checks, worktree preservation, no numeric risk score, and
the refusal to automate vendor chat UIs. What it forbade about agent control is
lifted, deliberately and on the record.

The seven-day kill test from the previous freeze is **closed as superseded**. It
recorded one real day (2026-08-24) against a product that no longer exists, and
the consecutive-day chain broke on 2026-08-25. What it proved is preserved in
`kill-test/README.md`; the pivot test in this contract replaces it.

## Product identity

- **Product name:** Review Workspace remains the name of the review half. The
  product as a whole is the **command center**; a public product name is not
  frozen yet and must be chosen before any rename.
- **Repository:** `review-workspace`, at `https://github.com/Mvkd108/review-workspace`.
- **Packages:** `@review-workspace/schema` and `@review-workspace/adapter-api`
  keep the review contract. `@review-workspace/conductor-schema` and
  `@review-workspace/conductor-core` carry the control contract and are versioned
  **independently**, so the review contract does not move every time
  orchestration does.
- **Versioning:** semver, schema-locked, `0.x` during beta. A schema change bumps
  its own package version, JSON Schema, OpenAPI, and contract test in the same
  commit. The workspace schema moves to `0.5.0-beta.0` at this freeze;
  `conductor-schema` starts at `0.1.0`.

## Scope

**Personal and local-first.** One operator, one machine. The server binds to
`127.0.0.1`. There is no multi-user model, no hosted control plane, and no
remote access. `--lan` stays refused.

**Project-first.** Navigation is by repository, then worktree. A work unit is
bound to a repository and worktree, never to a chat thread.

**Managed and unmanaged sessions.** A managed session is created and driven by
this product through a vendor-supported programmatic surface. An unmanaged
session is observed only, through transcripts and Git. Both are reviewed
identically; neither is trusted to report its own completion.

**Explicit plan and review gates.** Interpretation is separate from execution. A
model may propose a typed action plan; only the deterministic policy engine may
execute one, and only after the required approval.

## Authoritative states

The four review vocabularies from the previous freeze — agent, work unit, review,
checks — carry over unchanged and remain authoritative for the review half. The
control half adds:

### Run — lifecycle of an approved pipeline

| State | Definition |
| --- | --- |
| `planned` | A typed action plan exists and is rendered, but nothing has executed. |
| `awaiting-approval` | The plan requires an approval the operator has not given. |
| `running` | Approved and executing. |
| `blocked` | Halted on a question, a denied permission, or a material scope change. Requires an operator or planner decision. |
| `cancelled` | Stopped by the operator. Side effects already committed are not undone. |
| `failed` | An adapter or step failed terminally. |
| `complete` | Every step finished. This says nothing about whether the work is correct or acceptable. |

`complete` is a statement about the pipeline, never about the change. Only Git
evidence and current checks move work to review-ready.

### Approval — what requires the operator

Protected side effects, each individually gateable by standing policy:

planning decisions · writes to a worktree · running commands · creating a
worktree · fan-out to multiple agents · elevated tool permissions · cancellation
· final acceptance.

A standing policy may pre-approve a category. It may never pre-approve final
acceptance, and it may never widen a global denial.

## Control model

**The general-purpose agent is a controller, not a supervisor.** It converts a
command into a typed action plan containing targets, messages, dependencies,
permissions, and review steps. It does not execute.

**The deterministic policy engine is the only executor.** It validates the typed
plan against global policy and framework policy, requests the required
approvals, and runs the approved pipeline. Every run is reproducible from its
plan and its pinned framework version.

**Routing is explicit when the operator is explicit.** A named agent is always
routed to that agent. When no target is named, the controller may select from
declared capabilities and must explain the choice in the approval preview. It
must never silently substitute an agent.

**Autonomy after approval.** Once approved, a run proceeds without further
prompting until completion, a material scope change, a denied or risky
permission, or review. Implementation-agent questions route first to the
framework's designated planner or reviewer; only unresolved scope decisions
interrupt the operator.

## Frameworks

A framework is a named, versioned workflow template: role stages, agent and model
selectors, prompt instructions, dependencies, executor count, concurrency,
session reuse policy, tool permissions, approval gates, review and rework
routing, timeout and retry policy, and fallbacks.

Frameworks are global with per-project overrides. Every run pins the framework
version it started with, so editing a framework creates a new version and old
runs stay reproducible. Framework permissions may narrow global policy and may
never bypass a global denial or a worktree-safety rule. A missing model or
capability stops at approval with an explicit substitution choice.

Frameworks persist in host-owned SQLite and export and import as validated JSON
carrying no credentials or vendor session tokens.

## Worktree safety

One writer lease per worktree, enforced. Parallel implementers require separate
explicit worktrees and branches.

Under this contract the product **may create** worktrees, which the previous
freeze forbade. It still **never** deletes, resets, cleans, or overwrites one,
implicitly or otherwise. Removal remains an explicit operator action taken with
Git directly.

## Credentials and data

Vendor credentials stay in vendor-owned auth stores or user-supplied API keys.
This product does not store them.

Stored locally: session identifiers, normalized events, prompts, decisions, and
final replies. Not stored by default: raw tool output and secrets. Adapter
credentials and raw transcript or tool secrets never enter the public snapshot.

## Frozen performance targets

Carried over unchanged: UI shell within two seconds; a useful workspace within
five seconds against a warm daemon at roughly twenty work units; no diff row
explosion. Added:

| Target | Definition |
| --- | --- |
| Plan preview is immediate | Rendering a typed action plan for approval performs no vendor calls and completes without a spinner. |
| A run survives restart | Every approved run is resumable and auditable after a daemon restart, with duplicate-send protection. |

## Explicit exclusions

Out of scope without a new owner decision and freeze:

- **Vendor chat UI automation.** Backends are driven only through surfaces their
  vendors ship for programmatic use. A backend without one is a manual
  participant, not a target for scripted clicking.
- **Multi-user, hosted, or remote operation.** Including LAN.
- **Implicit worktree destruction.** Creation is now allowed; removal is not.
- **Autonomous final acceptance.** No policy may pre-approve it.
- **Silent agent substitution.** A missing target stops at approval.
- **Model-authored interface.** A review surface may be *arranged* by a
  generator choosing from a bounded vocabulary of blocks, which is now
  implemented and deterministic. It may never be authored: no component emits
  markup a generator produced, and a description the renderer does not
  understand falls back to the hand-built surface rather than being rendered.
  The application shell — navigation, approval, stop — stays hand-built.
- **Storing vendor credentials.**

## Pivot completion criteria

The pivot is complete only when all hold with recorded evidence:

1. The real-use pivot test passes: at least two projects, at least three
   backends, recording incorrect routing, duplicate execution, lost resumes,
   unsafe permissions, and any disagreement with Git truth.
2. `ask Sol for status` resolves to the registered GPT-5.6 Sol entry, and
   equivalent commands naming other registered agents route to those agents with
   conversation context preserved.
3. `run Framework-1 on project X` expands a version-pinned framework, and two
   frameworks with entirely different prompter, executor, and reviewer models
   both run.
4. One approval launches and monitors multiple isolated agents without further
   prompting except at a defined escalation.
5. No two writers occupy one worktree, and no worktree is implicitly removed.
6. Every run resumes and audits correctly after a daemon restart.
7. Agent claims never advance work; only Git evidence and current checks do.
8. Performance targets above are met in daily use.

## Pivot failure criteria

The pivot fails — and autonomy is narrowed rather than broadened — if any is
recorded:

- A command routes to an agent the operator did not intend, without the
  approval preview making that visible first.
- A run executes a protected side effect without its required approval.
- A restart loses a run, or replays one, causing duplicate execution.
- Two writers occupy one worktree, or a worktree is removed, reset, or cleaned
  by the product.
- Work reaches review-ready on an agent's claim rather than Git evidence.
- A credential or raw tool secret reaches the snapshot, the UI, or an export.
- The operator returns to opening vendor chat windows directly because the
  command center is slower than the apps it replaces.
