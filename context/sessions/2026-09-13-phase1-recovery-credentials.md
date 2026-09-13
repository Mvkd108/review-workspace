# Phase 1 — failed-dispatch recovery and env-only credentials — 2026-09-13

Owner: continuation of `codex/t3-foundation` (implementation) and
`codex/t3-continuation-context` (context). Implementation commit `b0f071c80`.

## Outcome

The launch-blocking `dispatching`-stuck defect is removed, and the opencode
credential no longer lives on disk or in context.

## Failed-dispatch recovery

Delivery windows handled deterministically:

1. **Failure before a provider session exists** (session creation fails) →
   durable terminal `failed`, dispatch outcome marked, lease released.
2. **Failure after session creation but before message delivery** (harness
   send error) → same terminal failure; the session id stays on the record.
3. **Confirmed message rejection** (`sendMessage` returns not-accepted) → same
   terminal failure; never lingers in `dispatching`.
4. **Ambiguous delivery** (window 3, `inspectDelivery` unknown) →
   `needs-recovery-decision`, lease held, never resent.
5. **Server termination during each window** → restart reconciliation
   (`refreshRun` window 1/2 uses `deliverOrFail`; window 3 inspects the same
   session) reaches the same decision as uninterrupted execution.
6. **Provider disconnection after delivery** (session disappears) →
   `needs-recovery-decision` ("the harness session disappeared").

New surface: `POST /api/product/runs/:planId/:stepId/recovery` with
`{decision: "resume"|"fail"|"complete"|"cancel", reason}`. `resume` records
message-accepted and continues the same session (lease held); the other three
are terminal and release the lease. Each decision is persisted as a
`recovery-decision` normalized event (new kind in the harness contract) with
the reason, and is rendered in the `/workspace` run panel's recovery block.
`recovery-not-pending` is refused with a 409 conflict.

Key code: `ProductRunLive` gained `terminalizeRun`, `failRunAndRelease`,
`deliverOrFail`, and `decideRecovery`; `ProductRun` gained the
`DecideRecoveryInput` contract; `PipelineSchedulerLive.recordDispatchFailure`
no longer needs to swallow failures because `startRun`/`refreshRun` terminalize
them; `reconcile` reports the refreshed state after a failure.

## Credentials

- `resolveOpenCodeServerPassword` now prefers the `OPENCODE_SERVER_PASSWORD`
  environment variable for external servers (settings field is a legacy
  fallback); `OpenCodeSettings.serverPassword` description updated.
- Operational rotation: a new random password was written to a local secret
  file outside the repo (`...\review-workspace-slice\oc-secret.txt`); both the
  external opencode server launcher and the T3 server launcher read it into
  their process environments; `settings.json` no longer carries a password.
  Verified live: new credential accepted (200), old credential rejected, and
  `opencode status=ready` through the product providers API.
- `redactSensitiveText` (new, in `opencodeRuntime.ts`) scrubs authorization
  headers, bearer tokens (JWT/opaque), and password/token/secret/api-key values;
  `openCodeRuntimeErrorDetail` applies it to all diagnostics.

## Tests (all focused)

- `ProductRun.test.ts`: 32 tests, including new ones for pre-delivery failure
  durability + lease release, confirmed-rejection terminal, ambiguous →
  recovery + lease-held, recovery resume/fail and refused-when-not-pending,
  session-disappearance → recovery, and a fresh-store restart that resolves a
  stranded dispatch (no resend, no manual DB edit).
- `productHttp.integration.test.ts`: new recovery HTTP test (ambiguous run →
  decide fail → run failed + lease released + recovery-decision event + second
  decision 409).
- `credentialRedaction.test.ts` (new): framework export, normalized events
  (incl. recovery-decision), provider payload, redaction samples, SDK-shaped
  error redaction, env-vs-settings password resolution.
- `opencodeRuntime.environment.test.ts`: updated for env-as-credential-source.
- `WorkspacePage.test.tsx`: RunPanel recovery block rendered; `onRecover` wired.

Full focused run: product-store/product-domain/harness/harness-t3/server
product integration/credential/web workspace — 154 passed, 1 skipped. The one
unrelated `orchestrationEngine.integration.test.ts` checkpoint-revert timeout
is pre-existing (reproduces on a clean checkout).

## Next recommended action

Phase 2: integrate the original review workspace — project-first navigation and
review surfaces, backend APIs + durable migrations first, then the interface.
