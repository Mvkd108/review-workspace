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
