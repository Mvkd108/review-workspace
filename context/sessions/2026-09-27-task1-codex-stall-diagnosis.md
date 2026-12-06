# 2026-09-27 — Task 1: Codex `message-accepted` → silence, root cause confirmed

Owner: `codex/t3-foundation`, implemented at
`C:\Users\madha\projects\review-workspace-next`. This session was **read-only**
against the committed HEAD `49385c2e7` (Task 0 had just made the tree clean), so
no separate worktree was needed and no other worker's edits were at risk. No
code was changed for this task yet.

## What was reproduced

Live Codex provider, `codex-cli 0.125.0`, app-server path, ChatGPT-account
auth. The operator's `~/.codex/config.toml:8` still has the known
`service_tier = "default"`; the `T3CODE_CODEX_LAUNCH_ARGS` override clears that
one error (confirmed: with `--config service_tier=fast` Codex stops rejecting
the config and proceeds to the model request).

The next and real blocker is **model entitlement for this account**:

| Model | Result |
| --- | --- |
| `gpt-6-sol` (the operator's configured model; product's registered GPT-5.6 Sol) | 400 `The 'gpt-6-sol' model is not supported when using Codex with a ChatGPT account.` |
| `gpt-5.4` | 400, same message |
| `gpt-5.3-codex` | 400, same message |
| `gpt-5.5` | **works** — `codex exec --config service_tier=fast --config model=gpt-5.5 … "Reply with exactly: PONG"` exited 0 and returned `PONG` |

So the account is Codex-entitled, but only for a subset of models, and the
product's registered agent targets one this account rejects.

## First missing provider event (confirmed)

A Codex turn that fails at the `turn/start` JSON-RPC — exactly what the
entitlement 400 produces — is returned as a JSON-RPC **error response**, not a
server notification. The chain:

- `packages/effect-codex-app-server/src/protocol.ts:278-296` — `handleResponse`
  fails the pending request's `Deferred` on a JSON-RPC error and **enqueues no
  incoming notification and emits no provider event**. This is the swallow point.
- `apps/server/src/provider/Layers/CodexAdapter.ts:2476-2491` — `sendTurn`
  rejects with a mapped error; **no `runtimeEventQueue` offer**.
- `apps/server/src/orchestration/Layers/ProviderCommandReactor.ts:1439-1445`,
  `1223-1236`, `422-448` — the failure is recorded as orchestration state only:
  `thread.session.status = "error"`, `lastError = detail`, and a
  `provider.turn.start.failed` activity.
- `ProjectionPipeline.ts:80-96` / `projector.ts:78-94` then settle the still-
  running turn to `latestTurn.state = "error"` — again with **no
  `ProviderRuntimeEvent`**.

The product's only provider-event subscriber is
`providerService.streamEvents` → `t3Runtime.ts:73` →
`T3Harness.streamEvents` (`packages/harness-t3/src/T3Harness.ts:236-246`) →
`translate.ts` (`runtime.error`→`failed` at `494-502`;
`turn.completed{failed}`→`failed` at `350-380`). Because neither event is ever
emitted, `RunEventConsumer` never learns the turn failed: after
`message-accepted` the run stays `running` and goes silent. This is the exact
reported symptom.

The two branches that *would* produce a `failed` event (a Codex `error`
notification → `CodexAdapter.ts:2111`; or `turn/completed{status:"failed"}` →
`CodexAdapter.ts:1590-1606`) are not taken by the RPC-error path.

## Fix landed — commit `359678c57`

The confirmed cause is fixed at the seam the product owns, without touching the
T3 adapter or replacing the harness:

- `packages/harness-t3/src/backend.ts` — the seam gains
  `streamTurnStartFailures` (thread, detail, at, eventId).
- `apps/server/src/product/t3Runtime.ts` — maps orchestration
  `thread.activity-appended` events whose activity kind is
  `provider.turn.start.failed` into that stream (detail from the activity
  payload, falling back to the summary).
- `packages/harness-t3/src/T3Harness.ts` — `streamEvents` merges the provider
  event stream with the turn-start failures, emitting a normalized `failed`
  event for the failed session.
- The existing `RunEventConsumer` already terminalizes a `failed` event and
  releases the writer lease, so the run no longer stays silent and nothing is
  resent.

Tests: `packages/harness-t3/src/streamEvents.test.ts` (2) — the failure becomes
a normalized `failed` event for its session, and failures for other sessions are
filtered out. harness-t3 10 passed; productHttp + harnessDispatch integration 4
passed; server and harness-t3 typecheck exit 0; lint 0 errors; fmt clean.

## Capstone — a real approved run reached Git verify and human acceptance

Commits `50241e1da` and `27ae8e1b0`; gated on `T3_REAL_CODEX=1`.

Two more environment truths came out of the live attempt, and both are the real
reason a dispatched run went silent:

1. **The installed `codex-cli 0.125.0` is too old for the vendored protocol.**
   `codex app-server` answers `thread/start`, but the vendored client (upstream
   ref `678157ac`) requires `thread.sessionId` while 0.125.0 returns only
   `thread.id`, so the client fails `decode-payload` and the turn never starts.
   Installing **`codex-cli 0.153.4`** fixes it. This is the environment blocker,
   separate from the model entitlement.
2. A successful real turn is not picked up by polling the run alone: the product
   advances runs through its **reconcile** path (or the background
   `RunEventConsumer` daemon, not composed in the test layer). Once reconcile
   ran, the real permission request surfaced and the run advanced.

Evidence recorded this session (codex 0.153.4, `service_tier=fast`):

- `packages/harness-t3` real turn — `REAL_CODEX_SUCCESS
  {"model":"gpt-5.5","sessionStatus":"ready","turnState":"completed",...}`.
- Unentitled model — `REAL_CODEX_REJECTED {"model":"gpt-6-sol",
  "sessionStatus":"error","lastError":"…The 'gpt-6-sol' model is not supported
  when using Codex with a ChatGPT account."}` — the provider error is recorded
  and, through the bridge, surfaced as a normalized `failed` event.
- **Full product run** — `REAL_CODEX_PRODUCT {"model":"gpt-5.5","state":
  "completed","answeredPermission":true,"changedFiles":[…,"REAL_CODEX_PROOF.txt"],
  "diffFingerprint":"44d4232b…","gateAllowed":true,"acceptStatus":200}`. One real
  approved run through a real code change, Git verification, and human
  acceptance.

Still open: restart, cancellation, and silent-provider recovery in a **single
real** session (the equivalents are covered by the scripted store/consumer
tests); and the provider currently needs `T3CODE_CODEX_LAUNCH_ARGS` plus an
up-to-date codex-cli on the host. `gpt-6-sol` (the registered model) is rejected
by this ChatGPT account; `gpt-5.5` works. The engine fix is independent of both.

## Fix direction (original analysis)

Focused and within Task 1 ownership; do **not** replace the T3 harness:

- Preferred: in `apps/server/src/product/t3Runtime.ts` (or the adapter) bridge a
  turn-start failure into a normalized `failed` `ProviderRuntimeEvent` so
  `streamProviderRuntimeEvents` carries it — mirroring what the notification
  path already does.
- Alternative: have `ProductRun`/`RunEventConsumer` consult the existing
  `harness.inspectTerminalOutcome`/`inspectSession` on a dispatched-but-silent
  run and treat `failed`/`cancelled` as terminal. This also directly covers the
  "silent-provider recovery" requirement without trusting agent text.
- Add a focused test that a rejected `turn/start` yields one normalized `failed`
  event and a terminal run, with no duplicate send and no second writer.

## Remaining / blockers

- The real end-to-end run (change → Git verify → human acceptance), restart,
  cancellation, and silent-provider recovery are **not done**. Completing them
  needs the fix above plus an account-supported model.
- **Account/environment blocker:** the product's registered Codex model
  (`gpt-6-sol`) is rejected by this ChatGPT account. Workaround proven this
  session: launch Codex with `--config model=gpt-5.5` (and
  `--config service_tier=fast`). The product should surface model entitlement in
  provider diagnostics rather than letting the run go silent.
