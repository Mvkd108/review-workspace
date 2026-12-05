# Session handoff — 2026-12-04 (governing intent, 0.8.0)

## Outcome

Asked for the most innovative way to make the product 100x better, the answer
was: stop reviewing code, govern intent. The owner said build them all. Built:
contracts (agent-proposed, person-approved, hash-pinned, judged per clause),
cross-provider adversaries, mutation testing, behaviour probes, reversibility
with undo plans, learned house rules and suppressions, per-provider track
records with `auto` routing, an attention queue with seeded audit sampling and
a 95% bound, the Brief as mission control's front page, `plan_order`, and
predicted collisions.

## Files

Host: `contracts.ts`, `verification.ts`, `reversibility.ts`, `policy.ts`,
`trust.ts`, `proof-service.ts` (new); `store.ts` (migration 6), `mcp.ts`,
`server.ts`, `board.ts`, `map.ts`, `workspace-service.ts`; tests
`governance.test.ts`, `governance.integration.test.ts`; fixture
`test-fixtures/fake-codex.mjs`. Web: `features/proof/`, `BriefView.tsx`,
`brief.css`, Lens and mission changes, stub and fixtures, `test/proof.test.tsx`.
Schema 0.8.0 with JSON Schema defs and OpenAPI routes.

## Checks

Typecheck; tests host 121, web 105, schema 10; build; smoke; strict context.
Live demo on the built host with stand-in agents (screenshots reviewed).
The worker process restarted mid-session; work was recovered from disk and
committed in two commits plus this one.

## Exact continuation point

NEXT.md "Governing intent follow-ups": run the loop with the real CLIs.
