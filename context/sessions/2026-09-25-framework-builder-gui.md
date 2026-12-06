# Framework builder GUI and expected-call preview — 2026-09-25

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

Follow-on GUI slice for `docs/oss-reuse-launch-pack.md` item 3/4. It makes the
affordable presets reachable in `/workspace` and shows the expected number of
agent steps before approval.

## What changed

- **Server preset instantiation.** `POST /api/product/frameworks/presets`
  (`instantiateFrameworkPreset`) takes a preset tier, framework id/version, and
  the operator's exact role selectors; returns
  `{ presetId, name, description, expectedModelCalls, definition }`. Preset
  policy lives only in `product-domain` — the browser never reimplements it. A
  balanced/full-review request without a reviewer selector is refused (400):
  a preset may never invent a model. Auth via `EnvironmentAuthenticatedAuth`.
- **Framework builder panel** (`apps/web/src/features/workspace/frameworkBuilder.tsx`),
  mounted as a new `/workspace` **Frameworks** tab:
  - lists existing versioned frameworks;
  - preset tier radio (manual parity / budget balanced / full review) with the
    call budget stated: “2 calls, no reviewer, no retries”, “3 calls, one
    reviewer”, “4 calls, two writers plus reviewer”;
  - per-role provider/model selects for prompter, implementer, reviewer, and a
    second implementer where the tier needs one;
  - **Preview preset** shows `expectedModelCalls`, the resolved per-role models,
    and an explicit “No reviewer — this tier adds no reviewer call.” line;
  - **Save framework** versions the definition; **Build plan for approval**
    saves if needed and produces the approval-gated draft plan, then switches to
    the Plan tab.
- **Approval preview** (`PlanPreview`) now states “N agent step(s) will run
  after approval” alongside the pinned models.
- `productApi`: `saveFramework`, `instantiateFrameworkPreset`, and the
  `FrameworkPresetWire`/`FrameworkSelectorWire` types.
- **Provider diagnostics** (`ProvidersPanel`, rendered above the builder on the
  Frameworks tab): each provider shows its live status, available model count,
  disabled state, and the host's actionable `detail` (for example the exact
  Codex config line) instead of an opaque failure. The product wire already
  carried `detail`; the web type and UI now surface it. Tested in
  `WorkspacePage.test.tsx`.

## Verification

- `vp test run` in `packages/product-domain` — 92 passed.
- `vp test run integration/productHttp.integration.test.ts` (server) — 2 passed,
  including the manual-parity preset (`expectedModelCalls === 2`, no reviewer
  stage) and the balanced-without-reviewer 400.
- `vp test run` for `frameworkBuilder.test.tsx`, `productApi.test.ts`,
  `WorkspacePage.test.tsx` (web) — 22 passed (adds provider diagnostics).
- Typecheck exit 0 for product-store, `t3`, and `@t3tools/web`.
- `vp lint` on the new source — 0 errors; `vp fmt --check` clean.

## Not yet done

- **No real-browser verification yet.** The launch pack wants the GUI checked at
  desktop and ~900px with keyboard and accessibility, plus screenshots. That
  remains the next verification step; the panel is covered by jsdom tests only.
- Per-role **reasoning effort**, session-reuse, and max-turn policy are still not
  fields on `FrameworkDefinition`; the approval preview shows the call count and
  the exact model but not an effort level.
- Provider/model settings beyond this builder (default role preferences,
  aliases) are not yet surfaced.

## First recommended action next session

Run the server in an isolated `--home-dir`, pair a browser, and verify the
Frameworks tab at desktop and 900px: choose manual parity, preview (2 calls, no
reviewer), build the plan, approve, and confirm the Run/Verify surfaces. Then add
per-role reasoning effort to `FrameworkDefinition` with a per-provider cache
measurement before promising any cost change.
