# License and source provenance — 2026-09-25

Owner: `codex/t3-foundation` (implementation,
`C:\Users\madha\projects\review-workspace-next`) and this repository (context).

This is **slice 1** of `docs/oss-reuse-launch-pack.md` ("License and source
provenance"), the first prompt in that pack's execution order. It is a
documentation/provenance slice; no new project was imported and no agent-harness
behavior changed. The work is **uncommitted** in `review-workspace-next`.

## What was established

The fork baseline is upstream commit
`8b2838e0e8a73d3fa6476940445c372e47b99db4`. The exact delta to `HEAD` is **138
files, 21 modified, 0 deleted**. Every added path is fork-original:

- new packages `packages/product-domain`, `packages/product-store`,
  `packages/harness`, `packages/harness-t3`;
- `apps/server/src/product/` and the product integration tests;
- `apps/web/src/features/workspace/`,
  `apps/web/src/features/adaptive-workspace-v2/`, `apps/web/src/routes/workspace.tsx`;
- docs and the notice files.

The original Review Workspace project (`review-workspace`) declares
`license: Apache-2.0`, Copyright 2026 Madhav. The successor root `LICENSE` is
the verbatim T3 Code MIT license (Copyright (c) 2026 T3 Tools Inc.). The fork
therefore has mixed licensing and the root file must not be read as covering
everything.

Third-party components that require notices were identified and pinned:
ACP schema `v0.11.3` (Apache-2.0) generated into `packages/effect-acp`;
Codex app-server protocol `678157acaa819d5510adfe359abb5d0392cfe461`
(Apache-2.0) generated into `packages/effect-codex-app-server`; `playwright-core`
1.60.0 (Apache-2.0 **with an upstream NOTICE**); vendored `native/libghostty-vt`
(MIT, `9f62873b…`); `native/resource-monitor` Rust crates; and bundled font and
asset packages.

## Files changed (all in `review-workspace-next`)

- `LICENSE-APACHE` (new) — Apache-2.0 text for the fork-original additions.
- `NOTICE` (new) — short attribution pointing at both licenses.
- `THIRD_PARTY_NOTICES.md` (rewritten) — licensing model, fork provenance,
  per-component notices, and the review/unresolved dependency inventory.
- `licensing/dependency-license-overrides.json` (new) — machine-readable
  allowlist, review obligations, and per-package dispositions.
- `scripts/check-licenses.mjs` (new) — the release gate.
- `docs/internals/licensing.md` (new) — maintainer procedure and open decisions.
- `package.json` — added `"licenses:check": "node scripts/check-licenses.mjs"`.
- `packages/{product-domain,product-store,harness,harness-t3}/package.json` —
  added `"license": "Apache-2.0"`.

## Evidence

- Delta reproduced with `git diff --name-status <baseline> HEAD` (138 files).
- `node scripts/check-licenses.mjs` enumerates **1272** production
  dependencies: **1263 allowed, 8 reviewed with obligations, 1 unresolved**.
- The 8 reviewed obligations are LGPL-3.0(-or-later) on `@img/sharp-libvips-*`,
  `@img/sharp-win32-x64`, and `heic-to`, plus MPL-2.0 on `lightningcss*`; their
  relink/source/notice obligations are recorded in `THIRD_PARTY_NOTICES.md`.
- The gate **fails by design** on the unresolved item:
  `@anthropic-ai/claude-agent-sdk@0.3.260` ships under proprietary terms
  ("Anthropic PBC. All rights reserved."), a production dependency of
  `apps/server`.
- The notice/provenance assertions (T3 MIT text, Apache text, `NOTICE`, ACP and
  Codex generated headers, Ghostty `LICENSE`, Playwright `NOTICE`, fork-package
  license fields) all pass: 0 notice problems.
- `vp fmt --check` passes on the changed files after formatting.

## Owner-level decision that remains

`@anthropic-ai/claude-agent-sdk` is inherited from upstream T3 and is
proprietary. The gate stays red until the owner either (a) confirms it is an
external, non-bundled dependency whose terms are acceptable to rely on at
install time, or (b) removes/replaces it. The 8 LGPL/MPL obligations also need
an owner sign-off on the distribution model (bundled native binaries versus
external dependencies).

## First recommended action next session

Decide the `@anthropic-ai/claude-agent-sdk` disposition. Then wire
`pnpm licenses:check` into the release path (`release.yml` `quality` job, and
optionally `ci.yml` `release_smoke`) once the gate is green, per
`docs/internals/licensing.md`.

## Notes for the next agent

- Do not stamp the whole fork Apache-2.0 or remove the T3 MIT `LICENSE`.
- The check script intentionally does not pass on unknown licenses; use
  `--allow-unresolved` only for local iteration.
- `docs/oss-reuse-launch-pack.md` is untracked and is reference material, not a
  committed artifact.
