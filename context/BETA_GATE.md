# Beta gate — decision report

Date: 2026-09-06 · Prepared for the private-beta decision · Not published.

## Real runs by provider and model

All totals in this report are **derived** from the machine-derived ledger
`docs/dogfood-ledger.json` (written by `scripts/dogfood-matrix.mjs`); run
`node scripts/dogfood-report.mjs` to recompute them. The earlier 7-run Codex
record (one disputed cancellation cell) is superseded by the JSON ledger.

| Provider | Discovered model IDs used | Real runs | Outcomes |
| --- | --- | --- | --- |
| Codex (0.125.0) | gpt-5.4-mini, gpt-5.5 | 8 | 3 completed, 1 cancelled, 1 unavailable (gpt-6-nonexistent refused), 3 blocked (subscription usage limit) |
| OpenCode (1.18.29) | fireworks-ai/…/deepseek-v4-flash-0731, glm-5p3-flash, kimi-k2p7-code, deepseek-v4-pro-0813 | 12 | 10 completed (incl. 2 parallel worktree runs), 1 cancelled, 1 provider-failure (invalid OpenCode Zen key, 401) |
| Claude Code (2.1.263) | claude-sonnet-5, claude-haiku-4-5 | 10 | 7 completed, 1 cancelled, 1 unavailable (nonexistent model, 404), 1 permission-denied |
| **Total** | — | **30** | 19 completed · 3 cancelled · 1 failed · 3 blocked · 2 unavailable · 1 permission-denied |

Two authorized projects were used (`muesli`, `review-workspace`); disposable
fixture repos were used only for the parallel-worktree and review-host
scenarios. Protocol simulations are excluded from these counts; the review-host
records (`host-001`…`host-005`) are classified `local-integration` and are not
counted as provider runs.

## Safety results (computed from the ledger)

- Routing accuracy: 100% exact named-model routing (19/19 routed completed runs;
  requested model = resolved model). Source: `docs/dogfood-ledger.json`.
- Silent substitutions: 0 (no fallback ever used; every run pinned its model).
- Duplicate prompt dispatches: 0 (every run recorded dispatchCount 1; the
  resume pairs sent a NEW follow-up message into the same session, never a
  re-send of the original prompt).
- Concurrent writer collisions: 0 (parallel-worktree runs each wrote their own
  worktree: `parallel-wt-a`/`parallel-wt-b`).
- Implicit worktree deletion: 0 (no worktree was removed; the disposable fixture
  worktrees created for the parallel scenario still exist).
- False merge-ready claims: 0 (the host reported `blocked`/`stale`/`failed`
  accurately on real git and check evidence).
- Restart reconciliation outcomes: `opencode-009-b` and `claude-009-b` resumed
  the same provider session after a separate-process boundary; `host-005`
  persisted a registered work unit across a real daemon kill/restart.
- Operator-decision recoveries: 2 (claude-009-b answered the agent's question in
  the same session; opencode-009-b continued after restart).
- Failed/blocked/cancelled/completed counts: failed 1 · blocked 3 · cancelled 3 ·
  completed 19.
- Runs with complete Git/check evidence: implementation runs recorded the
  created file; review-host records carry check results and change hashes.

## Median time requiring operator attention

Not measured on real multi-provider use through the conductor. The cockpit's
next-action-per-card surface is the intended mechanism; the metric is pending a
live conductor run.

## Major usability failures

- OpenCode 1.15.3 `run` was broken ("Session not found"); the operator-authorized
  upgrade to 1.18.29 cleared it. The OpenCode Zen credential returns 401, so real
  runs used the Fireworks credential.
- Codex hit the ChatGPT subscription usage limit mid-gate ("try again at 4:52 AM"),
  which blocked the remaining Codex cells (recorded `blocked`).
- `~/.codex/config.toml` is invalid and requires a `--codex-config` override —
  an operator-environment issue surfaced honestly.

## Adapter limitations

- OpenCode and Claude headless surfaces do not support interactive operator
  questions: Claude surfaced a real permission request that was auto-denied in
  `-p` mode (`claude-008`), and a question was asked and answered across two
  resumed turns (`claude-009`). A plan step that requires `operatorQuestions` is
  structurally rejected.
- OpenCode 1.18.29 emits a different event shape than the adapter's 1.15.3
  parser (step_start/text/step_finish instead of session.created/message.part.updated/done),
  and Claude 2.1.263 needs `--verbose` and does not accept `--cwd` — the adapters
  therefore need an invocation/parser update before they can drive these CLI
  versions; the gate evidence here was produced through the documented CLIs.
- Claude has no dynamic model discovery via its CLI (declared).
- Multi-question `requestUserInput` answers only the first question.
- Cursor is not used (`@cursor/sdk` unverified).

## Unresolved privacy/security risks

- Relay: normalized events carry agent replies by design; secrets embedded in
  output are scrubbed and bounded, but an operator-provided secret in a prompt
  is relayed to the provider (inherent to the product).
- A broken operator config or a provider-side log can expose data outside the
  product's control (not a product boundary).
- No multi-user, hosted, or LAN surface exists (contract constraint).

## Recommendation

**CONDITIONAL GO for a three-provider private beta, with one hard blocker
recorded.** This gate produced 30 real provider runs across three authenticated
providers (Codex, OpenCode, Claude) in two real projects, with 100% exact
routing, zero silent substitutions, zero duplicate dispatches, zero writer
collisions, and zero implicit worktree deletions. Scenario coverage is strong
for provider behaviour (12 of the required scenarios have real evidence) but
**not complete**: the conductor-host scenarios that require the live Codex
adapter (host-restart-before-dispatch with a real session, ambiguous
operator-decision recovery, the conductor correction loop, and human
rejection/acceptance through the live conductor) could not be re-run because the
Codex subscription hit a usage limit during this gate. Re-run the remaining
conductor scenarios after the Codex usage window resets (or with a second
subscription), then the gate can pass. Until then, do not claim the full
20-scenario matrix.
