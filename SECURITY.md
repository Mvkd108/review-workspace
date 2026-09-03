# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's **Report a
vulnerability** button on the repository's Security tab, rather than opening a
public issue.

Include what you did, what happened, and what you expected. A proof of concept
helps. You will get an acknowledgement, and a fix or an explanation of why the
behaviour is intended.

This is a small project without a paid security team, so please allow reasonable
time before public disclosure.

## What this software does on your machine

This is a local daemon with two halves: a **review** half that observes Git and
agent transcripts, and a **command center** half that drives agent sessions on
your behalf. Understanding its points of contact with your system is the fastest
way to judge whether a report matters.

The two halves make different promises about your data, and the difference is
deliberate. The review half is observation-only and reads message content **only**
behind an explicit flag. The command center relays messages by construction — it
cannot do its job otherwise. Neither promise is weakened to simplify the other.

**It executes processes you approved.** Trusted gates run real commands. They
are spawned with `shell: false` and an explicit argument vector, so there is no
shell interpolation, and they run with an environment allowlist, an output cap,
and a timeout. Definitions are stored outside the observed worktree and pinned by
hash. A repository may *propose* gates via `.review-workspace-gates.json`, but a
proposal is inert until a human approves it — this is the boundary that stops a
malicious branch from running code by being cloned.

**It reads agent transcript files.** Those files can contain whatever was said to
or by an agent, including secrets a user pasted into a chat and credentials that
appeared in tool output. By default Review Workspace reads only the working
directory and turn-boundary markers, and puts neither message content, tool
output, nor the raw transcript path into its snapshots or its API. Treat any
change that widens what the agent channel reads or exposes as security-relevant.

**With `--summarize`, and only then, it reads message content.** This is the one
feature that does, and it exists to answer "what is this agent working on?".
Three properties bound it:

- It is **off by default**. Without the flag the paragraph above holds exactly.
- The model must run on **this machine**. The endpoint is required to be a
  loopback address and a remote one is refused at startup, so transcript content
  is never sent over a network. A summariser configured against a hosted API is
  a rejected configuration, not a supported one.
- Only the **derived sentence** is published. The excerpt sent to the model stays
  in memory; the API exposes a short summary string and the model that produced
  it, never the excerpt, the raw messages, or the transcript path.

The summary is advisory in the same way agent state is: it reports what an agent
said it was doing, and it never affects merge readiness. If you review other
people's transcripts, or your sessions routinely contain credentials, leave the
flag off — the rest of the workspace is unchanged without it.

**It drives agent sessions you registered, and stores what passes through.** The
command center sends prompts to agents and records the exchange, so relayed
message content is stored by design — this is the one place the product holds
conversation text as a matter of course rather than by exception. Four rules
bound it:

- **Vendor credentials are never stored here.** Authentication stays in the
  vendor's own auth store or a user-supplied API key. A credential reaching this
  product's storage, snapshot, or export is a vulnerability.
- **Raw tool output and secrets are not persisted by default.** What is kept is
  session identifiers, normalized events, prompts, decisions, and final replies.
- **Only vendor-supported programmatic surfaces are used.** No vendor chat UI is
  automated, scraped, or clicked. A backend without a supported surface is a
  manual participant.
- **Interpretation cannot execute.** A model may propose a typed action plan;
  only the deterministic policy engine acts on one, and protected side effects
  require approval. A run that performs a protected side effect without its
  approval is a vulnerability, not a bug.

**It runs Git against your repositories.** Inspection is read-only and
non-mutating, including conflict detection, which uses `merge-tree` rather than
an actual merge. The command center **may create** worktrees under the pivot
contract. It never deletes, resets, cleans, or overwrites one, and only one
writer may hold a worktree at a time.

**It serves a local HTTP API.** The server binds to `127.0.0.1` only. There is no
authentication, because the trust boundary is the loopback interface. CORS is
restricted to loopback origins. The `--lan` flag is deliberately refused: exposing
this daemon to a network needs pairing, lockout, and device revocation, and none
of that is implemented.

## Things that are in scope

- Executing a gate that was never approved, or executing a definition that
  differs from the approved one.
- Escaping the argument vector into a shell.
- Message content, tool output, or other transcript payload leaking into the
  API, the snapshot, or the UI. With `--summarize` the derived one-line summary
  is intended; the excerpt behind it and the raw messages are not.
- Transcript content reaching any address that is not loopback, by any path.
- A vendor credential, API key, or session token reaching this product's storage,
  its snapshot, its interface, or a framework export.
- A protected side effect — a write, a command, a new worktree, fan-out, elevated
  permissions, or final acceptance — executing without its required approval.
- Two writers holding one worktree, or a worktree being removed, reset, or
  cleaned by the product.
- A run replaying after a restart and executing an action twice.
- Path traversal out of the static asset root or an observed worktree.
- Any mutation of an observed repository, including a stray commit, checkout,
  reset, or worktree removal.
- Reaching the API from off-host in a default configuration.
- A merge-readiness claim that reports `ready` for a branch Git says conflicts.

## Things that are not vulnerabilities

- Anything requiring an attacker who already has your user account. A local
  daemon cannot defend against that.
- The absence of authentication on `127.0.0.1`. That is the design.
- A gate you approved doing something destructive. Approval is the control, and
  the definition is shown before you approve it.
- Reading transcripts from your own home directory. That is the feature.
- `unknown` agent state when a transcript format changes. Declining to guess is
  intended behaviour.
- The command center storing prompts, decisions, and final replies. That is its
  documented purpose; the bounds above are what make it reportable.
- An agent producing wrong or harmful code. The product's claim is that nothing
  reaches review-ready without Git evidence and current checks, not that a model
  is correct.

## Supported versions

Pre-1.0. Fixes land on the default branch; there are no maintained release
branches yet.
