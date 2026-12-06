# Repeated task text in the implementer handoff — October 3, 2026

Successor `codex/t3-foundation` at `48e06510d`. The safety and consumption slice
in `2026-10-03-safety-and-pilot.md` is present in the working tree. No
operator-attested ledger rows exist, so this slice did not treat missing usage
as a pass and did not estimate savings.

## Selected repeat

Manual parity puts the approved objective in the prompter request
(`produce a concise implementation prompt for: …`). `composeHandoffMessage`
then appended `Task objective: <same text>` after the prompter output. That
second copy enters the implementer `sendMessage` body. It is unnecessary when
the bounded handoff already contains the exact objective. It is necessary when
the prompter omitted or truncated it.

Direct implementation sends the objective once. Reviewer patches, cold
sessions, and per-turn effort were not changed. Every plan step still uses a
fresh session. Effort is an option on session creation only
(`T3Harness.createSession`); `sendMessage` does not carry a new effort.
Changing effort inside a live turn is unverified and not implemented.

## Change

`packages/product-store/src/ProductRunLive.ts`. If the sent handoff contains
the exact objective, the trailer is omitted and the header records
`N duplicate chars omitted`. Otherwise the trailer remains. The approved task,
permissions, worktree, and delivery fences are unchanged.

## Evidence

Payload size only. No provider token receipt was collected. Two
`ProductRun.test.ts` handoff cases passed: a handoff that lacks the objective
still appends it; a handoff that contains it does not append a second copy.
Product-store typecheck exited 0 with existing suggestions.

## Next action

Run one Manual-parity comparison, same task, Git start, model, effort, and
checks, and read the provider's reported input tokens plus the handoff header.
A smaller character count is not by itself a token saving. If input tokens do
not fall, leave the omission (it still removes a duplicate) and look at a
larger payload, such as reviewer patches, before adding session reuse.
