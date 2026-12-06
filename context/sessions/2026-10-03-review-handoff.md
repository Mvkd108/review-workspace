# Reviewer handoff payload bound — October 3, 2026

Successor `codex/t3-foundation` at `48e06510d`. Prior uncommitted work was kept.
The safety/pilot slice and the duplicate-objective omission are present. No
operator-attested consumption records exist.

## Selected repeat

Reviewer `sendMessage` used to concatenate each dependency identity with the
full unified diff from `inspectWorktree`/`worktreePatch` (host cap 64,000
characters) and then slice the join at 12,000 characters. That cut mid-patch
and could drop a later dependency's identity. The reviewer runs in
`project-workspace` (project root) while implementers write isolated
worktrees, so path/baseline/HEAD/hash are necessary. A truncated fragment of a
lockfile or large diff is not.

Direct still sends the approved objective once. Manual-parity still omits a
duplicate task trailer when the bounded prompt already contains it. Those were
not re-selected.

Rejected for this slice: session reuse (every plan step still uses
`sessionPolicy.mode: "fresh"`; correction still creates a new session on the
same worktree) and per-turn effort (product `sendMessage` has no effort field;
Codex `turn/start` can carry it from the stored thread selection only). OpenAI
API `configuration_update` is not a product send-path capability. Fewer
sessions would not be treated as cache proof.

## Change

`packages/product-domain/src/reviewHandoff.ts` composes the reviewer message.
Header format:

`Review handoff (dependencies: N; patch included: X chars; patch omitted: Y chars).`

Identity lines always include worktree, baseline, HEAD, SHA-256 of the full
patch, and bounded `diff --git` paths. A patch is included only when the
assembled message would still fit 12,000 characters. Otherwise:
`Patch omitted; inspect worktree <path> to finish the review.`

`ProductRunLive` reviewer dispatch uses that helper. Missing Git baseline or a
missing dependency run fails closed. If identity and the approved objective
still exceed 12,000 characters after every patch is omitted, compose throws and
dispatch fails instead of sending an over-budget prompt. Plan preview and the
Run tab state the budget, included/omitted counts, and session effort. The Run
tab finds the header in the first few lines (the approved objective comes
first) and does not dump the prompt.

## Evidence

Payload size only. Unit comparison: a 40,000+ character patch that previously
occupied the full 12,000 character slice is now omitted; identity and the
inspect instruction remain and the message stays under budget. Two dependencies
whose naive join exceeded 12,000 characters used to lose `Dependency impl-b`
after the slice; both identities are kept (632 characters in the fixture). A
small `calc.py` patch is still inlined (407 characters).

No provider token receipt was collected. Do not treat these character counts as
billed usage.

## Checks

| Check | Result |
| --- | --- |
| `packages/product-domain` `reviewHandoff.test.ts` | 5 passed |
| `ProductRun.test.ts` handoff/reviewer (`handoff\|reviewer message\|duplicate chars`) | 3 passed |
| `apps/web` `WorkspacePage.test.tsx` | 19 passed |
| `tsgo --noEmit` product-domain, product-store, web | exit 0; store has existing suggestions |
| `vp fmt` on the eight slice files | clean |
| `git diff --check` on those files | clean |
| `vp lint` on slice files | warnings only (inherited unused imports and index keys) |

A later read-only review asked for the overflow refusal and for the Run tab to
find the header after the objective. Both are present. Missing-baseline and
oversize paths remain domain-tested, not store-tested. Untracked
`reviewHandoff` files must travel with the next authorized slice commit.

No repository-wide suite, live provider, browser pass, commit, or installer.

## Files

- `packages/product-domain/src/reviewHandoff.ts` (new)
- `packages/product-domain/src/reviewHandoff.test.ts` (new)
- `packages/product-domain/src/index.ts`
- `packages/product-store/src/ProductRunLive.ts`
- `packages/product-store/src/ProductRun.test.ts`
- `apps/web/src/features/workspace/workspacePanels.tsx`
- `apps/web/src/features/workspace/WorkspacePage.test.tsx`
- `apps/web/src/features/workspace/productApi.ts`

## Next action

Run one additional-review comparison with the same task, Git start, model,
effort, and checks. Read the review-handoff header and, if present, the
provider's reported input tokens. If input tokens do not fall, leave the
omission (it still avoids a mid-sliced patch) and keep Direct/Manual-parity
measurement on the five-category pilot. Do not add session reuse or per-turn
effort from this result.
