# 2026-09-27 — Task 5: budget on the command path, and Direct vs Manual parity

Owner: `codex/t3-foundation`. Commits `d79b8f993`, `8f574a1f4`, `48e06510d`.

## 1. The execution budget now reaches command/coordinator plans (`d79b8f993`)

The framework build path already accepted a budget; the command/coordinator path
did not. Now:

- `StartConversationInput` / `SendMessageInput` gain an optional `ExecutionBudget`.
- `proposalToStructuredPlan` attaches it to the draft plan (so it is inside the
  plan fingerprint), and `CoordinatorLive` threads the turn's budget through.
- The conversation HTTP wires and server handlers pass it through, mirroring the
  framework build path.

Tests: domain conversion carries the budget and changes the fingerprint; the
store's coordinator turn persists it on the draft plan; the HTTP start carries
it over the wire. product-domain 15, product-store 18, coordinator/product HTTP
integration 4 — all pass. No UI change was needed; a coordinator composer can
pass `budget` by API.

## 2. Call counts (deterministic)

`frameworkPresets.test.ts` is strengthened to pin the exact shape:

- **Direct implementation** (`manual-parity`): one implementer step, no prompt
  step, no reviewer, `retryLimit 0` → **1 dispatched call**.
- **Manual parity** (`manual-parity-two-call`): a `prompt` (prompt-creator) step
  plus a dependent `impl-0`, **no reviewer stage**, `retryLimit 0` → **2
  dispatched calls**.
- balanced 2 (impl + reviewer), full-review 3.

## 3. Real-provider runs (`48e06510d`, gated on `T3_REAL_CODEX=1`)

Real `codex app-server` 0.153.4, `gpt-5.5`, `--config service_tier=fast`. The
test composes the scheduler and run-event-consumer daemons (as `server.ts`
does) so dependent steps dispatch.

- **Direct:** `impl-0` completed, one write permission answered, changed files
  include `REAL_CODEX_PROOF.txt`, 64-char diff fingerprint, acceptance gate
  allowed, human acceptance 200. **1 real call.**
- **Manual parity:** the `prompt` step completed (one real prompter call). The
  dependent `impl-0` was **dispatched twice with the same command id**
  (`plan-real-parity::impl-0`) onto two provider sessions; the second
  `thread.turn.start` was refused and the step ended `failed`:

  ```
  pre-delivery failure: message-not-accepted:
  dispatch:thread.turn.start: Command id 'plan-real-parity::impl-0' already used
  for thread 'product-79d1ed…'; refusing to replay its receipt for thread
  'product-6d9929…'.
  ```

  That is a **confirmed concurrency defect** in dependent-step dispatch: the
  approve-time pipeline start and the scheduler daemon both pass the
  "no dispatch record" check and acquire a lease, creating two sessions. It
  directly violates the launch contract's "no duplicate execution" criterion.
  The deterministic plan is still exactly two calls with no reviewer/retry; the
  real dependent implementer call is not yet safe.

## 4. Five manual tasks vs equivalent app runs — recorded `unknown`

No manual-run records were captured, and the real runs above record only
whole-turn terminal state, not per-turn provider usage. Nothing was invented:

| Dimension | Direct (real) | Manual parity (real) | Manual tasks |
| --- | --- | --- | --- |
| Outcome | completed → accepted | prompter completed; implementer **failed** (duplicate dispatch) | **unknown** (no records) |
| Calls | 1 (deterministic + real) | 2 (deterministic); real implementer did not complete | **unknown** |
| Latency | not measured per turn | not measured | **unknown** |
| Reported tokens | **unknown** — no per-turn usage captured in this test | **unknown** | **unknown** |
| Subscription impact | **unknown** — not measured | **unknown** | **unknown** |
| Cache behaviour | **unknown** — not measured | **unknown** | **unknown** |

Missing inputs to make this real: per-turn provider usage capture from the real
adapter, wall-clock timing around each dispatch, and a manual-run log to
compare against. The app already captures tokens when the provider reports them
(Task from 2026-09-27), but the gated test does not surface them yet.

## 5. Effort reaches the provider; its caching effect is not measured

`packages/harness-t3/src/createSession.test.ts` proves the plan's pinned
`reasoningEffort` reaches `thread.create` as a `reasoningEffort` model option
(and is omitted when unset). The **effect on prompt caching is not measured** —
no cache-hit tokens were compared across effort levels — so no savings are
claimed. That remains `unknown` pending a measurement.
