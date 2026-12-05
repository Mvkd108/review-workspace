# Session handoff — 2026-12-02 (orchestration, board, mission control, team)

## Outcome

The owner described the goal: drive many agents from different providers with
a good orchestrator and sub-agent swarms, all sharing context about who works on
what, and be kept up to date through the review GUI — first for one developer
juggling ~15 products, then for teams. They asked for all five proposed steps.
All five are implemented and tested; schema is `0.6.0`.

## Files

- Schema: `packages/workspace-schema/src/index.ts`, `schema/workspace.schema.json`,
  `openapi.json`, `tests/schema.test.mjs`.
- Host: `src/board.ts` (projects, tasks, board, worktree per task, orchestrator
  loop, needs-you), `src/mcp.ts` (MCP tools), `src/mcp-bridge.ts` (stdio bridge),
  `src/auth.ts` (users, tokens, sessions), `src/thread-service.ts` (rewritten:
  roles, MCP tokens and run files, approvals, concurrency limit),
  `src/server.ts` (rewritten routing: /mcp, session, users, projects, tasks,
  approvals), `src/store.ts` (migration 4), `src/workspace-service.ts` (owns
  board and MCP, board events), `src/cli.ts` and `cli-options.ts` (`--lan`,
  `--worktrees-dir`, `users` command), providers (MCP and supervised flags).
- Host tests: `src/board.test.ts` (new), `test-fixtures/fake-claude.mjs` now
  drives the real bridge for MCP calls and permission prompts.
- Web: `features/mission/` (MissionControl, mission.css), `features/team/`
  (SignIn, TeamDialog), `features/threads/ThreadPanel.tsx` (approval rows,
  supervised mode, exports), `App.tsx` (Mission control / Review queue nav,
  sign-in gate, Team), `api.ts`, `harness/StubApi.ts`, `fixtures/workspaces.ts`,
  `test/mission.test.tsx` (new).
- `scripts/smoke.mjs` (no longer runs `--lan`, which now starts a server; checks
  the API 404 and the MCP 401), SECURITY.md, README, CHANGELOG, context docs.

## Checks

- `pnpm typecheck`, `pnpm test` (schema 8, web 88, host 95), `pnpm build`,
  `pnpm smoke`, `pnpm context:check:strict`: pass on Linux, Node 22.23.5.
- Live real-host screenshot of mission control with the fake agent working
  through the real MCP bridge.
- Not verified: real Claude Code with the board tools and supervised approvals
  (this environment's Claude Code loads no extra MCP servers), real Codex, and
  Windows (CI will run on push).

## Exact continuation point

NEXT.md step 1: run the host on the owner's machine, give an orchestrator a
small goal, and confirm the real agents use the board tools and that approvals
reach Needs you.
