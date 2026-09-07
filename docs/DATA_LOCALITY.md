# What stays local, and what each provider receives

## Stored locally (host-owned SQLite and app-data)

- Work unit registrations, gate definitions, run records, normalized events,
  approvals, reviewed-file markers, and the linkage between a run and the
  work units it produced.
- Normalized events carry relayed text (agent replies) but never raw tool
  output or secrets. The review half reads only the tail of agent transcripts
  and never stores their content unless `--summarize` is enabled, which is off
  by default and loopback-only.

## Sent to each provider

- **Codex**: your prompt text, the chosen model and reasoning effort, and the
  worktree path (the agent works in it). Codex stores its own session threads
  under `~/.codex/sessions` in your session store.
- **OpenCode**: your prompt text, the model, and the working directory. OpenCode
  keeps its own session store under `~/.local/share/opencode`.
- **Claude Code**: your prompt text, the model, and the working directory. Its
  transcripts persist under `~/.claude/projects`.

## Never sent

- Host API keys and vendor credentials: they stay in vendor-owned auth stores
  or `~/.codex/auth.json` / the OpenCode auth store. The host never reads or
  forwards them.
- Raw tool output and secrets embedded in output: normalized events are
  scrubbed and bounded; `redact` strips credential-shaped text from anything
  that reaches logs or diagnostics.
