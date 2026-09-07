# Session handoff — 2026-09-06, provider diversity + dogfood gate

## What was done

Executed a real provider-diversity and dogfood matrix with the operator's
authorization: installed Claude Code 2.1.263 and authenticated it, upgraded
opencode-ai 1.15.3 → 1.18.29 (clearing the `run` regression), and recorded
**30 real provider runs across three authenticated providers** in the
machine-derived ledger `docs/dogfood-ledger.json`. Review-host local-integration
evidence for trusted checks, stale invalidation, merge conflicts, and a real
daemon restart is also recorded (`host-001`…`host-005`, classified
`local-integration`).

## The ledger

- `scripts/dogfood-matrix.mjs` — drives real provider CLIs and appends one
  machine-derived record per run (stable id, timestamp, provider/version,
  requested/resolved model, project, worktree, scenario, real/simulated,
  bounded session identity, dispatch count, restart/cancel events, git/check
  evidence, human decision, outcome).
- `docs/dogfood-ledger.json` — the canonical machine-derived record.
- `scripts/dogfood-report.mjs` — computes every gate metric from the JSON.
- `docs/DOGFOOD_LEDGER.md` and `context/BETA_GATE.md` derive their totals from
  the JSON; no totals are hand-maintained.

## Results (computed from the ledger)

- Real runs: 30 (Codex 8 · OpenCode 12 · Claude 10); completed 19, cancelled 3,
  failed 1, blocked 3 (Codex usage limit), unavailable 2, permission-denied 1.
- Exact routing 19/19 (100%); silent substitutions 0; duplicate dispatches 0;
  writer collisions 0; implicit worktree deletions 0.
- Real cross-process continuation: `opencode-009-b` and `claude-009-b` resumed
  the same provider session; `host-005` persisted a work unit across a real
  daemon kill/restart.
- Scenario coverage: 12 of 20 required scenarios have real evidence; the
  conductor-host scenarios that require the live Codex adapter (ambiguous
  operator-decision recovery, conductor correction loop, human
  rejection/acceptance, restart-before-dispatch with a live session) were not
  re-runnable because Codex hit the ChatGPT subscription usage limit during the
  gate.

## Key findings

- OpenCode 1.18.29 emits a different event shape than the adapter's parser;
  Claude 2.1.263 requires `--verbose` and has no `--cwd`. Both adapters need an
  invocation/parser update before they can drive these CLI versions; the gate
  evidence was produced through the documented CLIs.
- The OpenCode Zen credential returns 401; Fireworks is the working credential.
- Codex usage limit is a subscription blocker that reset later in the day; the
  remaining conductor scenarios should be re-run after the window resets.

## First recommended action

Re-run the remaining conductor-host scenarios (14, 18, 20, and a live-session
restart-before-dispatch) against a non-usage-limited Codex (or a second
subscription), appending each run to `docs/dogfood-ledger.json`, then re-run
`node scripts/dogfood-report.mjs` and recompute the gate metrics.
