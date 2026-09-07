# Session handoff — 2026-09-06, durable session identity + truthful capabilities

## What was done

Closed the provider-contract and restart-recovery defects for the OpenCode and
Claude adapters. No adapter can silently start a new provider session in
`process.cwd()` after a restart, no unknown handle is treated as a resumable
vendor id, ambiguous dispatches are never resent, and declared capabilities
now match what an executable path actually proves. This remediation does not
pass the private-beta gate.

## Session identity design

`conductor-core` now ships the durable model (`session-identity.ts`,
`session-store.ts`):

- `SessionIdentity` (versioned JSON): `kind` (opencode/claude), `opId` (the
  durable local handle the run store persists), `provider`, `model`, `cwd`
  (exact assigned worktree, never derived from `process.cwd()`),
  `vendorSessionId` (null until the first provider event), `config`,
  `createdAt`, `lastObservedAt`, `dispatchState`
  (`pending`/`sent`/`delivered`/`finished`/`failed`), `capabilityVersion`.
- `SessionStore` with `FileSessionStore` (one JSON file per op id, the durable
  boundary) and `InMemorySessionStore` (simulation only).
- `decideRestartFromIdentity`: pending → resend (safe first dispatch); sent →
  ask-operator; delivered → ask-operator (never resend); finished/failed →
  record the proven outcome without dispatch.

`createSession` returns `serializeSessionIdentity(identity)`; the adapter
rehydrates from its store by `opId` on `send`/`resumeSession`/`cancel`, so the
vendor session id resolved by process 1 survives into process 2. The dead
`ClaudeAdapter.sendToVendor` was removed; the contract `send` is the only
vendor path.

## Before → after recovery flow

- **Before (OpenCode/Claude):** `createSession` returned a random local handle;
  after a restart the in-memory map was empty, `send` treated the handle as a
  new session, used `process.cwd()`, and sent a fresh prompt with a wrong
  session identity — duplicate or misdirected work.
- **After:** `send` resolves the durable identity (by `opId` from the
  `SessionStore`), uses the exact persisted `cwd`/`model`, resumes with
  `--session`/`--resume <vendorSessionId>` when one exists, and fails safely on
  unknown/malformed/missing/foreign identities. A missing worktree is a
  diagnostic failure, never `process.cwd()`.

## Capability declarations (truthful)

| Point | Codex | OpenCode | Claude |
| --- | --- | --- | --- |
| Session resume/inspection | supported (thread/resume, real) | **unsupported** — 1.15.3 `run --session` regression; simulated only | **unsupported** — CLI absent; simulated only |
| Restart reconciliation | supported (inspectSession/hasDelivered/decideRestart, real) | **unsupported** — depends on broken resume; simulated only | **unsupported** — CLI absent; simulated only |
| Permission/input requests | supported | unsupported (headless rules) | unsupported (headless rules) |
| `restartSafe` | true | false | false |
| `operatorQuestions` | true | false | false |

The policy engine (`evaluatePlan`) now rejects a plan step with
`requiresRestartSafe` or `requiresOperatorQuestions` against an agent that
cannot prove the capability (`unsupported-capability` rejection, before
dispatch). conductor-schema moved to 0.3.0 for the new optional fields.

## Tests added

- `packages/opencode-adapter/src/restart.test.ts` (12) and
  `packages/claude-adapter/src/restart.test.ts` (13): durable identity fields,
  fresh-instance resume, **a real subprocess boundary test** (a separate Node
  process resumes the same provider session over the on-disk store), unknown
  handle fails without a new session, missing worktree fails without
  `process.cwd()`, ambiguous restart never resends, pre-dispatch restart
  dispatches once, completed session reconciles without dispatch, cancellation
  targets the original session, provider/session mismatch rejected, dead
  `sendToVendor` removed, and truthful capability declarations.
- `packages/conductor-core/src/session-identity.test.ts` (8),
  `session-store.test.ts` (3), and policy capability-requirement tests (5,
  incl. executor refusal).

## Checks run

- Adapter suites: opencode 19 (+1 declared skip), claude 20 (+1 declared
  skip), codex 61. conductor-core 119. All green.
- `pnpm typecheck` green for the touched packages. Full verification and the
  3× root `pnpm test` repeat run are recorded in the final report.

## Remaining limitations

- OpenCode and Claude session resume and restart reconciliation are
  protocol-simulated only; real-provider proof is still blocked by the 1.15.3
  regression (OpenCode) and the absent CLI (Claude). The private-beta gate's
  three-provider / twenty-run requirement is unchanged and unmet.
- The OpenCode/Claude question-to-answer continuation lifecycle test remains a
  declared skip (their headless surfaces apply configured permission rules);
  a plan step requiring `operatorQuestions` is now structurally rejected.
