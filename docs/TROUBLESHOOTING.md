# Troubleshooting

## The cockpit says "The conductor is not enabled"

Start the host with `--conductor`. Without it the product is observation-only
by design and can cause no side effect.

## No provider is drivable

Open the **Providers and models** panel in the cockpit. Each provider shows
healthy/degraded, its auth, its models, and which agents lack an adapter. A
registered agent with no adapter is listed as "no adapter" and a run targeting
it is refused at approval — never silently rerouted.

## A model is unavailable

The controller verifies every named model against discovery before a plan is
proposed. An unavailable model produces a rejection with the catalogue in the
reply ("Model gpt-6-nonexistent is not in the provider's model list").

## Codex fails to load configuration

`~/.codex/config.toml` is read by `codex app-server`. Pass an override, e.g.
`--codex-config service_tier="fast"`. The adapter reports config failures as a
`configuration` diagnostic and never edits the file.

## A run is stuck after restart

Runs found with a dispatched step and no recorded outcome are surfaced in the
recovery callout. They are never resent automatically; the operator decides.
A blocked run (its question is on record) resumes by answering the question.

## Permission requests

Codex approval requests surface as `permission-request` events. The operator's
answer becomes the vendor decision in the same session. OpenCode and Claude
headless surfaces apply configured permission rules instead; their absence of
interactive prompts is a declared capability difference, shown in the
providers panel and their declared-capabilities checklist.

## Windows file locks

Test cleanup on Windows can hit transient `EBUSY` on SQLite files. Suites
retry; if a manual run reports a locked database, close other review-workspace
processes first.
