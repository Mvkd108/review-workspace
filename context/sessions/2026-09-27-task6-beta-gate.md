# 2026-09-27 — Task 6: integrated beta gate — evidence report

Owner: `codex/t3-foundation`. Status: **BLOCKED / FAIL — do not publish.**

This report records a pass/fail/blocked result for every launch-contract
criterion from the evidence available this session. It is deliberately not a
green result.

## Provider availability (the binding constraint)

| Backend | State |
| --- | --- |
| Codex | Installed `0.125.0` is **incompatible** with the vendored protocol; `0.153.4` works (proven). Account rejects `gpt-6-sol`; `gpt-5.5` works. |
| Claude | `claude` 2.1.263 installed; auth/quota **not verified** this session. |
| OpenCode | CLI installed, but the persistent `t3-oc-server` task is **not running** and port 41902 is closed. |

The contract's pivot test needs **at least three backends**; only Codex was
runnable. The two-project/three-backend integrated scenario was therefore **not
executed**.

## Launch-contract criteria

| # | Criterion | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Real-use pivot test: ≥2 projects, ≥3 backends | **Blocked** | Only Codex available; OpenCode server down, Claude unverified |
| 2 | `ask Sol for status` routes to the registered agent with context | **Untested** | No live router exercise this session |
| 3 | A version-pinned framework runs; two frameworks with different models both run | **Partial** | Framework build + plan shape proven (`frameworkPresets.test.ts`); one real Codex run per plan |
| 4 | One approval launches/monitors multiple isolated agents | **Blocked** | Dependent-second-step dispatch is unsafe (see defect) |
| 5 | No two writers per worktree; no implicit worktree removal | **Pass (scripted) / Blocked (real)** | Lease rules tested; the real parity run created two sessions for one step |
| 6 | Every run resumes/audits after restart | **Pass (scripted)** | Store/consumer restart tests; not re-run live |
| 7 | Agent claims never advance work; only Git + checks do | **Pass** | `surface.test.tsx`, acceptance gate, review payload |
| 8 | Performance targets met | **Partial** | Benchmarks committed (`bbfe184af`); not re-measured this session |
| — | **No duplicate execution** (failure criterion) | **FAIL** | Real Manual-parity implementer dispatched twice with one command id → two sessions, second refused; step `failed` (`48e06510d`) |
| — | **No completion from agent text** | **Pass** | Acceptance gated on Git evidence; verified by tests and the real Direct run |

## Product verification this session

- **Real Direct run:** completed, Git change `REAL_CODEX_PROOF.txt`, 64-char diff
  fingerprint, acceptance gate allowed, human acceptance 200 (`48e06510d`).
- **Real Manual parity:** real prompter call completed; dependent implementer
  **duplicate-dispatch defect** (see Task 5 note).
- **GUI:** real-browser walkthrough at 1280×900 and 900×800, 10 screenshots,
  keyboard diff navigation, no page errors (`0fed9f78d`).
- **Browser checks:** bounded screenshot artifact + a real Edge evidence record
  (`924f7183e`).
- **Secrets:** credential-redaction suite green; browser URL sanitizer tested.
- **License/distribution gate:** **FAIL** — `@anthropic-ai/claude-agent-sdk`
  proprietary, unresolved (Task 4 options recorded, owner decision pending).
- **Clean install / first-run / release artifact:** **Untested** this session.

## Verdict

**Not beta-ready.** Two independent blockers:

1. **Safety:** dependent-step dispatch can duplicate a provider call (two
   sessions, one command id). Fixing this is required before the "one approval →
   fan-out → reviewer" scenario is safe, and it is the top integration defect.
2. **Distribution:** the proprietary Anthropic SDK decision is unresolved.

Plus a coverage blocker: three backends were not all available, so the pivot
test could not run.

## First recommended actions

1. Fix the duplicate-dispatch defect at the store level (atomically claim the
   step's dispatch before creating a session; make the writer-lease/dispatch
   record the single gate across concurrent scheduler passes), then re-run the
   Manual-parity real test until `impl-0` completes.
2. Start the OpenCode server and verify Claude auth, then run the 2-project /
   3-backend pivot test.
3. Resolve the Anthropic SDK distribution decision and wire `licenses:check`
   into release CI only once it is meaningful.
