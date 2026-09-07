import { useState } from 'react';
import type { AgentEntry, NormalizedEvent } from '@review-workspace/conductor-schema';
import type { RunProgress } from '@review-workspace/conductor-core';
import type { ConductorDiagnosticsEntry } from '../../api';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { relativeTime } from '../../components/RelativeTime';
import { boundedSession, nextAction, operatorQuestion, phaseCopy, runStateCopy, runStateTone, stepRoleOf, timelinePhases } from './planModel';
import './command-center.css';

function EventRow({ event }: { event: NormalizedEvent }) {
  return (
    <div className="run-event">
      <time>{new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
      <span className={`event-kind ${event.kind}`}>{event.kind}</span>
      <span className="event-text">{event.text ?? ''}</span>
    </div>
  );
}

export interface RunLinkSummary {
  hasChecks: boolean;
  hasFindings: boolean;
  workUnitCount: number;
  worktreePaths: string[];
}

export function RunCard({
  progress, agents, diagnostics, expanded, onToggle, onAnswer, onCancel, onAccept, link,
}: {
  progress: RunProgress;
  agents: readonly AgentEntry[];
  diagnostics: readonly ConductorDiagnosticsEntry[];
  expanded: boolean;
  onToggle: () => void;
  onAnswer: (stepId: string, text: string) => Promise<void>;
  onCancel: () => Promise<void>;
  onAccept?: () => Promise<void>;
  link?: RunLinkSummary;
}) {
  const { run, steps } = progress;
  const [answer, setAnswer] = useState('');
  const [sending, setSending] = useState(false);
  // Only a blocked run has an unanswered operator question; a completed run's
  // event log may still carry the question text, but it is no longer answerable.
  const question = run.state === 'blocked' ? operatorQuestion(run) : undefined;
  const cancelable = run.state === 'running' || run.state === 'awaiting-approval';
  const action = nextAction(progress);
  const accepted = run.acceptedAt !== undefined;
  const phases = timelinePhases(progress, link ? [{ hasGateRuns: link.hasChecks, hasFindings: link.hasFindings }] : []);
  const stateLabel = accepted ? 'Human accepted' : runStateCopy(run.state);

  async function submitAnswer(stepId: string) {
    if (!answer.trim()) return;
    setSending(true);
    try { await onAnswer(stepId, answer); setAnswer(''); }
    finally { setSending(false); }
  }

  return (
    <div className="run-card">
      <button type="button" className="run-card-head" aria-expanded={expanded} onClick={onToggle}>
        <span className={`cc-pill cc-pill-${accepted ? 'accent' : runStateTone(run.state)}`}>{stateLabel}</span>
        <span className="run-card-command">
          <strong>{run.plan.command}</strong>
          <span>{run.plan.frameworkId ? `${run.plan.frameworkId}@${run.plan.frameworkVersion}` : run.plan.parentRunId ? `correction of ${run.plan.parentRunId}` : 'controller plan'} · {run.plan.steps.length} step{run.plan.steps.length === 1 ? '' : 's'}</span>
        </span>
        {action && action.kind !== 'done' && <span className={`run-next-action run-next-${action.kind}`}>{action.text}</span>}
        <span className="run-card-times">
          <span>started {relativeTime(run.startedAt)}</span>
          {run.finishedAt && <span>finished {relativeTime(run.finishedAt)}</span>}
        </span>
      </button>

      {expanded && (
        <div className="run-card-body">
          <div className="run-timeline">
            {phases.map((phase, index) => (
              <div key={phase.label} className={`timeline-phase ${phase.state}`}>
                <span className="timeline-dot" />
                <span className="timeline-label">{phase.label}</span>
                {phase.detail && <span className="timeline-detail">{phase.detail}</span>}
                {index === phases.length - 1 ? null : <span className="timeline-connector" />}
              </div>
            ))}
          </div>

          <div className="run-steps">
            {steps.map((step) => {
              const planStep = run.plan.steps.find((candidate) => candidate.id === step.stepId);
              const agent = agents.find((candidate) => candidate.id === planStep?.targetAgentId);
              const diag = diagnostics.find((candidate) => candidate.agentId === planStep?.targetAgentId);
              return (
                <div className="run-step" key={step.stepId}>
                  <span className={`cc-pill cc-pill-${step.phase === 'finished' ? 'accent' : step.phase === 'failed' ? 'red' : step.phase === 'dispatched' ? 'blue' : 'neutral'}`}>
                    {phaseCopy(step.phase)}
                  </span>
                  <span className="run-step-detail">
                    <code>{step.stepId}</code>
                    <span className="muted-copy">
                      {stepRoleOf(step.stepId)} → {agent?.displayName ?? planStep?.targetAgentId}
                      {agent ? ` · ${agent.provider} · ${agent.model}` : ''}
                      {planStep?.worktreePath ? ` · ${planStep.worktreePath}` : ''}
                      {step.sessionId ? ` · session ${boundedSession(step.sessionId)}` : ''}
                    </span>
                  </span>
                  <span className="run-card-times">
                    {diag && !diag.drivable && <span title={diag.reason}>undrivable</span>}
                    <span>{planStep?.requiredApprovals.length ? planStep.requiredApprovals.join(', ') : ''}</span>
                  </span>
                </div>
              );
            })}
          </div>

          <div className="run-events">
            {run.events.length === 0 && <span className="muted-copy">No events recorded yet.</span>}
            {run.events.slice(-50).map((event) => <EventRow key={event.id} event={event} />)}
          </div>

          {link && link.worktreePaths.length > 0 && (
            <div className="run-verify-link">
              <Icon name="file" />
              <span>
                Verify: {link.worktreePaths.length} worktree{link.worktreePaths.length === 1 ? '' : 's'} registered
                {link.hasChecks ? ' · trusted checks ran' : ''}
                {link.hasFindings ? ' · review findings recorded' : ''}
              </span>
            </div>
          )}

          {question && (
            <div className="run-question">
              <strong>This run is blocked on your answer</strong>
              <p>{question.text}</p>
              <div className="answer-row">
                <textarea
                  aria-label={`Answer for ${question.stepId}`}
                  value={answer}
                  placeholder="Answer the agent…"
                  onChange={(event) => setAnswer(event.target.value)}
                />
                <Button variant="primary" disabled={sending || !answer.trim()} onClick={() => void submitAnswer(question.stepId)}>
                  {sending ? 'Sending…' : 'Answer and continue'}
                </Button>
              </div>
              <span className="muted-copy">The answer goes into the same vendor session, so nothing is dispatched twice.</span>
            </div>
          )}

          {cancelable && (
            <div className="run-card-actions">
              <Button variant="secondary" size="small" onClick={() => void onCancel()}><Icon name="close" />Cancel run</Button>
              <span className="muted-copy">Stops at the next step boundary; side effects already committed are not undone.</span>
            </div>
          )}

          {run.state === 'complete' && !accepted && onAccept && (
            <div className="run-card-actions">
              <Button variant="primary" size="small" onClick={() => void onAccept()}><Icon name="check" />Accept the result</Button>
              <span className="muted-copy">Final acceptance is the one approval no policy can pre-approve.</span>
            </div>
          )}
          {accepted && (
            <div className="muted-copy">Human accepted {run.acceptedAt ? relativeTime(run.acceptedAt) : ''}.</div>
          )}
        </div>
      )}
    </div>
  );
}
