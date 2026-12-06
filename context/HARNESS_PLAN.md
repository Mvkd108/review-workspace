# Harness work plan — October 3, 2026

The user first requested planning, then explicitly authorized implementation
with multiple agents on October 3. Implementation uses the existing bounded
execution flows and starts with operation-safe recovery and the H2 consumption
ledger/UI. This does not authorize browser operation, prerequisite installation,
commits, or release. Existing approvals and the acceptance queue in NEXT.md still
apply. The five-task experiment and later H3–H6 experiments remain gated by
their evidence requirements; implementing measurement does not prove savings.

## Objective and boundaries

Replace the operator's prompt/copy/paste/follow-up work with a reliable, bounded
coding-agent workflow whose total consumption per accepted task does not exceed
the comparable manual workflow. Preserve a cheaper Direct path and make added
planning/review explicit. Higher spending limits enable chosen workflows rather
than automatically increasing calls.

Use the existing provider-neutral harness and T3 adapter. The current core is
TypeScript/Effect/SQLite/native Git; do not introduce a new Rust engine or replace
the runtime. A router recommends an approved template; it never owns execution,
permissions, evidence freshness, trusted checks, or final acceptance. Only the
human accepts. Never implicitly delete/reset/clean/overwrite registered worktrees.
Use supported provider interfaces; never automate vendor chat windows.

## Existing baseline

- Implemented: durable plans/runs, exact model and role effort settings,
  version-pinned templates, isolated writers, delivery/cancellation fences,
  recovery decisions, usage receipts, budgets, correction/review flow, bounded
  dependency patches, browser recipes, screenshots, and evidence replay.
- Recorded live proof: Codex Direct verification/human acceptance and completion
  of both Manual steps. Current Claude/OpenCode capstone proof remains open.
- Not implemented/proven: learned Jev/Laya routing, a harness optimizer,
  cache-preserving in-session effort changes through the connected tools,
  arbitrary computer use, or manual/app spending parity.
- Preset counts describe dispatched plan steps, not internal model calls made
  by a provider. Missing usage/quota information remains unknown.

CURRENT.md and the October 1/3 handoffs are evidence authority. Historical
claims of broader completion do not supersede them.

## Ordered work packages

### H0 — Preserve and freeze the verified baseline

Checkpoint pending fixes only after existing commit authorization is resolved.
Inventory the actual versions, capabilities, session identities, model IDs,
effort controls, usage fields and supported subscription/API paths for Codex,
Claude and OpenCode. Reuse the existing capability/catalogue contracts; reject
unsupported options rather than simulating them. Distinguish API capabilities
from capabilities exposed by the connected coding tool.

Done when: the baseline is recoverable, each supported option has an evidence
reference, and unsupported settings produce a clear reason without substitution.

### H1 — Prove the existing execution and recovery loop (launch gate)

Finish Claude user-installed SDK and authenticated OpenCode checks, then the
two-project/three-backend acceptance scenario. Exercise exact model/effort
selection, prompt-to-implementer handoff, isolated writers, reviewer access to
actual changes, correction, fresh trusted checks, and human acceptance/rejection.
Include restart before/after delivery, lost acknowledgement, cancellation,
provider error/quota exhaustion, questions and denied permissions. Inspect the
same provider session on recovery; uncertain delivery must not cause a resend.

Done when: recorded runs show no unintended target, duplicate write, lost run,
dual writer or acceptance from model claims. Provider stop is proven before
releasing an ambiguous writer lease. Capability gaps remain visible.

UI contract: run states, questions, stop progress, failure explanations and
recovery choices must be understandable in the finished product UI.

### H2 — Establish manual/app consumption parity (launch gate)

Start with five representative tasks: small fix, bounded feature, multi-file
change, UI change, and a task requiring correction. Fix a common starting Git
state, task statement, provider/model and completion checks per comparison.
Run manual and app attempts in isolated copies; retain failures and repetitions.
Label unmatched conditions and provider/model/version changes as confounders.
Repeat noisy or inconclusive comparisons and confirm in daily use.

Compare Direct to manual Direct and Manual parity to the operator's actual
prompter-plus-implementer workflow. Additional review is a separately chosen
workflow, not part of a claimed parity result. Count planning, routing, retries,
corrections, summaries, browser interpretation, cache writes/reads and failed
turns wherever the provider reports them. Separate provider usage buckets;
do not manufacture subscription dollar costs or sum incomparable quota units.

Record accepted quality, regressions/rework, reported input/output/reasoning and
cached usage, quota deltas when observable, elapsed time and operator effort.
Store the minimum non-secret evidence in the existing ledger; no new telemetry
service. Unknown consumption cannot establish a passing cost result.

Done when: comparable app paths meet the user's no-increase requirement without
lower accepted quality. A failure produces a concrete cause and reduction;
an inconclusive result is reported as inconclusive. Five tasks are an initial
pilot, not a universal savings claim.

Budget behavior: enforce dispatch reservations and known-spend limits already
supported. Stop additional steps when a limit is reached. Report provider-internal
usage limits honestly; do not promise a hard token ceiling where the provider
does not expose enforcement. No automatic paid fallback or hidden extra reviewer.

UI contract: show planned steps, selected roles, limits, actual reported usage,
unknown values and the reason an extra step/escalation is requested.

### H3 — Reduce repeated context and preserve sessions

Profile H2 first. Address the largest measured repeat: duplicated prompts,
whole transcript replay, full logs, repeated repository discovery or cold sessions.
Reuse existing bounded patches and artifacts. Add referenced/on-demand slices
only where the connected harness can actually retrieve them, with source identity,
size limits and explicit stale/unavailable behavior. Defer repository maps and
large memory until a measured discovery cost justifies them.

For supported sessions, keep stable instructions and tool definitions stable.
Test per-turn effort changes using the provider's supported cache-preserving
interface only if exposed by our adapter. Measure usage before/after and preserve
correct session history. A cache-preserving effort update cannot preserve a cache
across changing the model or switching providers. Keep a fixed effort fallback
when the connected interface lacks verified support.

Done when: a targeted H2 repeat shows lower total consumption at the same accepted
quality, with receipts where available. Cache-hit claims require reported evidence.
Unsupported dynamic effort is clearly unavailable. Architectural reuse alone
does not establish model-context savings.

UI contract: explain context sources and effort changes without exposing
authentication tokens, credentials or implementation internals unnecessarily.

### H4 — Make browser verification inexpensive and repeatable

Validate the existing recipe/screenshot/replay path in the integrated GUI, then
compare a repeatable recipe with the operator's current browser-check method.
Prefer deterministic navigation/assertions. Request model interpretation only
for an explicitly chosen ambiguous/failing case; cap additional calls and artifact
size. Reuse evidence only while its Git/recipe/input dependencies remain valid.
Use the existing Playwright path; do not add Stagehand before a measured fallback
need. Screenshot evidence remains advisory to human review.

Done when: changed assertions or source changes invalidate old evidence, failures
are inspectable, replay has no new browser/model invocation, and a fresh run's
whole-task consumption is measured rather than assumed free.

Broader desktop computer use is a later scoped experiment triggered by a real
task that the browser/CLI cannot handle. It must not become vendor chat automation.

### H5 — Evaluate optional Jev/Laya recommendations (after launch gates)

Begin with the current explicit rules and operator-selected templates. Log
recommendations and outcomes through the existing ledger. Do not add a model
call for every message. A candidate router receives a bounded task summary,
available capabilities and budget constraints, and returns a template/effort
recommendation plus uncertainty. Application validation restricts it to available,
permitted choices. Named user targets always win; uncertainty falls back to the
existing rules or an operator choice.

Prefer an optional locally hosted fine-tunable candidate for evaluation; compare
Jev only if its hosted dependency and use are explicitly chosen. Verify license,
runtime and interface requirements at implementation time. No default weight
download or mandatory new service.

Start with at least 100 reviewed routing/outcome examples for an initial pilot;
that count alone is insufficient for deployment. Use project/time-held-out cases,
check calibration and coverage, and compare complete accepted outcomes against
rules. Initially record recommendations without controlling execution. Tune
confidence/fallback thresholds from held-out results, not an arbitrary percentage.

Done when: routing overhead, failed cheap attempts and subsequent escalation are
included, and the candidate improves whole-task consumption/time without reducing
accepted quality. Otherwise retain rules. Fine-tuning is an experiment, not a
prerequisite for using the product.

UI contract: show the proposed route, reason, uncertainty and operator override.

### H6 — Evaluate bounded template improvement (after H2 and enough outcomes)

Use RRSI-inspired small edits to prompt instructions, context selection or effort
defaults. Keep an explicit separate experiment budget. Propose a new immutable
template version, compare on held-out tasks, and offer it for human promotion only
if quality and complete costs justify it. Record rejected candidates and prune
changes that add cost without value. Existing runs retain their original version;
rollback selects a previous version for new runs.

Do not let an optimizer rewrite permissions, approval rules, worktree safety,
trusted checks, budget enforcement or acceptance semantics. Do not run continuous
paid improvement in the background. Hermes-style skill learning and larger memory
are optional candidates under the same evaluation, not a second default daemon.

Done when: a proposed version improves held-out outcomes after including its
evaluation cost, has an inspectable difference and can be declined/rolled back.
If improvement is not demonstrated, ship no optimizer.

## Integration and scheduling

H0 -> H1 -> H2 -> measured H3/H4 improvements. H5/H6 follow the launch evidence,
not the first release's critical path. Only bounded context reduction needed to
fix failed parity should block launch. Continue the existing installer, licensing,
secrets and performance gates in NEXT.md.

Design the product UI alongside H1/H2: templates, role/model/effort controls,
run/recovery states, consumption and review evidence. Define those data/state
contracts before visual implementation; final GUI verification still applies.
Do not start a separate harness rewrite to support a new visual identity.

Execute one coherent slice at a time. Record its behavioral change, appropriate
checks, live evidence/limitations, and next action in CURRENT/NEXT/sessions.
No fixed completion date is claimed before provider availability and parity are
known. Immediate harness priority: H1; first optimization decision: H2 results.

## Research references

- RRSI: https://arxiv.org/abs/2609.24972
- NOOA: https://arxiv.org/abs/2607.20709
- Laya: https://huggingface.co/convaiinnovations/laya
- Jev: https://docs.typesafe.ai/introduction
- OpenAI effort updates: https://developers.openai.com/api/docs/guides/reasoning
- Claude effort updates: https://platform.claude.com/docs/en/build-with-claude/effort

These sources inform experiments, not implemented-capability or savings claims.
