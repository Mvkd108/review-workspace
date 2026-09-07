# Sample workflows

## One-agent change

1. In the **Cockpit**, request: `Use Astra to plan, Terra to implement, and
   Opus to review: add retry handling to the API client`.
2. Review the plan preview (steps, models, worktrees, permissions). Grant the
   outstanding approvals and **Approve and dispatch**.
3. Watch the phase timeline. When the run is **Complete**, open the work unit
   in Verify (the RunLinkage panel names the run, session, worktree, commit,
   and diff fingerprint).
4. Run a trusted check, review the diff, and **Accept the result** when done.

## Two parallel implementers

Request: `Use Astra to plan, two Terra workers to implement separate parts, and
Opus to review: split the exporter into two modules`. The controller assigns
two isolated worktrees and the policy requires `fan-out` approval. Each writer
gets its own worktree; Verify registers both.

## Ambiguous model choice

Request: `Use Astra to plan, Terra to implement, and Opus or Fable to review:
…`. The controller stops with a question offering both reviewers; pick one and
re-plan. It never chooses silently.

## Correction after a failed finding

A failed trusted check or a review finding in Verify → **Request correction**.
The host creates a correction run on the same worktree linked by `parentRunId`;
re-run the check after it completes.

## Restart recovery

Stop the host and start it again. The startup banner reports resumable runs
and runs needing a decision. Ambiguous dispatched steps are surfaced and are
never resent; the operator decides.
