# Session handoff — 2026-09-06, provider neutrality + beta gate

## What was done

Added OpenCode and Claude Code adapters (contract-complete, protocol-simulated),
a twelve-point provider-contract checklist every adapter declares, real Codex
dogfood runs across two real projects, private-beta docs, and the GO/NO-GO
decision report.

## Files

- `packages/conductor-core`: `provider-contract.ts` (12-point checklist),
  `lifecycle.suite.ts` moved here (shared by all adapters) with an explicit
  `supportsQuestions` capability skip; `FakeAdapter.declaredCapabilities`.
- `packages/claude-adapter`, `packages/opencode-adapter`: contract-complete
  adapters with declared capabilities, fake-CLI protocol simulation, lifecycle
  + protocol tests (7 passed + 1 declared skip each). Absences are explicit
  capability differences (Claude: no model-list CLI; OpenCode and Claude:
  headless permission handling instead of interactive prompts).
- `packages/codex-adapter`: `CodexAdapter.declaredCapabilities`,
  `provider-contract.test.ts` (Fake+Codex checklist), `scripts/dogfood.mts`
  (real runs).
- `docs/`: SETUP, TROUBLESHOOTING, DATA_LOCALITY, PROVIDER_LIMITATIONS,
  WORKFLOWS, VERSIONING, RELEASE_NOTES, KNOWN_LIMITATIONS.
- `context/BETA_GATE.md`: the decision report (CONDITIONAL GO).
- Root build chains the two new adapters.

## Checks

- `pnpm typecheck` green (9 packages). `pnpm test` green: conductor-core 104,
  claude-adapter 7 (+1 declared skip), opencode-adapter 7 (+1 declared skip),
  codex-adapter 61, web 134, host 107, schema suites 3/6.
- `pnpm build`, `pnpm smoke` green.
- Real Codex dogfood: 7 runs across `muesli` and `review-workspace`. The
  canonical run ledger is `docs/DOGFOOD_LEDGER.md`; both this handoff and
  `context/BETA_GATE.md` derive their counts from it (5 completed, 1
  unavailable, 1 unverified). This handoff originally recorded the cancellation
  run as cancelled and BETA_GATE recorded it as complete; the ledger records it
  as unverified because no raw dogfood output was retained to decide between
  the two. OpenCode real runs blocked by the 1.15.3 `run` "Session not found"
  regression (reproduced); Claude CLI not installed.

## Findings / blockers

- Three authenticated providers required by the checkpoint are NOT all
  available: Codex real; OpenCode credentialed but `run` broken in 1.15.3;
  Claude CLI absent; Cursor SDK unverified. The twenty-run dogfood matrix is
  therefore not met and the checkpoint is reported PARTIAL, with the
  mechanism and first real adapter proven and a CONDITIONAL GO recommendation.
- The lifecycle question test is skipped for OpenCode/Claude with a visible
  capability reason, never hidden.

## First recommended action

Re-run the gate after the OpenCode regression is cleared (upgrade opencode or
work around `run`), install and authenticate Claude Code, and record ten more
real runs across the three providers. In parallel, verify `@cursor/sdk`.
