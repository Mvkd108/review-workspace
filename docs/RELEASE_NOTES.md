# Release notes — 0.5.0-beta.0 (private-beta candidate, NOT published)

## What is new since 0.4.0-beta.0

- Operator cockpit: request → validated plan → approval → dispatch → monitor →
  Verify → human acceptance, with phase timelines, providers and models, and a
  900px minimum viewport.
- Controller that interprets role-structured requests into validated typed
  plans; ambiguity stops with a question, never a silent substitution.
- Drive-to-Verify linkage: every assigned worktree is registered with Verify;
  every review identifies its run, session, worktree, commit/base, and diff
  fingerprint; failed findings create explicit correction runs.
- Human acceptance is a recorded operator act (`acceptedAt`), distinct from
  technical completion; conductor schema moved to 0.2.0.
- First real adapter (Codex app-server) plus OpenCode and Claude Code adapters
  that declare a twelve-point provider contract; the same lifecycle suite runs
  against all four.
- Responsive shell with a documented minimum viewport, smaller headings, a
  hidden generator rationale, and a single activity surface.

## Not in this release

- Cursor adapter (SDK unverified). OpenCode and Claude real runs (blocked on
  this machine). Framework builder and reviewer-advice routing. Automatic
  check execution on completion. Any publication to npm.
