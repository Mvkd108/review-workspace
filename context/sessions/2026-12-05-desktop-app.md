# Session handoff — 2026-12-05 (desktop app)

## Outcome

The owner wanted to use the product as an app and asked for a desktop app,
taking what helps from T3 Code (open source, MIT). `apps/desktop` is an
Electron app that starts the bundled host on its built-in Node, gives it the
login shell's environment, and shows Mission control in its own window, with a
dock badge and notifications for what needs you. Installers for macOS, Windows,
and Linux come from the `Desktop app` GitHub workflow.

## Files

`apps/desktop/` (src: main, shell-env, host-process, attention, pages, tests;
scripts: stage-host, make-icon, clean; build/icon.png; electron-builder.yml),
`.github/workflows/desktop.yml`, CI install skips the Electron binary, root
`desktop` and `desktop:dist` scripts, `pnpm-workspace.yaml` allows Electron's
install script. Host: `cli.ts`, `thread-service.ts`, `providers/codex.ts`,
`providers/types.ts`; the fake Claude CLI now passes the MCP config's `env`.

## Verification

Desktop unit tests (8), host and web suites, typecheck, build, smoke, strict
context check. The dev app and the packaged Linux AppImage were launched under
xvfb with Playwright: the host started, a stand-in agent posted to the board
through the MCP bridge, the UI rendered, and quitting stopped the host.

## Not verified

macOS and Windows installers (built only by the workflow), signing, real
Claude Code and Codex CLIs.

## Merged to main; CI fixes

The owner asked to merge: PR #2 merged into `main`, and the `Desktop app`
workflow built the macOS, Windows, and Linux installers successfully (run
47494825531). The first CI run on `main` with this work then failed, exposing
older bugs that had never run in CI:

- Linux: a watcher event during shutdown scheduled a snapshot after the store
  closed. `handleWorktreeChange` and its timer now do nothing while stopping,
  and `stop()` clears the timer again before closing the store.
- Windows: two checkpoints could take the same sequence number when a turn
  ended before the previous capture finished; captures are now serialized per
  work unit.
- Windows: mutation testing planted nothing in CRLF checkouts; lines are now
  matched without their `\r`, which is kept. A unit test covers it.
- Windows: the housekeeping test timed out at 5 s; the autonomy tests now have
  60 s, like the other integration tests.

These fixes are on the working branch, not yet on `main`.
