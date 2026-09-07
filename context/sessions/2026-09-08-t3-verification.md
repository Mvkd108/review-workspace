# T3 verification continuation — 2026-09-08

The successor already existed at `5ce48df20` on `codex/t3-foundation` with a
clean worktree. No recreation, migration restart, or upstream merge was needed.
Its report correctly said PARTIAL: product code had only a test caller and
the web product loop was deferred.

Implemented in the successor:

- Check results bind to the approved definition hash and diff fingerprint.
- Wrong check identities are missing; missing/changed definition identities
  are stale; a passed label with nonzero/missing exit code fails.
- A server-only Promise runner executes an approved hash-pinned command using
  shell:false, explicit cwd, an environment allowlist, and a timeout. It
  snapshots its definition and discards process output.
- The T3 engine integration scenario executes a real Git check rather than
  assigning a passing result in the test.

Three regression tests failed before the fix. Product-domain and server type checking,
focused lint, and the focused product-domain plus T3 integration suite were
run: 67 tests passed across eight files. No pre-existing test was
removed, skipped, or weakened; fixture results now carry definition identity.

Limits: this is a server-library foundation, not a running-app feature.
Hash validation does not establish user approval on its own: the future host
must load approved definitions from its own durable store. Runner timeout
kills the direct child, not a whole descendant tree; output is discarded.
Do not expose arbitrary build processes before those lifecycle limits are
handled. No real provider call or browser run occurred in this slice.

Next: durable host plan/approval/evidence integration in the T3 successor,
then connect its web UI. No changes were pushed or published.

Successor checkpoint: `7b4a3bdaf` (`fix(verify): execute checks and bind results
to approved definitions`). Origin remains the public T3 fork; differentiated
commits are local only.
