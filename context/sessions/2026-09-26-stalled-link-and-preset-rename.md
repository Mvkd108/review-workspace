# 2026-09-26 — Stalled-run deep link and preset rename

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Small slice from the September 26 plan item 1 (the stalled attention link) and
item 2's naming decision. It builds on the writer-safety quarantine work
recorded in `2026-09-26-writer-safety-and-call-counts.md`.

## Changed

- **Stalled attention deep link.** `ProjectsPanel` now labels a `stalled`
  attention item ("Run has gone silent") — it previously rendered the raw kind —
  and, for any attention item with a step, offers an **Open run** button.
  `WorkspacePage.openRun` loads the exact run and switches to the Run tab, where
  the quarantine/force-terminate controls live. `ProjectsPanelProps.onOpenRun`
  is optional so existing callers are unaffected.
- **Preset rename (naming only).** The one-call preset's display name is now
  **Direct implementation** (id `manual-parity` unchanged, so routing and stored
  versions are untouched). Its description states plainly that it is the default
  budget path and that the prompter role is saved configuration, not a run call.
  **Manual parity** is reserved for the future two-call
  prompter-plus-implementer workflow. The Frameworks builder label matches.

## Verification

- `packages/product-domain` `vp test run` — 101 passed; typecheck exit 0.
- `apps/web` `frameworkBuilder.test.tsx` — 1 passed (asserts the new label).
- `WorkspacePage.test.tsx` — 16 passed, including a new case asserting the
  "Run has gone silent" label, the detail text, and the Open run button.
- `vp lint` 0 errors; `vp fmt --check` clean.

## Limits

- The **real prompt-handoff execution is not implemented**. A `prompt` step
  whose output feeds the implementer's message, with pinned model/effort/
  framework version/output hash and restart idempotency, remains the next large
  slice. Until then the prompter role is configuration only and neither preset
  is a true parity workflow.
- The stalled deep link is covered by a server-rendered test only; no real
  browser pass yet.

## First recommended action next session

Implement the real prompter handoff (September 26 plan item 2): a `prompt` step
that runs before the implementer, a bounded durable output hash stored on the
run, the implementer message composed from it, and restart that never reruns a
delivered prompter turn. Then browser-verify both modes end to end.
