# Known limitations (private-beta gate)

1. **Only Codex is real-verified.** OpenCode has authenticated credentials but
   its headless `run` fails with "Session not found" in opencode 1.15.3
   (reproduced; documented in PROVIDER_LIMITATIONS.md). Claude Code's CLI is
   not installed, so its adapter is contract-tested by protocol simulation
   only. Cursor is not used because `@cursor/sdk` is unverified.
2. **The dogfood matrix is therefore incomplete.** Real runs cover two real
   projects and Codex only; the required "three authenticated providers" and
   the twenty-run matrix are not met.
3. **The controller is a deterministic structured interpreter**, not a model.
   A model-based controller must produce the same typed plan and is validated
   identically by the policy engine.
4. **OpenCode and Claude headless surfaces never emit operator questions.**
   Their permission handling applies configured rules; declared, not hidden.
5. **Automatic check execution on run completion is not wired.** Checks run
   when the operator presses Run.
6. **Multi-question `requestUserInput`** is answered for the first question
   only (adapter-level).
7. **The operator's `~/.codex/config.toml` is invalid** (`service_tier =
   "default"`); the host works around it with `--codex-config`, and the
   provider rejects the `flex` tier on this account.
8. **The npm scope is unreserved and nothing is published.** The README's
   `npx` line does not resolve.
9. **The full-suite host tests occasionally flake under maximal parallel load**
   on Windows (watcher timing, transient SQLite `EBUSY`); every suite passes
   standalone.
10. **No screenshot regression pipeline exists**; viewport coverage is
    structural.
