# Session handoff — 2026-12-04 (the Lens, Replay, living map)

## Outcome

The owner gave full creative freedom over the review GUI and asked for
something generational. After a short survey (live agent dashboards are common;
no shipped tool does hunk-level provenance or baseline-anchored test-integrity
checks; codebase maps are rare; nothing predicts inter-branch conflicts), five
features were built and verified: the Lens (verdict, attention budget,
integrity flags, read-first/source/skippable), provenance per hunk, Replay
(hidden-ref checkpoints per turn, Lens over any slice), comments delivered to
agents, and the living map with a collision radar. Schema 0.7.0.

## Files

- Schema: `src/index.ts` (Lens, Provenance, Checkpoint, Timeline, map types;
  tool-call `paths`/`added`), JSON Schema defs, OpenAPI routes, tests.
- Host: `lens.ts`, `checkpoints.ts`, `map.ts` (new), `store.ts` (migration 5,
  `latestToolPaths`), `workspace-service.ts`, `server.ts`, `board.ts`
  (`repositoryRoots`), `thread-service.ts` (presence events), providers
  (edit evidence), `lens.test.ts`, `insight.test.ts`, fake agent `put` command.
- Web: `features/lens/`, `features/mission/CodeMap.tsx`, `treemap.ts`,
  `map.css`, `components/agentColor.ts`, `fixtures/insight.ts`, Detail (Lens
  default tab), StubApi, `test/lens.test.tsx`, adjusted older tests to open
  Summary explicitly.

## Checks

Typecheck; tests host 107, web 97, schema 9; build; smoke; strict context.
Live run on the built host with a scripted two-agent scenario and Playwright
screenshots (Lens, why card with inline comment, replay slice, map, zoom).

## Exact continuation point

Use the Lens on real agent work and record detector false positives in NEXT.md.
