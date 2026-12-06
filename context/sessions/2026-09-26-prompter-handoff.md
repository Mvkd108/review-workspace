# 2026-09-26 — Real prompter handoff (two-call Manual parity)

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

September 26 plan item 2. The prompter role was saved configuration; it is now a
real step whose bounded output is composed into the implementer's message.

## What changed

- **Agent profile.** `DEFAULT_AGENT_PROFILES` gains `prompt-creator`
  (`AgentProfileKind` already declared it).
- **Framework policy.** `FrameworkPolicy.promptHandoff?: "explicit" | "none"`.
  `"explicit"` is what makes the prompter a run call; absent keeps it
  configuration only, so **Direct implementation stays one dispatched call**.
- **Plan builder.** `buildFrameworkPlan` now emits a `prompt` step (roles
  `["prompt-creator"]`, the prompter model/effort, `agentProfile
  "prompt-creator"`) when the policy is `explicit` and a prompter stage is
  declared; every implementer step depends on it. `expectedFrameworkCalls`
  counts it (Direct 1, Manual parity 2, Balanced 2, Full review 3).
- **New preset.** `manualParityTwoCallPreset` (`id "manual-parity-two-call"`,
  display name **Manual parity**) — prompter + implementer, no reviewer, no
  retries, `promptHandoff: "explicit"`. Reachable through the existing preset
  endpoint; the request wire union and the Frameworks builder add the tier
  ("2 dispatched calls: prompt generation plus implementer"). Reviewer and
  second-implementer selectors show only for balanced/full-review.
- **Non-writer session path.** `WorktreePolicy` gains `"project-workspace"`;
  the prompter step uses it, so it runs in the project root and takes a **reader**
  lease instead of a throwaway writer lease/worktree. `ProductRun.resolveWorktree`
  resolves the project root (no worktree created) and `recordIntentAndLease`
  acquires a reader for that mode.
- **Execution.** `ProductRun` composes an implementer's message from its
  completed prompter dependency's last durable `assistant-message`:
  `Prompt handoff (sha256:<16 hex>, N chars; omitted beyond 12000).` then the
  bounded output, then `Task objective: <objective>`. The composed message is
  written to the run record at dispatch, so a restart resumes the exact
  delivered message and never reruns the prompter. A missing prompt output fails
  the implementer dispatch with `harness-failed` rather than silently dropping
    the handoff. `hashText` (SHA-256) added to `product-domain/fingerprint.ts`.

## Verification

- `packages/product-domain` — 102 passed (new: two-call builds a `prompt` step
  with an implementer dependency; Direct has no prompt step and one call).
- `packages/product-store` — 100 passed, including "an implementer message is
  composed from a completed prompter handoff" (fake harness: the implementer's
  `sendMessage` carries the hash header and the prompter text).
- Server `productHttp.integration.test.ts` — 2 passed, including a two-call
  preset built over HTTP whose `prompt` step carries the `project-workspace`
  worktree mode through the save path.
- Web `frameworkBuilder.test.tsx` — 1 passed. Typecheck exit 0 for
  product-domain, product-store, `t3`, web. Lint 0 errors; fmt clean.

## Limits and decisions left open

- **No live-provider or real-browser verification.** Covered by fake harness and
  jsdom only.
- **Approval semantics — disclosed.** The plan's approval pins the objective,
  framework version, roles, model, and effort. The literal implementer message is
  derived from the prompter output and content-hashed at dispatch, so it is not
  byte-identical to anything shown at approval. `PlanPreview` now states this
  when a plan carries a `prompt-creator` step
  (`WorkspacePage.test.tsx`: "pinned by content hash at dispatch").
- The prompter now uses the non-writer session path (project root, reader lease,
  no worktree). Verified by a ProductRun test.

## First recommended action next session

Show, in the approval preview, that Manual parity will dispatch a prompt step
whose output becomes the implementer's message, then browser-verify both Direct
and Manual parity end to end so displayed calls equal dispatched sessions.
