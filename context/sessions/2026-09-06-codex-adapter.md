# Session handoff — 2026-09-06, Codex vertical slice

## What was done

The first real vendor adapter: `@review-workspace/codex-adapter` drives the
official `codex app-server --listen stdio://` surface over newline-delimited
JSON-RPC, with generated protocol bindings, model discovery, exact model and
reasoning selection, streaming, permission and user-input requests, cancellation,
and restart-safe execution.

## Files

- `packages/codex-adapter/` — new package. `src/protocol` (517 generated
  bindings from `codex app-server generate-ts --experimental`, codex 0.125.0,
  relative imports normalized to `.js`); `app-server-client.ts` (stdio JSON-RPC
  framing, request/notification/server-request dispatch, timeouts, disconnect,
  malformed-line tolerance); `adapter.ts` (the `AgentAdapter`: discovery,
  exact thread start, streaming with blocked-answer continuation, permissions,
  cancel); `events.ts` (protocol → `NormalizedEvent` mapping, answer→decision
  mapping); `diagnostics.ts` (classify disconnected/unauthenticated/
  unsupported-model/timeout/malformed-event/configuration, redaction);
  `restart-safety.ts` (`inspectSession`/`hasDelivered`/`decideRestart`);
  `test-support/protocol-server.ts` + `launcher.ts` (in-process scripted
  app-server with a durable state file); `scripts/live-check.mts` (real
  provider run); 5 test files (57 tests).
- `packages/conductor-core/src/executor.ts` + test — `permission-request`
  events route through the question policy exactly like `question` events.
- Root `package.json` build chain includes the adapter.

## Checks run

- `pnpm typecheck` green (7 packages).
- `pnpm test` green: conductor-schema 3, workspace-schema 6, conductor-core 89,
  codex-adapter 57, host 100, web 124.
- `pnpm build`, `pnpm smoke`, `pnpm context:check:strict` green.
- Live provider run (layer C): discovery listed `gpt-5.5, gpt-5.4,
  gpt-5.4-mini, gpt-5.3-codex, gpt-5.2` (+ hidden `codex-auto-review`);
  requested `gpt-5.4-mini` resolved exactly after dispatch; a harmless
  read-only prompt completed (`ok`); a simulated host restart resumed the same
  thread, `hasDelivered` true, turn status completed; a follow-up session
  completed. Thread left in the operator's session store.

## Operator-environment findings (not product defects)

- `~/.codex/config.toml` line 8: `service_tier = "default"` is invalid
  (expected `fast`/`flex`); config load fails, so thread operations error
  unless overridden. The adapter passes `-c` overrides; the live check uses
  `service_tier="fast"` because the provider rejects `flex` on this account.
- The models endpoint returns a reasoning level the client cannot parse
  (`unknown variant 'max'`), logged as ERROR noise on stderr; the app-server
  falls back to a cached list and discovery still works. Harmless but noisy.
- `gpt-5.6-sol` (the model in the operator's config) is NOT in the discovered
  model list; the plan should target a discovered model.

## Verification gap to watch

`pnpm test` under full parallel load occasionally flakes one host timing test
(`workspace-incremental.test.ts` watcher window) or hits a Windows SQLite
EBUSY on cleanup; both pass standalone and the host suite passes 100/100 in
isolation. Pre-existing, not from this slice.

## First recommended action for the next session

Wire the Codex adapter into the host's `--conductor` composition: register
agents from discovery (upsertAgent per discovered model), register a
`CodexAdapter` per codex agent, and surface adapter diagnostics in the
command-center diagnostics strip so a real agent becomes drivable end to end.
Then verify `@cursor/sdk` for the Cursor slice.
