# Session handoff — 2026-09-01

## Outcome

Froze the pivot from an observation-only review workspace to a **multi-agent
command center**. Documentation only: the contract, product thesis, conductor
design, security policy, decision log, current state, and next steps were
rewritten together. **No conductor code was written.**

## Why the contract was replaced rather than extended

The 2026-08-22 freeze listed agent control — launching, steering, approving,
cancelling — under explicit exclusions. The command center does exactly that, so
the exclusion is not a boundary the product can respect any more.

Phase 0b was once started early against a frozen contract, with the override
recorded after the fact. This time the contract moved first. The new freeze keeps
verbatim what the old one got right (Git as the only completion authority,
host-owned checks, worktree preservation, no numeric risk score, no vendor UI
automation) and lifts only the agent-control exclusion, on the record.

## Checkpoint

Tag `pre-pivot-checkpoint` at `29ca8d1` holds the three pre-pivot commits:
project-first navigation, local-model summaries, and a decision-log date fix. The
observation-only product remains independently buildable from it. Conductor work
starts after this tag and must not be mixed into those commits.

## What each document now says

- `LAUNCH_CONTRACT.md` — pivot freeze. Personal and local-first, project-first,
  managed and unmanaged sessions, explicit plan and review gates, Git and trusted
  checks as the only completion authority. Adds a Run vocabulary and an Approval
  vocabulary. Allows worktree **creation**, still forbids removal. Completion and
  failure criteria now cover routing, duplicate execution, lost resumes, and
  unsafe permissions.
- `PRODUCT.md` — thesis rewritten around two halves, drive and verify, with the
  principle that neither is useful alone.
- `CONDUCTOR.md` — controlled orchestrator, not a free-running supervisor. The
  general-purpose agent never reaches an adapter; it emits a typed action plan
  and stops. Packages, session and routing model, frameworks, adapter order,
  delivery stages.
- `SECURITY.md` — two halves with two different data promises, deliberately not
  collapsed. The `--summarize` local-only guarantee is untouched; the command
  center's storage of relayed content is described separately with its four
  bounds. In-scope list gains credential leakage, unapproved side effects,
  writer-lease violations, and restart replay.
- `DECISIONS.md` — four entries: the pivot, controlled-not-free-running, the kill
  test closure, and independent contract versioning.
- `kill-test/README.md` — closed as **superseded**, neither passed nor failed,
  with what day 1 did and did not establish preserved.
- `CURRENT.md` — states plainly that everything documented is the review half and
  still works, and that the control half is designed but unimplemented.
- `NEXT.md` — the six delivery stages, plus review-half debts carried forward.

## Corrections made to earlier claims

Two claims from earlier in this session were wrong and are corrected in the
design rather than left standing:

- **"Cursor cannot be driven."** That came from running `cursor --help`, which is
  the editor launcher. `@cursor/sdk` would never have appeared in that test. The
  claim was overstated; the SDK path is unverified in both directions and must be
  checked before stage 2 builds against it.
- **`codex mcp-server` as the adapter backbone.** The owner specified
  `codex app-server` instead, with mcp-server deprecated for this purpose. The
  design follows app-server, which also offers `generate-ts` to emit protocol
  bindings rather than hand-writing them.

## Verified on this machine, 2026-09-01

`codex app-server` (with `generate-ts` and `generate-json-schema`), `codex exec`,
`codex resume`, `codex fork`. `opencode serve`, `opencode acp`, `opencode run`,
`opencode session`. `copilot -p`, `copilot --acp`, `--name`, `--continue`,
`--connect`. Claude Code CLI is **not** on PATH here — only the desktop app — so
the `claude -p` adapter needs the CLI installed first. `@cursor/sdk` unverified;
the network was down for the whole session, so nothing could be checked against a
registry or vendor documentation.

Two backends already speak ACP natively. That resolves the "AHP reducer spike"
which the previous contract gated Phase 0b behind and which had no definition
anywhere in the repository.

## Exact continuation point

Stage 1: `packages/conductor-schema` and `packages/conductor-core`, proven
against a fake adapter. Framework versioning and compilation, plan approval,
routing, worktree leases, restart recovery, cancellation, and the question
policy, all with deterministic tests, before any vendor call.

Do not start stage 2 adapters before stage 1's mechanism is proven. The reason is
in `CONDUCTOR.md`: a real vendor call makes a mechanism failure expensive and
non-deterministic to reproduce.
