# 2026-09-27 — Task 4: the Anthropic SDK distribution decision (options with evidence)

Owner: `codex/t3-foundation` at `C:\Users\madha\projects\review-workspace-next`.
Read-only investigation; no code or gate changed.

## Evidence

- `pnpm licenses:check` (via `scripts/check-licenses.mjs`) reports **1272
  production dependencies: 1263 allowed, 8 reviewed (LGPL/MPL obligations), 1
  unresolved**. The single unresolved item is
  `@anthropic-ai/claude-agent-sdk@0.3.260`
  (`SEE LICENSE IN node_modules/…/LICENSE.md`), whose text is "Anthropic PBC.
  All rights reserved." — proprietary, **not** an open-source license.
- It is a **hard production dependency**, not optional/peer:
  `apps/server/package.json:25` declares
  `"@anthropic-ai/claude-agent-sdk": "^0.3.260"` under `dependencies`, and it is
  imported at runtime by `apps/server/src/provider/Layers/ClaudeAdapter.ts:22`,
  `ClaudeProvider.ts:23`, and `claudeUsageLimits.ts:13`. It is therefore present
  in any bundle that includes the Claude provider.
- Everything else in the production graph is permissive or a reviewed
  LGPL/MPL obligation already documented in `THIRD_PARTY_NOTICES.md`.

## Distribution options (owner decision required)

1. **Bundle as-is and ship.** Simplest, but redistributes a proprietary SDK
   without demonstrated permission. **Not acceptable for an open-source
   release** without Anthropic's written permission; the gate stays red.
2. **Make the Claude provider an optional, user-supplied dependency
   (recommended).** Move `@anthropic-ai/claude-agent-sdk` out of the bundled
   production graph (dynamic `import()` behind an availability check) and let a
   user who wants the Claude provider install it, exactly as they supply their
   own vendor credentials. The open-source artifact then carries no proprietary
   code; the Claude provider reports "not installed" diagnostics when absent.
   Requires a focused change to the adapter/provider wiring plus a test that the
   product starts and lists providers without the SDK present.
3. **Drop the Claude provider for beta.** Safe and small, but removes a provider
   the contract names; revisit after beta.
4. **Seek written permission from Anthropic.** External and slow; can unblock
   option 1 but should not gate the beta.

Recommendation: option 2. Until it lands, the gate remains **red** and the check
is correctly **not** wired into release CI (a red check that is not yet
meaningful would either block every run or be ignored). Once option 2 or 3 is
implemented, add `pnpm licenses:check` to the release workflow's `quality` job.

## Release criteria status

| Criterion | Status |
| --- | --- |
| Source/dependency inventory | **Pass** — `scripts/check-licenses.mjs` enumerates 1272 prod deps |
| Proprietary dependency resolved | **Fail** — `@anthropic-ai/claude-agent-sdk` unresolved by design |
| Notice / attribution files present | **Pass** — `LICENSE`, `LICENSE-APACHE`, `NOTICE`, `THIRD_PARTY_NOTICES.md` checked by the gate |
| Clean install + first-run setup | **Untested** this session |
| Secret handling / redaction | **Untested** this session (prior slices assert redaction) |
| Release artifact | **Untested** this session |
| License check in release CI | **Not added** — correct, because the check's result is not yet meaningful |
