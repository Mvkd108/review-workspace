# Independent audit — 2026-09-12

Checkpoint 0 of the completion phase. Independent review of the claimed T3
successor implementation at `codex/t3-foundation` (starting commit `3050146ec`),
plus a full run of the existing focused tests before any extension.

## Method

- Read every applicable `AGENTS.md`, `context/README.md`, the launch contract,
  `CURRENT.md`, `DECISIONS.md`, `NEXT.md`, and the September 10/11/12 handoffs.
- Verified each audit claim by reading code and focused tests; three parallel
  review passes covered the harness/coordinator boundary, the run/dispatch/
  lease machine, and the verification/HTTP/UI surface.
- Ran the existing focused tests unmodified first: harness 4/4, harness-t3 6/6,
  product-domain 81/81, product-store 60/60, server verification + five product
  integration scenarios, web 4211/4211.

## Claims verified (all PASS after fixes)

- `product-domain` has zero T3/effect-tsgo imports; it depends only on the
  provider-neutral harness and `effect`.
- `product-store` non-test code imports the harness, product-domain, `effect`,
  and exactly one host coupling: `EnvironmentAuthenticatedAuth` in `http.ts`.
- The coordinator resolves the exact user-selected provider/model against the
  live catalogue, never substitutes, and refuses unavailable models explicitly.
- Model output is parsed deterministically into a versioned proposal; unknown
  keys, self-approval, raw commands, and injection attempts are rejected; the
  result is validated through the product-domain plan validation.
- No side effect occurs before approval: unapproved plans are refused before
  any lease, dispatch record, or harness session; the coordinator session runs
  in `approval-required` mode.
- Plan approval is fingerprint-bound (order-insensitive SHA-256), the stored
  plan transitions through the lifecycle state machine, and a stale/mismatched
  approval cannot dispatch.
- Run events advance durably from the harness event stream (idempotent event
  id primary key, lease release on every terminal path, re-subscribe on
  failure) with no browser polling.
- Restart recovery inspects the same harness session, never resends a delivered
  operation, allows exactly one send when delivery is provably absent, and
  marks `needs-recovery-decision` when delivery cannot be proven.
- Writer leases are durable, canonical-path keyed, with a unique partial index
  as the cross-process backstop.
- Verification uses real Git state (HEAD, per-file patch hashes, conflicts);
  trusted checks run only by stored definition id and are bound to their
  approved definition hash; acceptance requires current evidence, passed
  required checks, no conflicts, no blocking findings, and remains a human
  decision.
- `/workspace` calls the real authenticated `/api/product/*` endpoints with
  `credentials: include`; every endpoint is gated by `EnvironmentAuthenticatedAuth`
  and per-handler read/operate scopes.
- Scripted-provider tests and reports are explicitly labelled as protocol
  simulation and never claim to be real-provider evidence.

## Material defects found and fixed (commit `79a76df55`)

1. **Latest-evidence ordering (blocks the beta).** `loadEvidenceByRun`
   ordered by `(captured_at, evidence_id)`. Two captures with an equal
   `captured_at` (identical client `now`, e.g. a re-verify after a fix) could
   therefore select a stale capture as "latest", so the acceptance gate either
   wrongly blocked a current re-verify (reproduced by
   `apps/server/src/product/verification.test.ts` — `expected false to equal
   true` at the re-verify assertion) or could present stale evidence. Fixed to
   order by `captured_at ASC, rowid ASC` (insertion order). Regression test:
   `ProductStore.test.ts` "latest evidence is the most recent capture even
   when captured_at ties".
2. **Writer-lease acquire race.** The pre-check-then-insert acquire was not
   atomic: a concurrent second writer past the pre-check surfaced a generic
   `ProductStoreError` instead of the typed `writer-held`. `acquireWriter`/
   `acquireReader` now catch the unique-violation `SqlError` on insert and
   retry the pre-check once, so the loser returns the typed result and a
   winner that already released lets the retry succeed. Regression test:
   `ProductStore.test.ts` "two writers contending for one canonical worktree
   yield one typed writer-held" across two file-backed store instances.
3. **Approved-plan overwrite at rest.** `savePlan` was an unconditional
   upsert, so a direct save could replace an approved plan. The store-level
   `savePlan` now refuses to replace an approved plan with different content
   (idempotent re-save of the identical plan stays allowed). One pre-existing
   test ("rejected and stale plans cannot dispatch") was updated to simulate a
   stale approval through a mismatched approval fingerprint, because the
   overwrite path it used is now closed by design. Regression test:
   `ProductStore.test.ts` "an approved plan cannot be overwritten by a
   different revision".

## Not fixed now (recorded)

- The `/workspace` route has no `beforeLoad` auth redirect; its data calls are
  all rejected unauthenticated by `EnvironmentAuthenticatedAuth`. UI polish
  pass (Checkpoint 6) will add the guard.
- The run state machine has no formal transition table; terminal states are
  absorbing via code paths and all writers are server-owned. Checkpoint 2's
  scheduler will harden this with an explicit transition guard if needed.

## Codex configuration (Checkpoint 1 preliminary)

The reported problem is still present: `~/.codex/config.toml:8` has
`service_tier = "default"`, and `codex app-server` refuses it ("unknown
variant `default`, expected `fast` or `flex`"). The operator's config was NOT
modified. The T3 host supports `T3CODE_CODEX_LAUNCH_ARGS` and per-instance
codex `launchArgs` that append args after `app-server`, so the documented
`-c service_tier="fast"` override can be applied per-launch without editing
the operator's file. Claude Code 2.1.263 and opencode 1.18.29 are installed as
alternatives.

## Verification after fixes

- product-store 63/63, harness 4/4, harness-t3 6/6, product-domain 81/81.
- Server: verification.test.ts 4/4; productHttp, durableDispatch,
  harnessDispatch, coordinatorHttp, verticalSlice integrations 9/9.
- Web: 4211/4211 including WorkspacePage.
- product-store typecheck clean (one pre-existing suggestion), focused lint
  clean, `git diff --check` clean.

## Next

- Checkpoint 1: real-provider vertical slice through the product path, using
  the exact workaround or Claude/OpenCode per the live catalogue.
