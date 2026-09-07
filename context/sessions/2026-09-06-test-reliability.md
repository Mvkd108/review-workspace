# Session handoff — 2026-09-06, release-gate test reliability + dogfood ledger

## What was done

Cleared the first failed release gate: fixed the nondeterministic command-center
empty-state test, added a lifecycle regression suite that deterministically
stresses the fixed mechanism, and reconciled the conflicting dogfood records
into one canonical ledger. No acceptance criterion was changed.

## Root cause of the flake

`RunList` was defined **inside** `CommandCenter`'s render body
(`apps/web/src/features/command-center/CommandCenter.tsx`), so every
CommandCenter re-render after the conductor probe answered (run fetch,
supporting panels, live-connection flag) created a new `RunList` function
identity. React treats a changed component type as a different subtree and
remounted the whole run timeline, replacing the "No runs yet" node each time.
`findByText` could resolve with the just-rendered node and then
`.toBeInTheDocument()` observed it already detached. Reproduced empirically:
on failure the resolved element reported `isConnected: false` while the body
still contained two connected copies of the text.

## Fix

Hoisted `RunList` to module scope in `CommandCenter.tsx`, passing
`linksByRun`, `agents`, `diagnostics`, `expanded`, and the four handlers as
props. The run-timeline subtree is now stable across re-renders, so a captured
node stays connected. No timeout was inflated and no parallelism was reduced.

## Regression tests added

`apps/web/src/test/command-center-lifecycle.test.tsx` (5 tests):

1. Empty-state node stays connected across a deterministically forced
   post-loading settle (deferred `conductorRuns`). Verified to FAIL with the
   inline `RunList` reintroduced and PASS with the hoisted component.
2. Loading state renders first; the empty state appears only after the
   conductor answers (deferred probe).
3. The conductor event subscription cleanup clears its pending timer on unmount.
4. A run added to one stub never leaks into a fresh stub of the same fixture.
5. Zero runs renders the empty state deterministically with no run cards.

## Checks run

- Web suite (`apps/web`): 10/10 consecutive runs, 139 tests each, default
  worker configuration, all green.
- Root `pnpm test`: 5/5 consecutive runs, exit 0.
- `pnpm typecheck`, `pnpm build`, `pnpm smoke`, `pnpm context:check:strict`:
  all exit 0.

## Dogfood ledger

`docs/DOGFOOD_LEDGER.md` is now the canonical record of the 7 real Codex dogfood
runs: 5 completed, 1 unavailable, 1 **unverified**. The cancellation cell is
unverified because the provider-neutrality handoff recorded it as cancelled and
BETA_GATE recorded it as complete, and no raw dogfood output was retained.
`context/BETA_GATE.md` and the provider-neutrality handoff now derive their
counts from the ledger; neither promotes the disputed run to completed.

## Remaining (unchanged) blockers

The private-beta checkpoint still requires three authenticated providers and a
twenty-run real matrix; only Codex is real-verified (7 runs). OpenCode's real
run remains blocked by the 1.15.3 `run` regression and the Claude CLI is not
installed. This session only clears the test-reliability and
evidence-consistency remediation gate; it does not pass the overall checkpoint.

## First recommended action

Re-run the private-beta gate after (a) the OpenCode regression clears or is
worked around, (b) Claude Code is installed and authenticated, and (c) ten more
real runs across the three providers are recorded — appending each run to
`docs/DOGFOOD_LEDGER.md` as the canonical record.
