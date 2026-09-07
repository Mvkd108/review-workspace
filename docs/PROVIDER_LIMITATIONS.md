# Provider limitations

The twelve-point provider contract (see `packages/conductor-core/src/provider-contract.ts`)
is declared by every adapter; a "no" is a capability difference surfaced before
approval, never a hidden success.

| Point | Codex | OpenCode | Claude Code | Fake |
| --- | --- | --- | --- | --- |
| Dynamic model discovery | yes (`model/list`) | yes (`opencode models`) | **no** — the CLI has no model-list command | no (dev tool) |
| Exact model selection | yes | yes (`--model provider/model`) | yes (`--model`) | yes |
| Session start | yes | yes | yes (handle resolved on first send) | yes |
| Session resume/inspection | yes | **no** — the installed opencode 1.15.3 `run --session` fails with "Session not found" (reproduced); the durable identity + `--session` path is implemented and protocol-simulated only | **no** — the CLI is not installed, so `--resume` has no proven executable path; simulated only | yes (in-process only) |
| Prompt dispatch | yes | yes | yes (`claude -p`) | yes |
| Streaming events | yes | yes | yes (stream-json) | yes |
| Permission/input requests | yes | **no** — run mode applies configured rules | **no** — `--permission-mode` applies configured rules | yes |
| Cancellation | yes | yes (kill) | yes (kill) | yes |
| Health diagnostics | yes | yes | `claude --version` presence | no (dev tool) |
| Restart reconciliation | yes | **no** — it depends on session resume, which 1.15.3 breaks; no real restart has been verified, so it is never advertised as supported | **no** — the CLI is absent and no real restart has been verified; simulated only | no (dev tool) |
| Stable error mapping | yes | yes | yes | yes |
| Capability reporting | yes | yes | yes | yes |

Every adapter carries `restartSafe` and `operatorQuestions` capability flags that
the policy engine reads: a plan step that requires restart-safe execution or
operator-question continuation is rejected before dispatch when the target agent
cannot prove it. Codex is the only real-verified restart-safe adapter.

Known provider-specific behaviours:

- **Codex**: this account's model list does not include `gpt-5.6-sol`; the
  provider's models endpoint also returns a reasoning level the installed
  client cannot parse (`unknown variant 'max'`, logged as stderr noise), and
  the provider rejects the `flex` service tier on this account. Restart-safe
  execution is real-verified for Codex.
- **OpenCode**: version 1.15.3 on this machine failed `run` with "Session not
  found" (reproduced); the operator-authorized upgrade to 1.18.29 cleared it,
  and 30 real runs across Codex/OpenCode/Claude were recorded in
  `docs/dogfood-ledger.json`. The OpenCode Zen credential returns 401, so real
  runs use the Fireworks credential. Note: 1.18.29 emits a different event
  shape (step_start/text/step_finish) than the adapter's parser expects
  (session.created/message.part.updated/done), so the adapter needs an update
  before it can drive 1.18.29 directly.
- **Claude Code**: 2.1.263 is now installed and authenticated (claude.ai). Real
  headless runs need `--verbose` with `--print`/stream-json, and the CLI has no
  `--cwd` flag (it runs in the current directory), so the adapter's invocation
  needs an update before it can drive this version directly. Headless `-p`
  mode surfaces permission requests as `permission_denied` events and can ask a
  question and be resumed in the same session.
- **Cursor**: not used. `@cursor/sdk` is unverified in both directions, and the
  editor launcher is not a programmatic surface, so it cannot replace Claude
  without a further SDK spike.

Session identity is durable for all adapters: a versioned `SessionIdentity`
(provider, local operation id, vendor session id, exact worktree, exact model,
configuration, timestamps, dispatch state, capability version) is persisted to a
`SessionStore` keyed by the operation id, and the conductor run store keeps the
serialized identity as the step's `sessionId`. A fresh adapter instance — or a
genuinely separate process — reloads the identity and resumes the same provider
session. Missing or unknown identities fail safely and never start a new
session or fall back to `process.cwd()`. Protocol simulation is not
real-provider proof and is labelled as such everywhere.
