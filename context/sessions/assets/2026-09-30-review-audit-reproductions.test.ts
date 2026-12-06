/**
 * ProductRun behavioral tests.
 *
 * These prove the production dispatch path against a deterministic fake
 * harness and the real durable store (in-memory or file SQLite): approval
 * gating, server-derived authority, exact target pinning, dependency ordering,
 * writer leases, duplicate protection, restart windows, question/permission/
 * cancellation targeting, terminal lease release, and atomic approval writes.
 */

// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { assert, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as Domain from "@review-workspace-next/product-domain";
import {
  Harness,
  makeFakeHarness,
  makeFakeHarnessState,
  type FakeHarnessState,
} from "@review-workspace-next/harness";
import {
  ProductRun,
  ProductRunLive,
  ProductStore,
  ProductStoreLive,
  type ProductRunError,
} from "./index.ts";
import type { ProductStoreFailure } from "./errors.ts";

const NOW = "2026-09-11T00:00:00.000Z";
const PINNED_WORKTREE = "C:/repo/pinned-worktree";
const PROJECT_ID = "project-1";
const PROJECT_ROOT = "C:/repo";

const CATALOGUE: Domain.ModelCatalogue = [
  {
    instanceId: "fictional-orbit",
    driver: "orbit",
    displayName: "Orbit",
    enabled: true,
    installed: true,
    status: "ready",
    capabilities: ["reasoning", "session-resume"],
    models: [
      {
        slug: "orbit-nova-9",
        name: "Nova 9",
        aliases: ["astra"],
        available: true,
        supportedReasoningSettings: ["minimal", "high"],
        capabilities: ["reasoning"],
      },
    ],
  },
];

function makeState(overrides?: Partial<FakeHarnessState>): FakeHarnessState {
  return makeFakeHarnessState({
    catalogue: CATALOGUE,
    projects: new Map([[PROJECT_ID, { projectId: PROJECT_ID, workspaceRoot: PROJECT_ROOT }]]),
    ...overrides,
  });
}

function approvedPlan(opts?: {
  readonly planId?: string;
  readonly stepId?: string;
  readonly worktree?: string;
  readonly providerModelId?: string;
  readonly providerInstanceId?: string;
  readonly createIsolated?: boolean;
  readonly extraSteps?: ReadonlyArray<{
    readonly id: string;
    readonly objective: string;
    readonly dependencies: ReadonlyArray<string>;
    readonly worktree?: string;
  }>;
}): { readonly plan: Domain.StructuredPlan; readonly approvalRecord: Domain.PlanApproval } {
  const target: Domain.ResolvedExecutionTarget = {
    providerInstanceId: opts?.providerInstanceId ?? "fictional-orbit",
    providerDriver: "orbit",
    providerModelId: opts?.providerModelId ?? "orbit-nova-9",
    displayModelName: "Nova 9",
    agentProfile: "implementer",
    projectId: PROJECT_ID,
    worktreePolicy: opts?.createIsolated
      ? { mode: "create-isolated" }
      : { mode: "existing", worktreePath: opts?.worktree ?? PINNED_WORKTREE },
    sessionPolicy: { mode: "fresh", restartSafe: false },
  };
  const steps: Domain.PlanStep[] = [
    {
      id: opts?.stepId ?? "impl-0",
      objective: "implement: add a small feature",
      roles: ["implementer"],
      target,
      dependencies: [],
      requestedPermissions: [],
      risks: [],
    },
  ];
  for (const extra of opts?.extraSteps ?? []) {
    steps.push({
      id: extra.id,
      objective: extra.objective,
      roles: ["implementer"],
      target: {
        ...target,
        worktreePolicy: extra.worktree
          ? { mode: "existing", worktreePath: extra.worktree }
          : { mode: "create-isolated" },
      },
      dependencies: [...extra.dependencies],
      requestedPermissions: [],
      risks: [],
    });
  }
  const draft: Domain.StructuredPlan = {
    planId: opts?.planId ?? "plan-1",
    objective: "add a small feature",
    createdAt: NOW,
    steps,
    approval: { state: "draft" },
    requestedPermissions: [],
    risks: [],
  };
  const awaiting = Domain.requestApproval(draft);
  if (!awaiting.ok) throw new Error("expected approval request");
  const approved = Domain.approve(awaiting.plan, "operator", NOW);
  if (!approved.ok) throw new Error("expected approval");
  const fingerprint = Domain.computePlanFingerprint(approved.plan);
  const approvalRecord: Domain.PlanApproval = {
    ...approved.plan.approval,
    planFingerprint: fingerprint,
  };
  return { plan: approved.plan, approvalRecord };
}

function runServiceLayer(state: FakeHarnessState) {
  return ProductRunLive.pipe(
    Layer.provideMerge(ProductStoreLive),
    Layer.provideMerge(Layer.succeed(Harness, makeFakeHarness(state))),
    Layer.provideMerge(NodeSqliteClient.layerMemory()),
  );
}

function withRun<A>(
  build: (
    state: FakeHarnessState,
  ) => Effect.Effect<A, ProductRunError | ProductStoreFailure, ProductStore | ProductRun>,
  overrides?: Partial<FakeHarnessState>,
): Effect.Effect<A, ProductRunError | ProductStoreFailure> {
  return Effect.gen(function* () {
    const state = makeState(overrides);
    return yield* build(state).pipe(Effect.provide(runServiceLayer(state)), Effect.orDie);
  });
}

function failureKind<A>(exit: Exit.Exit<A, unknown>): string {
  const cause = Exit.getCause(exit);
  if (Option.isSome(cause)) {
    const value = Cause.squash(cause.value);
    if (typeof value === "object" && value !== null && "kind" in value) {
      return (value as { readonly kind: string }).kind;
    }
  }
  throw new Error(`expected a tagged failure with a kind, got ${String(exit)}`);
}

function seed(
  store: ProductStore["Service"],
  plan: Domain.StructuredPlan,
  approvalRecord?: Domain.PlanApproval,
): Effect.Effect<void, ProductStoreFailure> {
  return Effect.gen(function* () {
    yield* store.savePlan(plan);
    if (approvalRecord !== undefined) {
      yield* store.saveApproval(plan.planId, approvalRecord, NOW);
    }
  });
}

function collectStrings(value: unknown, out: Array<string>): void {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (typeof value === "object") {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectStrings(entry, out);
    }
  }
}

import { Verification, VerificationLive } from "../../../apps/server/src/product/verification.ts";

function auditRun(plan: Domain.StructuredPlan, stepId: string) {
  const step = plan.steps.find((s) => s.id === stepId)!;
  return { runId: plan.planId, planId: plan.planId, stepId, planFingerprint: Domain.computePlanFingerprint(plan), commandId: `${plan.planId}::${stepId}`, projectId: PROJECT_ID, worktreePath: step.target.worktreePolicy.mode === "existing" ? step.target.worktreePolicy.worktreePath : PINNED_WORKTREE, providerInstanceId: "fictional-orbit", providerModelId: "orbit-nova-9", message: step.objective, state: "completed" as const, createdAt: NOW, updatedAt: NOW, terminalAt: NOW };
}

it.effect("audit: failed dependency must block direct start", () => withRun((state) => Effect.gen(function* () {
  const store = yield* ProductStore; const run = yield* ProductRun;
  const { plan, approvalRecord } = approvedPlan({ extraSteps: [{ id: "impl-1", objective: "dependent", dependencies: ["impl-0"], worktree: "C:/repo/second" }] });
  yield* seed(store, plan, approvalRecord);
  yield* store.saveRunState({ ...auditRun(plan, "impl-0"), state: "failed" });
  yield* Effect.exit(run.startRun({ planId: plan.planId, stepId: "impl-1", commandId: "cmd-next", projectId: PROJECT_ID, now: NOW }));
  assert.equal(state.calls.sendMessage.length, 0);
})));

it.effect("audit: concurrent steps must obey one-call budget", () => withRun((state) => Effect.gen(function* () {
  const store = yield* ProductStore; const run = yield* ProductRun;
  const original = approvedPlan({ extraSteps: [{ id: "impl-1", objective: "parallel", dependencies: [], worktree: "C:/repo/second" }] });
  const plan = { ...original.plan, budget: { maxAgentCalls: 1 } };
  yield* seed(store, plan, { ...original.approvalRecord, planFingerprint: Domain.computePlanFingerprint(plan) });
  yield* Effect.forEach(plan.steps, (step) => Effect.exit(run.startRun({ planId: plan.planId, stepId: step.id, commandId: `cmd-${step.id}`, projectId: PROJECT_ID, now: NOW })), { concurrency: "unbounded" });
  assert.equal(state.calls.sendMessage.length, 1);
})));

it.effect("audit: plan spend must count each session once", () => withRun(() => Effect.gen(function* () {
  const store = yield* ProductStore;
  const original = approvedPlan({ extraSteps: [{ id: "impl-1", objective: "second", dependencies: [], worktree: "C:/repo/second" }] });
  const plan = { ...original.plan, budget: { maxCostUsd: 5 } };
  yield* seed(store, plan, { ...original.approvalRecord, planFingerprint: Domain.computePlanFingerprint(plan) });
  for (const [index, step] of plan.steps.entries()) {
    yield* store.saveRunState({ ...auditRun(plan, step.id), harnessSessionId: `session-${index}` });
    yield* store.saveRunEvent(plan.planId, { kind: "completed", id: `audit-complete-${index}`, sessionId: `session-${index}`, at: NOW, usage: { status: "complete", inputTokens: 1, outputTokens: 1, totalCostUsd: index + 1 } });
  }
  const budget = yield* store.evaluatePlanBudget(plan.planId);
  assert.equal(budget.exceeded, false);
})));

it.effect("audit: latest evidence must belong to the selected step", () => withRun(() => Effect.gen(function* () {
  const store = yield* ProductStore; const verification = yield* Verification;
  const { plan, approvalRecord } = approvedPlan({ extraSteps: [{ id: "impl-1", objective: "second", dependencies: [], worktree: "C:/repo/second" }] });
  yield* seed(store, plan, approvalRecord);
  for (const [index, step] of plan.steps.entries()) {
    yield* store.saveRunState(auditRun(plan, step.id));
    yield* store.saveEvidence({ evidenceId: `audit-${step.id}`, runId: plan.planId, sessionId: `session-${index}`, projectId: PROJECT_ID, worktreePath: index === 0 ? PINNED_WORKTREE : "C:/repo/second", baseRef: "base", currentRef: "working-tree", diffFingerprint: `fp-${index}`, changedFiles: [], conflicts: [], trustedCheckResults: [], reviewFindings: [], capturedAt: `2026-09-30T00:00:0${index}.000Z` });
  }
  const evidence = yield* verification.latestEvidence(plan.planId, "impl-0");
  assert.equal(Option.getOrUndefined(evidence)?.evidenceId, "audit-impl-0");
}).pipe(Effect.provide(VerificationLive))));import * as NodeCP from "node:child_process";
import * as GitEvidence from "../../../apps/server/src/product/gitEvidence.ts";
function gitFixture() {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "review-audit-"));
  const git = (...args: string[]) => NodeCP.execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: "pipe" });
  git("init"); NodeFS.writeFileSync(NodePath.join(root, "blob.bin"), Buffer.from([0, 1, 2]));
  git("add", "."); git("-c", "user.name=Audit", "-c", "user.email=audit@local", "-c", "commit.gpgsign=false", "commit", "-m", "baseline");
  return { root, git };
}

it.effect("audit: binary content edits must change evidence identity", () => Effect.gen(function* () {
  const { root } = gitFixture();
  try {
    NodeFS.writeFileSync(NodePath.join(root, "blob.bin"), Buffer.from([0, 3, 4]));
    const before = yield* GitEvidence.changedFileIdentities(root, ["blob.bin"], []);
    NodeFS.writeFileSync(NodePath.join(root, "blob.bin"), Buffer.from([0, 5, 6]));
    const after = yield* GitEvidence.changedFileIdentities(root, ["blob.bin"], []);
    assert.notEqual(before[0]!.patchHash, after[0]!.patchHash);
  } finally {
    if (NodePath.dirname(root) !== NodeOS.tmpdir() || !NodePath.basename(root).startsWith("review-audit-")) throw new Error("unsafe cleanup");
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
}));

it.effect("audit: reverification must retain blocking findings", () => withRun(() => Effect.gen(function* () {
  const store = yield* ProductStore; const verification = yield* Verification;
  const { root } = gitFixture();
  try {
    const { plan, approvalRecord } = approvedPlan({ worktree: root });
    yield* seed(store, plan, approvalRecord); yield* store.saveRunState(auditRun(plan, "impl-0"));
    yield* verification.verifyRun({ runId: plan.planId, stepId: "impl-0", now: NOW });
    yield* store.appendReviewFinding(plan.planId, { id: "blocking", severity: "blocking", summary: "Unfixed defect" });
    assert.equal((yield* verification.canAccept({ runId: plan.planId, stepId: "impl-0", now: NOW })).allowed, false);
    yield* verification.verifyRun({ runId: plan.planId, stepId: "impl-0", now: NOW });
    assert.equal((yield* verification.canAccept({ runId: plan.planId, stepId: "impl-0", now: NOW })).allowed, false);
  } finally {
    if (NodePath.dirname(root) !== NodeOS.tmpdir() || !NodePath.basename(root).startsWith("review-audit-")) throw new Error("unsafe cleanup");
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
}).pipe(Effect.provide(VerificationLive))));

it.effect("audit: linked unexecuted correction must still block acceptance", () => withRun(() => Effect.gen(function* () {
  const store = yield* ProductStore; const verification = yield* Verification;
  const { root } = gitFixture();
  try {
    const { plan, approvalRecord } = approvedPlan({ worktree: root });
    yield* seed(store, plan, approvalRecord); yield* store.saveRunState(auditRun(plan, "impl-0"));
    yield* verification.verifyRun({ runId: plan.planId, stepId: "impl-0", now: NOW });
    yield* store.appendReviewFinding(plan.planId, { id: "blocking", severity: "blocking", summary: "Unfixed defect" });
    yield* store.markFindingsCorrected(plan.planId, ["blocking"], "unexecuted-correction");
    assert.equal((yield* verification.canAccept({ runId: plan.planId, stepId: "impl-0", now: NOW })).allowed, false);
  } finally {
    if (NodePath.dirname(root) !== NodeOS.tmpdir() || !NodePath.basename(root).startsWith("review-audit-")) throw new Error("unsafe cleanup");
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
}).pipe(Effect.provide(VerificationLive))));
it.effect("audit: recovery must not race live session creation", () => Effect.gen(function* () {
  const state = makeState(); const fake = makeFakeHarness(state); let recovering = false;
  const custom = { ...fake, createSession: (input: Parameters<typeof fake.createSession>[0]) => Effect.gen(function* () {
    if (!recovering) { recovering = true; const run = yield* ProductRun; yield* run.refreshRun({ runId: "plan-1", stepId: "impl-0", now: NOW }); }
    return yield* fake.createSession(input);
  }) };
  const layer = ProductRunLive.pipe(Layer.provideMerge(ProductStoreLive), Layer.provideMerge(Layer.succeed(Harness, custom)), Layer.provideMerge(NodeSqliteClient.layerMemory()));
  yield* Effect.gen(function* () {
    const store = yield* ProductStore; const run = yield* ProductRun;
    const { plan, approvalRecord } = approvedPlan(); yield* seed(store, plan, approvalRecord);
    yield* run.startRun({ planId: plan.planId, stepId: "impl-0", commandId: "audit-race", projectId: PROJECT_ID, now: NOW });
    assert.equal(state.calls.sendMessage.length, 1);
  }).pipe(Effect.provide(layer));
}));

it.effect("audit: parallel async worktree allocation must obey budget", () => Effect.gen(function* () {
  const state = makeState(); const fake = makeFakeHarness(state);
  const custom = { ...fake, createWorktree: (input: Parameters<typeof fake.createWorktree>[0]) => Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))).pipe(Effect.andThen(fake.createWorktree(input))) };
  const layer = ProductRunLive.pipe(Layer.provideMerge(ProductStoreLive), Layer.provideMerge(Layer.succeed(Harness, custom)), Layer.provideMerge(NodeSqliteClient.layerMemory()));
  yield* Effect.gen(function* () {
    const store = yield* ProductStore; const run = yield* ProductRun;
    const original = approvedPlan({ createIsolated: true, extraSteps: [{ id: "impl-1", objective: "parallel", dependencies: [] }] });
    const plan = { ...original.plan, budget: { maxAgentCalls: 1 } };
    yield* seed(store, plan, { ...original.approvalRecord, planFingerprint: Domain.computePlanFingerprint(plan) });
    yield* Effect.forEach(plan.steps, (step) => Effect.exit(run.startRun({ planId: plan.planId, stepId: step.id, commandId: `cmd-${step.id}`, projectId: PROJECT_ID, now: NOW })), { concurrency: "unbounded" });
    assert.equal(state.calls.sendMessage.length, 1);
  }).pipe(Effect.provide(layer));
}));
it.effect("audit: changed required check definition must invalidate pass", () => withRun(() => Effect.gen(function* () {
  const store = yield* ProductStore; const verification = yield* Verification;
  const { root } = gitFixture();
  try {
    const original = approvedPlan({ worktree: root });
    const plan = { ...original.plan, steps: original.plan.steps.map((step) => ({ ...step, requiredChecks: ["check-1"] })) };
    yield* seed(store, plan, { ...original.approvalRecord, planFingerprint: Domain.computePlanFingerprint(plan) });
    yield* store.saveRunState(auditRun(plan, "impl-0"));
    const config = { checkId: "check-1", command: [process.execPath, "-e", "process.exit(0)"], directory: root, timeoutMs: 1000, environment: [], required: true };
    yield* store.saveCheckDefinition({ ...config, definitionHash: Domain.computeDefinitionHash(config) }, NOW);
    yield* verification.verifyRun({ runId: plan.planId, stepId: "impl-0", now: NOW });
    const changed = { ...config, command: [process.execPath, "-e", "process.exit(1)"] };
    yield* store.saveCheckDefinition({ ...changed, definitionHash: Domain.computeDefinitionHash(changed) }, NOW);
    assert.equal((yield* verification.canAccept({ runId: plan.planId, stepId: "impl-0", now: NOW })).allowed, false);
  } finally {
    if (NodePath.dirname(root) !== NodeOS.tmpdir() || !NodePath.basename(root).startsWith("review-audit-")) throw new Error("unsafe cleanup");
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
}).pipe(Effect.provide(VerificationLive))));

import { BrowserChecks, BrowserChecksLive, BrowserCheckExecutor } from "../../../apps/server/src/product/browserChecks.ts";
it.effect("audit: editing browser assertions must invalidate replay", () => withRun(() => {
  let opens = 0;
  const layer = BrowserChecksLive.pipe(Layer.provideMerge(VerificationLive), Layer.provideMerge(Layer.succeed(BrowserCheckExecutor, {
    open: () => Effect.sync(() => { opens++; return { browserVersion: "audit", navigate: async () => {}, click: async () => {}, fill: async () => {}, press: async () => {}, pageUrl: async () => "http://127.0.0.1:3000/", assertVisible: async (locator) => locator.kind === "testId" && locator.testId === "present", assertText: async () => true, captureScreenshot: async () => null }; })
  })));
  return Effect.gen(function* () {
    const store = yield* ProductStore; const browser = yield* BrowserChecks;
    const { plan, approvalRecord } = approvedPlan(); yield* seed(store, plan, approvalRecord);
    yield* store.saveRunState(auditRun(plan, "impl-0"));
    yield* store.saveEvidence({ evidenceId: "audit-browser", runId: plan.planId, projectId: PROJECT_ID, worktreePath: PINNED_WORKTREE, baseRef: "base", currentRef: "working-tree", diffFingerprint: "browser-fp", changedFiles: [], conflicts: [], trustedCheckResults: [], reviewFindings: [], capturedAt: NOW });
    const recipe: Domain.BrowserCheckRecipe = { recipeId: "audit-recipe", runId: plan.planId, stepId: "impl-0", worktreePath: PINNED_WORKTREE, start: { kind: "url", url: "http://127.0.0.1:3000" }, viewport: { width: 900, height: 800 }, actions: [], assertions: [{ kind: "visible", locator: { kind: "testId", testId: "present" } }], screenshotPolicy: "never" };
    yield* browser.saveRecipe(recipe, NOW); yield* browser.run(plan.planId, "impl-0", recipe.recipeId, NOW);
    yield* browser.saveRecipe({ ...recipe, assertions: [{ kind: "visible", locator: { kind: "testId", testId: "missing" } }] }, NOW);
    const result = yield* browser.run(plan.planId, "impl-0", recipe.recipeId, NOW);
    assert.equal(opens, 2); assert.equal(result.result, "failed");
  }).pipe(Effect.provide(layer));
}));