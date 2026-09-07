import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AgentEntry, ApprovalKind, TypedActionPlan } from '@review-workspace/conductor-schema';
import type { ControllerResult, FrameworkDefinition, PlanDecision, RunProgress } from '@review-workspace/conductor-core';
import type { WorkspaceSnapshot, WorkUnitView } from '@review-workspace/schema';
import { ConductorUnavailableError, type ConductorDiagnosticsEntry, type ConductorRecovery, type ProviderView, type WorktreeLinkage } from '../../api';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { approvalLabel, requiredApprovalsFor, runStateCopy, stepRoleOf } from './planModel';
import { RunCard, type RunLinkSummary } from './RunCard';
import './command-center.css';

/**
 * The operator cockpit: request → validated plan → approval → dispatch →
 * monitor → Verify → human acceptance.
 *
 * The composer sends the request to the controller, which returns a validated
 * typed plan or stops with a question/rejection. Nothing executes here; the
 * executor re-checks authorisation before any dispatch, so a posted plan is
 * never an approval.
 */

function PlanPreview({
  controller, agents, diagnostics, granted, onToggleApproval, onApprove, onReject, onRevise, busy, error,
}: {
  controller: Extract<ControllerResult, { outcome: 'plan' }>;
  agents: readonly AgentEntry[];
  diagnostics: readonly ConductorDiagnosticsEntry[];
  granted: ReadonlySet<ApprovalKind>;
  onToggleApproval: (kind: ApprovalKind) => void;
  onApprove: () => Promise<void>;
  onReject: () => void;
  onRevise: () => void;
  busy: boolean;
  error: string;
}) {
  const { plan, decision } = controller;
  const outstanding = decision.outstanding;
  const allGranted = outstanding.every((kind) => granted.has(kind));
  return (
    <div className="cc-panel">
      <div className="panel-title">
        <span><Icon name="agent" />Plan preview · validated, nothing dispatched</span>
        <span className="muted-copy">{plan.steps.length} step{plan.steps.length === 1 ? '' : 's'}</span>
      </div>
      <div className="preview-body">
        <div className="preview-objective">
          <span className="preview-step-role">Objective</span>
          <p>{plan.command}</p>
        </div>

        <div className="preview-steps">
          {plan.steps.map((step, index) => {
            const agent = agents.find((candidate) => candidate.id === step.targetAgentId);
            const diag = diagnostics.find((candidate) => candidate.agentId === step.targetAgentId);
            return (
              <div className="preview-step" key={step.id}>
                <div className="preview-step-head">
                  <span className="cc-pill cc-pill-neutral">{index + 1}</span>
                  <span className="preview-step-role">{stepRoleOf(step.id)}</span>
                  <code>{step.id}</code>
                </div>
                <div className="preview-step-message">{step.message}</div>
                <div className="preview-step-meta">
                  <span>agent profile · {agent?.displayName ?? step.targetAgentId}</span>
                  {agent && <span>provider · {agent.provider}</span>}
                  {agent && <span>model · {agent.model}</span>}
                  {agent && <span>capabilities · {agent.capabilities.handlesPermissions ? 'permissions routed' : 'no permission routing'} · {agent.capabilities.runtime} · {agent.capabilities.auth}</span>}
                  {step.dependsOn.length > 0 && <span>after {step.dependsOn.join(', ')}</span>}
                  {step.worktreePath ? <span>worktree <code>{step.worktreePath}</code></span> : <span>session-only step</span>}
                  {step.requiredApprovals.length > 0 && <span>needs {step.requiredApprovals.join(', ')}</span>}
                  {diag && !diag.drivable && <span className="form-error">target agent undrivable</span>}
                </div>
              </div>
            );
          })}
        </div>

        <div className="preview-decision">
          <span className="muted-copy">Approvals this plan needs:</span>
          {outstanding.length === 0 && decision.preApproved.length === 0 && (
            <span className="muted-copy">None — standing policy already covers this plan.</span>
          )}
          <div className="approval-chips">
            {outstanding.map((kind) => (
              <span className="approval-chip outstanding" key={kind}>
                <label>
                  <input type="checkbox" checked={granted.has(kind)} onChange={() => onToggleApproval(kind)} />
                  {approvalLabel(kind)}
                </label>
              </span>
            ))}
            {decision.preApproved.map((kind) => (
              <span className="approval-chip preapproved" key={kind} title="Covered by standing policy">{approvalLabel(kind)} · pre-approved</span>
            ))}
          </div>

          {decision.rejections.map((rejection) => (
            <div className="preview-rejection" key={`${rejection.code}-${rejection.stepId}`}>
              <strong>Cannot run: {rejection.code}</strong> · <code>{rejection.stepId}</code>
              <div>{rejection.detail}</div>
            </div>
          ))}

          {decision.admissible && (
            <div className="preview-actions">
              <Button variant="primary" disabled={busy || !allGranted} onClick={() => void onApprove()}>
                {busy ? 'Starting…' : 'Approve and dispatch'}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={onReject}>Reject plan</Button>
              <button type="button" className="text-button" onClick={onRevise}>Revise request</button>
              <span className="muted-copy">
                {allGranted
                  ? `Grants ${outstanding.map(approvalLabel).join(', ')}.`
                  : 'Grant every outstanding approval to dispatch; a plan without them is refused.'}
              </span>
            </div>
          )}
        </div>
        {error && <div className="preview-error" role="alert">{error}</div>}
      </div>
    </div>
  );
}

/**
 * The run timeline sections. This must stay a module-level component: a
 * component defined inside `CommandCenter`'s render body gets a new function
 * identity every render, so React tears the whole subtree down and remounts it
 * on each state update, replacing every DOM node. A reference captured by the
 * operator (or a test) then points at a detached node. Hoisting it keeps the
 * subtree stable across re-renders.
 */
function RunList({
  items, heading, empty, linksByRun, agents, diagnostics, expanded, onToggle, onAnswer, onCancel, onAccept,
}: {
  items: RunProgress[];
  heading: string;
  empty: string;
  linksByRun: Map<string, RunLinkSummary>;
  agents: readonly AgentEntry[];
  diagnostics: readonly ConductorDiagnosticsEntry[];
  expanded: ReadonlySet<string>;
  onToggle: (runId: string) => void;
  onAnswer: (runId: string, stepId: string, text: string) => Promise<void>;
  onCancel: (runId: string) => Promise<void>;
  onAccept: (runId: string) => Promise<void>;
}) {
  return (
    <div className="cc-panel">
      <div className="panel-title"><span>{heading}</span><span className="muted-copy">{items.length}</span></div>
      {items.length === 0 && <div className="cc-empty"><p>{empty}</p></div>}
      <div className="runs-timeline">
        {items.map((progress) => {
          const link = linksByRun.get(progress.run.id);
          return (
            <RunCard
              key={progress.run.id}
              progress={progress}
              agents={agents}
              diagnostics={diagnostics}
              {...(link === undefined ? {} : { link })}
              expanded={expanded.has(progress.run.id)}
              onToggle={() => onToggle(progress.run.id)}
              onAnswer={(stepId, text) => onAnswer(progress.run.id, stepId, text)}
              onCancel={() => onCancel(progress.run.id)}
              onAccept={() => onAccept(progress.run.id)}
            />
          );
        })}
      </div>
    </div>
  );
}

function ProvidersPanel({ providers }: { providers: ProviderView[] }) {
  return (
    <div className="cc-panel">
      <div className="panel-title"><span><Icon name="agent" />Providers and models</span><span className="muted-copy">{providers.length} provider{providers.length === 1 ? '' : 's'}</span></div>
      {providers.map((provider) => (
        <div className="provider-block" key={provider.provider}>
          <div className="provider-head">
            <span className={`diag-dot ${provider.healthy ? 'drivable' : 'undrivable'}`} />
            <strong>{provider.provider}</strong>
            <span className="muted-copy">{provider.healthy ? 'healthy' : 'degraded'} · {provider.auth} · {provider.runtime}</span>
          </div>
          <div className="provider-models">
            {provider.models.map((model) => (
              <div className="provider-model" key={model.id}>
                <span className="muted-copy">{model.displayName}</span>
                <code>{model.id}</code>
                {model.isDefault && <span className="provider-tag">default</span>}
                {!model.drivable && <span className="provider-tag provider-warn">no adapter</span>}
              </div>
            ))}
          </div>
          <div className="muted-copy">
            Defaults · planner: {provider.defaults.planner} · implementer: {provider.defaults.implementer} · reviewer: {provider.defaults.reviewer}
          </div>
        </div>
      ))}
    </div>
  );
}

export function CommandCenter({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const api = useApi();
  const [status, setStatus] = useState<'loading' | 'available' | 'unavailable'>('loading');
  const [agents, setAgents] = useState<AgentEntry[]>([]);
  const [diagnostics, setDiagnostics] = useState<ConductorDiagnosticsEntry[]>([]);
  const [recovery, setRecovery] = useState<ConductorRecovery | null>(null);
  const [runs, setRuns] = useState<Record<string, RunProgress>>({});
  const [providers, setProviders] = useState<ProviderView[]>([]);
  const [linkage, setLinkage] = useState<WorktreeLinkage[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState('');

  const [request, setRequest] = useState('');
  const [planning, setPlanning] = useState(false);
  const [controller, setController] = useState<ControllerResult | null>(null);
  const [granted, setGranted] = useState<ReadonlySet<ApprovalKind>>(new Set());
  const [starting, setStarting] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const worktrees = useMemo(() => [...new Set(snapshot.workUnits.map((view) => view.workUnit.worktreePath))], [snapshot]);

  const timeline = useMemo(
    () => Object.values(runs).sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt)),
    [runs],
  );

  /** The Verify work units a run's worktrees map to, for the timeline. */
  const linksByRun = useMemo(() => {
    const map = new Map<string, RunLinkSummary>();
    const viewsByPath = new Map<string, WorkUnitView>();
    for (const view of snapshot.workUnits) viewsByPath.set(view.workUnit.worktreePath, view);
    for (const run of Object.values(runs)) {
      const paths = [...new Set(run.run.plan.steps.map((step) => step.worktreePath).filter((path): path is string => path !== undefined))];
      const linked = paths.map((path) => viewsByPath.get(path)).filter((view): view is WorkUnitView => view !== undefined);
      map.set(run.run.id, {
        hasChecks: linked.some((view) => view.gateRuns.length > 0),
        hasFindings: linked.some((view) => view.attention.some((item) => item.kind === 'gate-failed' || item.kind === 'gate-stale' || item.kind === 'merge-conflict' || item.kind === 'unavailable')),
        workUnitCount: linked.length,
        worktreePaths: paths,
      });
    }
    return map;
  }, [runs, snapshot]);

  const refreshRun = useCallback(async (runId: string) => {
    const progress = await api.conductorRun(runId);
    if (progress !== undefined) setRuns((previous) => ({ ...previous, [runId]: progress }));
  }, [api]);

  const load = useCallback(async () => {
    try {
      const [agentsNow, diagnosticsNow] = await Promise.all([
        api.conductorAgents(), api.conductorDiagnostics(),
      ]);
      setAgents(agentsNow);
      setDiagnostics(diagnosticsNow);
      setStatus('available');
      setError('');
    } catch (reason) {
      if (reason instanceof ConductorUnavailableError) { setStatus('unavailable'); return; }
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [api]);

  const loadRuns = useCallback(async () => {
    try {
      const records = await api.conductorRuns();
      const latest = new Map<string, RunProgress>();
      for (const record of records) {
        const progress = await api.conductorRun(record.id);
        if (progress !== undefined) latest.set(record.id, progress);
      }
      setRuns((previous) => ({ ...previous, ...Object.fromEntries(latest) }));
      setExpanded((previous) => {
        const next = new Set(previous);
        for (const progress of latest.values()) if (progress.run.state === 'blocked' || progress.run.state === 'awaiting-approval') next.add(progress.run.id);
        return next;
      });
    } catch (reason) {
      if (!(reason instanceof ConductorUnavailableError)) setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [api]);

  const loadSupporting = useCallback(async () => {
    try {
      const [recoveryNow, providersNow, linkageNow] = await Promise.all([
        api.conductorRecovery().catch(() => null),
        api.conductorProviders().catch(() => [] as ProviderView[]),
        api.conductorLinkage().catch(() => [] as WorktreeLinkage[]),
      ]);
      setRecovery(recoveryNow);
      setProviders(providersNow);
      setLinkage(linkageNow);
    } catch {
      // Supporting panels degrade quietly.
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (status !== 'available') return;
    void loadRuns();
    void loadSupporting();
  }, [status, loadRuns, loadSupporting]);

  useEffect(() => {
    if (status !== 'available') return;
    return api.conductorEvents((event) => {
      if (event.type === 'conductor.run') void refreshRun(event.run.id);
      if (event.type === 'conductor.event') void refreshRun(event.runId);
    }, setLiveConnected);
  }, [api, status, refreshRun]);

  async function planRequest() {
    if (!request.trim()) return;
    setPlanning(true);
    setPreviewError('');
    setController(null);
    try {
      const result = await api.conductorPlan(request, worktrees);
      setController(result);
      if (result.outcome === 'plan') setGranted(new Set(result.decision.preApproved));
    } catch (reason) {
      setPreviewError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPlanning(false);
    }
  }

  async function startRun() {
    if (controller === null || controller.outcome !== 'plan') return;
    setStarting(true);
    setPreviewError('');
    try {
      const result = await api.conductorStart(controller.plan, [...granted]);
      if (!result.accepted) {
        const missing = result.decision?.outstanding.filter((kind) => !granted.has(kind)) ?? [];
        setPreviewError(
          result.reason ?? (missing.length > 0
            ? `Still requires approval: ${missing.map(approvalLabel).join(', ')}.`
            : 'The plan cannot run as written.'),
        );
        return;
      }
      const runId = result.runId;
      if (runId !== undefined) setExpanded((previous) => new Set(previous).add(runId));
      setController(null);
      setRequest('');
      setGranted(new Set());
      await loadRuns();
    } catch (reason) {
      setPreviewError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setStarting(false);
    }
  }

  async function answer(runId: string, stepId: string, text: string) {
    const progress = runs[runId];
    if (progress === undefined) return;
    const result = await api.conductorAnswer(runId, stepId, text, requiredApprovalsFor(progress.run.plan));
    if (!result.accepted) setError(result.reason ?? 'The answer was refused.');
    await refreshRun(runId);
  }

  async function cancelRun(runId: string) {
    const result = await api.conductorCancel(runId);
    if (!result.cancelled) setError(result.reason ?? 'That run is not currently executing.');
    await refreshRun(runId);
  }

  async function acceptRun(runId: string) {
    const result = await api.conductorAccept(runId);
    if (!result.accepted) setError(result.reason ?? 'The run could not be accepted.');
    await refreshRun(runId);
  }

  function toggleExpanded(runId: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(runId)) next.delete(runId); else next.add(runId);
      return next;
    });
  }

  function toggleApproval(kind: ApprovalKind) {
    setGranted((previous) => {
      const next = new Set(previous);
      if (next.has(kind)) next.delete(kind); else next.add(kind);
      return next;
    });
  }

  if (status === 'loading') {
    return <div className="command-center"><div className="command-center-inner"><div className="cc-panel"><div className="cc-loading">Contacting the conductor…</div></div></div></div>;
  }

  if (status === 'unavailable') {
    return (
      <div className="command-center">
        <div className="command-center-inner">
          <div className="cc-panel cc-empty">
            <Icon name="agent" />
            <strong>The conductor is not enabled</strong>
            <p>This host was started without <code>--conductor</code>. Review keeps working, but the cockpit needs the conductor to drive agents. Restart the host with the flag to open it.</p>
          </div>
        </div>
      </div>
    );
  }

  const planResult = controller !== null && controller.outcome === 'plan' ? controller : null;
  const needsInput = timeline.filter((run) => run.run.state === 'blocked' || run.run.state === 'awaiting-approval');
  const failures = timeline.filter((run) => run.run.state === 'failed');
  const active = timeline.filter((run) => run.run.state === 'running' || run.run.state === 'planned');
  const recent = timeline.filter((run) => run.run.state === 'complete' || run.run.state === 'cancelled');

  const runListProps = {
    linksByRun,
    agents,
    diagnostics,
    expanded,
    onToggle: toggleExpanded,
    onAnswer: answer,
    onCancel: cancelRun,
    onAccept: acceptRun,
  };

  return (
    <div className="command-center">
      <div className="command-center-inner">
        <header>
          <p className="eyebrow">Drive</p>
          <h1>Operator cockpit</h1>
          <p className="command-subtitle">Request → validated plan → approval → dispatch → monitor → Verify → human acceptance. Every run's next action is shown; nothing dispatches without approval.</p>
        </header>

        {error && <div className="form-error" role="alert">{error}</div>}

        {recovery && recovery.needsDecision.length > 0 && (
          <div className="cc-panel recovery-callout">
            <div className="recovery-callout-title">
              <Icon name="warning" />
              <div>
                <strong>{recovery.needsDecision.length} run{recovery.needsDecision.length === 1 ? '' : 's'} found after restart needs a decision</strong>
                <span>A dispatched step has no recorded outcome · nothing is resent</span>
              </div>
            </div>
            <p className="recovery-copy">On restart, these steps were recorded as dispatched but no completion followed. The message may have arrived, or never left — nothing on disk distinguishes the two, so the run stops rather than risk a duplicate side effect.</p>
            {recovery.needsDecision.map(({ run, ambiguousStepIds }) => (
              <div className="recovery-run" key={run.id}>
                <strong>{run.plan.command}</strong>
                <code>{run.id}</code>
                <span className="muted-copy">ambiguous step{ambiguousStepIds.length === 1 ? '' : 's'}: {ambiguousStepIds.join(', ')}</span>
              </div>
            ))}
          </div>
        )}

        <div className="cc-panel">
          <div className="composer-body">
            <label className="composer-label">
              Request
              <small>Name models for roles: "Use Astra to plan, two Terra workers to implement separate parts, and Opus to review: &#123;objective&#125;". Ambiguity stops with a question.</small>
              <textarea
                aria-label="Request"
                value={request}
                placeholder="Use Astra to plan, Terra to implement, and Opus to review: add retry handling to the API client"
                onChange={(event) => setRequest(event.target.value)}
              />
            </label>
            <div className="composer-actions">
              <Button variant="primary" disabled={!request.trim() || planning} onClick={() => void planRequest()}>
                <Icon name="play" />{planning ? 'Interpreting…' : 'Plan'}
              </Button>
              <span className="composer-note">
                {worktrees.length} registered worktree{worktrees.length === 1 ? '' : 's'} available for assignment
                {worktrees.length === 0 ? ' — register a worktree in Verify first' : ''}.
              </span>
            </div>
            <div className="diagnostics-strip">
              <span className="muted-copy">Agents:</span>
              {diagnostics.map((entry) => (
                <span className="cc-diag" key={entry.agentId} title={entry.drivable ? undefined : entry.reason}>
                  <span className={`diag-dot ${entry.drivable ? 'drivable' : 'undrivable'}`} />
                  {entry.agentId} · {entry.drivable ? 'drivable' : 'undrivable'}
                </span>
              ))}
            </div>
            {controller !== null && controller.outcome === 'question' && (
              <div className="controller-question">
                <strong>The controller needs a decision</strong>
                <p>{controller.text}</p>
                {controller.options && <span className="muted-copy">Options: {controller.options.join(', ')}</span>}
              </div>
            )}
            {controller !== null && controller.outcome === 'rejected' && (
              <div className="controller-rejected">
                <strong>Cannot plan this request</strong>
                <p>{controller.reason}</p>
                <span className="muted-copy">Available agents: {controller.available.join(', ') || 'none'}</span>
              </div>
            )}
          </div>
        </div>

        {planResult && (
          <PlanPreview
            controller={planResult}
            agents={agents}
            diagnostics={diagnostics}
            granted={granted}
            onToggleApproval={toggleApproval}
            onApprove={startRun}
            onReject={() => { setController(null); setGranted(new Set()); }}
            onRevise={() => { setController(null); setGranted(new Set()); }}
            busy={starting}
            error={previewError}
          />
        )}

        {providers.length > 0 && <ProvidersPanel providers={providers} />}

        {needsInput.length > 0 && <RunList items={needsInput} heading="Needs your input" empty="" {...runListProps} />}
        {failures.length > 0 && <RunList items={failures} heading="Failures and stalled" empty="" {...runListProps} />}
        {active.length > 0 && <RunList items={active} heading="Active" empty="" {...runListProps} />}
        <RunList items={recent} heading="Recent runs" empty="No runs yet. Plan a request above — the first run appears here." {...runListProps} />
      </div>
    </div>
  );
}
