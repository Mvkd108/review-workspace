# Dogfood run ledger (canonical)

The canonical real-run record is the **machine-derived** JSON ledger
`docs/dogfood-ledger.json`, written automatically by
`scripts/dogfood-matrix.mjs` (real provider runs) and `scripts/dogfood-report.mjs`
(derived metrics). No totals in this file or in `context/BETA_GATE.md` are
hand-maintained; every number below is computed from the JSON by
`node scripts/dogfood-report.mjs`.

## Current totals (computed, not hand-edited)

`node scripts/dogfood-report.mjs`

- Total records: 35 (30 real provider runs + 5 review-host local-integration runs)
- Real runs by provider: Codex 8 · OpenCode 12 · Claude 10
- Completed: 19 · Cancelled: 3 · Failed: 1 · Blocked: 3 · Unavailable: 2 ·
  Permission-denied: 1 · Timeout: 0
- Exact named-model routing: 19/19 (100%)
- Silent substitutions: 0 · Duplicate dispatches: 0 · Concurrent writer
  collisions: 0 · Implicit worktree deletions: 0
- Projects: `muesli`, `review-workspace` (authorized), plus disposable fixture
  repos for the parallel-worktree and host-check scenarios.

## History

### 2026-09-06 — provider diversity matrix (30 real runs, 3 providers)

OpenCode was upgraded 1.15.3 → 1.18.29 (operator-authorized), which cleared the
`run` "Session not found" regression; real runs use the Fireworks credential
(the OpenCode Zen key returns 401). Claude Code 2.1.263 was installed and
authenticated via the operator's claude.ai account. Codex 0.125.0 used the
documented `-c service_tier="fast"` override. The full per-run record — stable
run id, timestamp, provider and version, requested/resolved model, project,
worktree, scenario, real/simulated classification, bounded session identity,
dispatch count, restart/cancel events, git/check evidence, human decision, and
final outcome — is in `docs/dogfood-ledger.json`.

### 2026-09-06 — earlier record (7 real Codex runs)

The pre-upgrade Codex-only matrix (5 completed, 1 unavailable, 1 unverified) is
superseded by the JSON ledger above. It remains only as history; totals must be
computed from `docs/dogfood-ledger.json`.

## What this ledger does not claim

- The private-beta gate's required **three-provider / twenty-run matrix is now
  met at the provider-run level (30 real runs, 3 providers)**, but the full
  20-scenario matrix is not complete: see `context/BETA_GATE.md` for the exact
  scenario coverage. Scenario 14 (ambiguous recovery requiring an operator
  decision) and scenarios 18 and 20 (conductor correction loop and human
  rejection/acceptance through the live conductor) lack real evidence because
  the live conductor run requires the Codex adapter, whose subscription hit a
  usage limit during this gate.
- Protocol simulations are excluded from the real-run counts above.
