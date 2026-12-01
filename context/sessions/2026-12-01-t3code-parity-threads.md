# Session handoff — 2026-12-01

## Outcome

The owner asked to bring the project up to date with T3 Code
(`pingdotgg/t3code`). Asked to choose a scope, they picked **feature parity**
over toolchain alignment, review-UX borrowing, or a gap report. They also stated
that the project is built on top of T3 Code. That conflicts with the frozen
"agent control" exclusion, so `LAUNCH_CONTRACT.md` now carries a dated
2026-12-01 amendment and `DECISIONS.md` records the approach.

Slice 1 is implemented: managed threads on registered worktrees, using T3
Code's vocabulary (thread, turn, provider, adapter, runtime mode).

## Files changed

- Schema `0.5.0-beta.0` (all package versions bumped in lockstep):
  `packages/workspace-schema/src/index.ts`, `schema/workspace.schema.json`
  (`$defs.thread`, `$defs.threadEvent`), `openapi.json` (five thread routes),
  `tests/schema.test.mjs`.
- Host: `src/providers/{types,claude-code,codex,index}.ts`,
  `src/thread-service.ts`, `src/store.ts` (migration 3 + thread queries),
  `src/workspace-service.ts` (owns `threads`, merges running sessions into
  activity, stops turns on archive, unregister, and shutdown), `src/server.ts`
  (thread routes, SSE, cross-origin mutation guard, 404/409 mapping).
- Host tests: `src/providers/providers.test.ts`, `src/threads.test.ts`,
  `test-fixtures/fake-claude.mjs` (a stream-json stand-in driven by the prompt).
- Web: `src/api.ts`, `src/harness/StubApi.ts` (in-memory threads),
  `src/fixtures/workspaces.ts` (`Fixture.threads`),
  `src/features/threads/{ThreadPanel.tsx,threads.css}`,
  `src/features/review/Detail.tsx` (Thread tab), `src/test/threads.test.tsx`,
  `src/test/accessibility.test.tsx` (Thread tab axe scan).
- Docs: README, CHANGELOG, `context/{LAUNCH_CONTRACT,DECISIONS,CURRENT,NEXT}.md`.

## Checks

- `pnpm typecheck`, `pnpm test` (schema 7, web 81, host 89), `pnpm build`,
  `pnpm smoke`, `pnpm context:check`: all pass on Linux with Node 22.23.5. The
  engines field asks for Node 24; pnpm warned but everything ran.
- Live: the built host drove the real Claude Code CLI 2.1.333 through a
  plan-mode turn and a resumed follow-up. A Playwright screenshot of the Thread
  tab against the built host with the fake CLI looked correct.
- Not run: the Codex adapter against a real `codex` binary (not installable in
  this environment), and Windows CI (pushes trigger it).

## Exact continuation point

NEXT.md roadmap step 1: run Codex for real and fix any drift. Then step 2,
interactive approvals via the Claude Agent SDK and `codex app-server`.
