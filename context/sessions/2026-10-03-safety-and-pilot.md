# Safety, consumption prefill, and the five-task pilot — October 3, 2026

Successor checkout `C:\Users\madha\projects\review-workspace-next`, branch
`codex/t3-foundation`, committed HEAD `48e06510d`. Prior uncommitted work was
kept. Nothing was committed, pushed, or published.

## What changed

- Interrupt requests with a turn id call `interruptTurn` only with the adapter's
  active turn id, and only when a second read still shows that id. Detail when
  refused: `No provider interruption was sent because the provider-native active turn is not the requested turn.`
  A failed targeted interrupt stays on the activity log and does not call
  `stopSession`. An interrupt with no turn id still uses the existing session stop.
- Codex `turn/interrupt` receives that id even if its in-memory active turn
  changes afterward. Claude, Cursor, Antigravity, and OpenCode refuse a different
  id, re-check, then use a session-scoped stop. That stop can still hit a turn
  the provider starts inside the call. Grok already refuses a different active
  turn before cancel.
- `RunEventConsumer` ends its own fiber when the stored run is terminal or gone.
  The daemon scan interrupts a fiber whose run is no longer in flight, including
  a silent stream. Other runs stay subscribed. Scope close still interrupts
  active fibers.
- `GET /api/product/affordability/plans` and
  `GET /api/product/affordability/conditions?planId=` copy task hash, Git
  baseline, check hash, workflow, related plan ids, and provider identity.
  They do not copy tokens, cost, quota, or acceptance. The Consumption tab
  selects a recorded run and leaves manual measurements blank.
- Coordinator message text and `hasSubagents` are not usage receipts. Capture
  still marks that coverage partial, so the comparison stays inconclusive.

## Checks

Not added to the earlier 189-test receipt.

| Check | Result |
| --- | --- |
| `RunEventConsumer.test.ts` | 14 passed |
| `ProviderCommandReactor.test.ts` | 66 passed; an earlier `interrupt` filter is included here, not added |
| `affordabilityConditions.test.ts` and `affordabilityPanel.test.ts` | 17 passed |
| HTTP integration `durable plan/approval/dispatch` | 1 passed; browser-check case not run |
| Server, web, and product-store `tsgo --noEmit` | exit 0, existing suggestions |
| `vp lint` on `ProviderCommandReactor.test.ts` | warnings for unused `_` parameters only |

The stale user-input callback test was moved onto `it.effect`, which removed its
two manual-runtime calls. `vp lint` on that file still reports unused `_`
parameter warnings. Lifecycle tests subscribe per session; they do not observe
one shared upstream provider stream. Isolation is from interrupting only that
run's fiber. `git diff --check` was clean on the slice files.

No browser, live Codex/Claude/OpenCode call, or installer run. PATH resolves
`codex` to the npm shim; it was not used. `T3CODE_CLAUDE_SDK_PATH` is unset.
OpenCode's npm shim is present; its historical endpoint was not probed.

## Five-category pilot

Use an isolated copy of one repository at one recorded commit. Do not use the
dirty successor checkout or `~/.t3/userdata`. Direct is compared with manual
Direct. Manual parity is compared with the operator's real prompt-generation
plus implementation workflow. Additional review is a separate workflow and is
not part of a parity claim.

Comparison id: `pilot/<category>/<workflow>/<start-commit-12>/<attempt>`.
Example: `pilot/small-fix/direct/48e06510d43e/1`. A repeat gets a new attempt
number. One manual attestation and one app capture share an id.

Record, for every attempt: accepted quality, regressions, input/output/reasoning
and cached tokens, quota unit and delta when the provider shows them, elapsed
time, and operator minutes. Include planning, failed turns, retries, and
corrections. Leave unknown fields blank. Enter zero only when it was observed.
Do not estimate subscription dollars. A token pass does not prove quota parity.

| Category | Task | Start | App workflow | Completion check | Notes |
| --- | --- | --- | --- | --- | --- |
| small-fix | Change one incorrect string or comment in one file | clean commit | Direct, one implementer | one existing project check, or `git diff` shows only that file | same model, effort, and provider version as the manual attempt |
| bounded-feature | Add one function and one test in one module | same clean commit family, new id | Direct | the new test plus the module's existing check | no reviewer step |
| multi-file | Change a shared helper and its two call sites | new id, same commit | Direct | checks that cover the helper and both call sites | include any failed turn |
| ui-change | Change one visible label and its test or accessible name | new id | Direct | the component test; browser evidence stays advisory | do not treat a screenshot as acceptance |
| correction | Repeat a small task, then one linked correction after a deliberate failing check | new id | Direct, then the product correction plan | the check fails once, then passes on the correction; both spends are in the capture | select the correction run so related plan ids are included |

Manual side: the operator does the same task outside the app, in the same
provider, model, effort, and starting commit, and types the measured counts
into Consumption. App side: approve the plan, let it finish, verify, accept
only against current Git and trusted checks, then Capture app evidence.
Payment mode is chosen explicitly as subscription or API. If effort, provider
version, or the Git baseline is blank, the result stays inconclusive.

## What the operator must supply

Real manual counts, quota if the provider displays it, elapsed time, operator
minutes, and whether the result was accepted. The server cannot invent these.
Until they exist, the pilot is inconclusive.

## Checkpoint proposal

Do not use the October 3 allowlists; they predate this slice. Do not stage the
mixed backlog, `.t3-review-*` pointer files, or context from the original
repository in the same commit as product code. A later authorized checkpoint
should be regrouped from `git status` at that time. Suggested first product
commit, only after authorization, covers the safety and consumption files
touched here plus the still-uncommitted October 3 product files they depend on.
Distribution and Claude SDK files stay a separate commit. No push or PR is
authorized.

## Next action

Run category 1 in an isolated copy when the operator can attest the manual
side. Use the private Codex that matches the vendored protocol, not the npm
shim, and only under an explicit live-test cap. Integrated browser validation
is still a separate permission.
