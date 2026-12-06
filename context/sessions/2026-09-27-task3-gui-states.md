# 2026-09-27 — Task 3: the three launch-critical GUI states, browser-verified

Owner: `codex/t3-foundation` at `C:\Users\madha\projects\review-workspace-next`.
Commit `0fed9f78d`. Scope: `apps/web/src/features/adaptive-workspace-v2/**`
only. No workspace UI, server, or product file was edited; no other worker's
edits touched.

## Research note

The 223-pattern catalog is not present in either repository, so it could not be
read directly. The 16 registered adaptive blocks were used as the vocabulary, as
the brief allows ("add a block only when an existing one cannot express a
required action"). **No new block was needed** — every improvement maps onto an
existing block.

## Defects fixed (mapped to existing blocks)

1. **A silent run read like a healthy one.** `requiredNextAction` had no rule for
   `agentActivity.state === "stalled"`, so a stalled run got "Monitor the running
   step". Added an `investigate-stall` next action ("The run has gone silent —
   inspect or cancel it") before the monitor rule, a `No output — may be silent`
   status badge, a plain-language silence paragraph, and a stalled advisory in
   the **agent-activity** block. Stop stays in the fixed frame.
   *(map: next-action, agent-activity, fixed frame)*
2. **A failed run's provider error was invisible.** `facts.run.errorDetail` was
   never rendered. It now appears in the fixed status frame and the live-status
   sentence.
   *(map: fixed frame; verified on the `errored-run` fixture: "provider turn
   failed: model not supported on this account")*
3. **Completed-but-unverified work claimed a review.** A completed run with no
   evidence fell through to "Review the change". Added a `re-verify` rule
   ("Verify the completed run against Git") while acceptance stays gated on
   current evidence.
   *(map: next-action, verification-freshness)*
4. **The next-action button ignored its own in-flight guard.** It disabled on
   `isHeld("verify") || isHeld("accept")` regardless of the action kind; it now
   disables under the action key the button actually submits.
   *(map: fixed safety frame)*

Approval, stop, recovery, and acceptance remain in the fixed safety frame and
are never recipe-controlled.

## New fixtures

`silent-run` (stalled agent, `run.state` stays `running`) and `errored-run`
(terminal failure with provider detail), plus focused tests in
`surface.test.tsx` (now 25 tests).

## Real-browser walkthrough (desktop + ~900px)

A temporary Vite harness mounted `AdaptiveWorkspaceGallery` and was driven by a
real Edge (`playwright-core`). Screenshots and the raw summary are in
`context/sessions/assets/2026-09-27-task3/` (10 images: awaiting-approval,
silent-run, completed-unverified, errored-run, empty-workspace; each at 1280×900
and 900×800), plus `walkthrough-summary.json`.

- **No page errors** on any state or width.
- **Keyboard:** the focused-diff region received focus and ArrowRight moved
  "Changed file 1 of 2" → "2 of 2"; Tab reached the fixed-frame safety control
  ("Accept the reviewed change").
- **Empty:** `empty-workspace` shows "No run / Pipeline none / Start work on this
  project".
- **Unknown:** `agentActivity.state === "unknown"` renders the explicit
  "transcript could not be read; do not treat this as progress" line in
  agent-activity.
- The temporary harness and driver scripts were removed after the run and were
  not committed.

## Checks run

- adaptive-workspace-v2 suite **64 passed** (surface 25, recipeEngine 26,
  operatorControls 13).
- web typecheck exit 0; targeted lint 0 errors; fmt clean.

## Limits left open

- The walkthrough used the fixture gallery through the app's Vite server, not the
  full authenticated `/workspace` route against a live server; that integrated
  pass is the integration lane's step once the wire facts adapter is complete.
- No screenshot diffing; the evidence is human-readable images, not an automated
  visual regression gate.
