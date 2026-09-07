# Setup

Private beta prerequisites:

- Node.js >= 24 (type-stripping is used by adapter test harnesses).
- pnpm >= 11.
- Git for the review half.

## One provider is required, three are supported

| Backend | Status | How to enable |
| --- | --- | --- |
| Codex | Real, verified | `codex login` (or `~/.codex/auth.json`), then `--conductor --codex` |
| OpenCode | Real credentials on this machine; headless `run` blocked by an opencode 1.15.3 regression | `opencode providers` auth, then a future `--opencode` flag |
| Claude Code | Adapter contract-complete; CLI not installed here | Install the `claude` CLI, then `--claude` |
| Cursor | Not used: `@cursor/sdk` is unverified and the editor launcher is not a programmatic surface | None |

## Install and start

```powershell
cd <repo>
pnpm install --frozen-lockfile
pnpm build
pnpm start -- --data-dir .review-workspace --conductor --codex
```

Open `http://127.0.0.1:4317`. The **Cockpit** toggle is the drive surface; the
review rail is the Verify surface.

## Codex-specific

The operator's `~/.codex/config.toml` must load. On this machine it contains an
invalid `service_tier = "default"`; the host works around it with
`--codex-config 'service_tier="fast"'` (the provider rejects `flex` on this
account). Nothing edits the config file.
