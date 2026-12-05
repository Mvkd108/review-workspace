import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ClauseStatus, ContractInput, Proof, TaskContract, WorkUnitView } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { FieldError } from '../../components/ErrorBanner';
import { Icon } from '../../components/Icon';
import { providerName } from '../../components/agentColor';
import './proof.css';

const STATUS_LABEL: Record<Proof['contract']['status'], string> = {
  satisfied: 'Contract satisfied',
  violated: 'Contract violated',
  unproven: 'Contract unproven',
  draft: 'Contract awaiting approval',
  'no-contract': 'No contract',
};

const CLAUSE_MARK: Record<ClauseStatus, string> = { satisfied: '✓', violated: '✕', unproven: '○' };

const REVERSIBILITY_LABEL = { reversible: 'Reversible', guarded: 'Behind a flag', irreversible: 'Hard to take back' } as const;

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Proof: whether this change can be trusted without reading it. The contract a
 * person approved, judged clause by clause on this exact diff, and the evidence
 * behind each clause — an adversary from another provider, deliberate bugs the
 * tests must catch, recorded behaviour before and after — plus how hard the
 * change is to take back.
 */
export function ProofPanel({ view, onChanged }: { view: WorkUnitView; onChanged?: () => void }) {
  const api = useApi();
  const workUnitId = view.workUnit.id;
  const fingerprint = view.change?.fingerprint ?? '';
  const [proof, setProof] = useState<Proof | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      setProof(await api.proof(workUnitId));
      setError('');
    } catch (cause) {
      setError(message(cause));
    }
  }, [api, workUnitId]);

  useEffect(() => {
    setEditing(false);
    setNote('');
    void load();
  }, [load, fingerprint]);

  if (!proof) return error ? <FieldError>{error}</FieldError> : null;

  const run = async (action: 'checks' | 'mutation' | 'behaviour' | 'attack', label: string) => {
    setBusy(action);
    setError('');
    setNote('');
    try {
      const result = await api.runProof(workUnitId, action);
      if ('threadId' in result) setNote('An adversary from another provider is attacking a scratch copy of this change. Its findings appear here when it finishes.');
      else setProof(result);
      onChanged?.();
    } catch (cause) {
      setError(`${label}: ${message(cause)}`);
    } finally {
      setBusy('');
    }
  };

  const approve = async () => {
    if (!proof.taskId) return;
    setBusy('approve');
    try {
      await api.approveContract(proof.taskId);
      await load();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy('');
    }
  };

  const terms = proof.terms;
  const status = proof.contract.status;
  const running = proof.rounds.some((round) => round.outcome === 'running');
  const openFindings = proof.findings.filter((finding) => finding.status === 'open');
  const survivors = proof.mutation?.mutants.filter((mutant) => mutant.status === 'survived') ?? [];

  return <section className={`proof proof-${status}`} aria-label="Proof">
    <header className="proof-head">
      <div>
        <p className="eyebrow">Proof</p>
        <h2 className="proof-status">{STATUS_LABEL[status]}</h2>
      </div>
      <span className={`reversibility rev-${proof.reversibility.level}`} title={proof.reversibility.reasons.join('\n')}>{REVERSIBILITY_LABEL[proof.reversibility.level]}</span>
    </header>

    {error && <FieldError>{error}</FieldError>}
    {note && <p className="proof-note" role="status">{note}</p>}

    {terms && !editing && <div className="contract-terms">
      <blockquote>{terms.intent}</blockquote>
      <p className="contract-meta">
        {terms.status === 'approved' ? `Approved by ${terms.approvedBy ?? 'a person'}` : `Proposed by ${terms.proposedBy.name}; not enforceable until approved`}
        {terms.blastRadius.length > 0 && <> · touches only <code>{terms.blastRadius.join(', ')}</code></>}
      </p>
    </div>}

    {(editing || (!terms && proof.taskId)) && <ContractEditor
      taskId={proof.taskId!}
      initial={terms}
      onCancel={terms ? () => setEditing(false) : undefined}
      onSaved={async () => { setEditing(false); await load(); }}
    />}
    {!terms && !proof.taskId && <p className="proof-muted">This worktree has no task, so it has no contract. Start work from a task on a project board to govern it by intent.</p>}

    {proof.contract.clauses.length > 0 && !editing && <ol className="clauses">
      {proof.contract.clauses.map((clause, index) => (
        <li key={`${clause.kind}-${index}`} className={`clause clause-${clause.status}`}>
          <span className="clause-mark" aria-label={clause.status}>{CLAUSE_MARK[clause.status]}</span>
          <div>
            <strong>{clause.label}</strong>
            <span>{clause.detail}</span>
          </div>
        </li>
      ))}
    </ol>}

    {terms && !editing && <div className="proof-actions">
      {terms.status === 'draft' && <Button variant="primary" size="small" onClick={() => void approve()} disabled={busy !== ''}>Approve contract</Button>}
      <Button variant="secondary" size="small" onClick={() => setEditing(true)}>Edit</Button>
      {terms.status === 'approved' && <>
        <Button variant="secondary" size="small" onClick={() => void run('checks', 'Checks')} disabled={busy !== '' || terms.checks.length === 0}>{busy === 'checks' ? 'Running checks…' : 'Run checks'}</Button>
        <Button variant="secondary" size="small" onClick={() => void run('mutation', 'Mutation testing')} disabled={busy !== '' || terms.checks.length === 0}>{busy === 'mutation' ? 'Planting bugs…' : 'Test the tests'}</Button>
        {terms.probe && <Button variant="secondary" size="small" onClick={() => void run('behaviour', 'Behaviour probe')} disabled={busy !== ''}>{busy === 'behaviour' ? 'Comparing…' : 'Compare behaviour'}</Button>}
      </>}
      <Button variant="secondary" size="small" onClick={() => void run('attack', 'Adversary')} disabled={busy !== '' || running}><Icon name="agent" />{running ? 'Adversary attacking…' : 'Attack with an adversary'}</Button>
    </div>}
    {!terms && <div className="proof-actions">
      <Button variant="secondary" size="small" onClick={() => void run('attack', 'Adversary')} disabled={busy !== '' || running}><Icon name="agent" />{running ? 'Adversary attacking…' : 'Attack with an adversary'}</Button>
    </div>}

    <div className="evidence">
      {(proof.rounds.length > 0 || openFindings.length > 0) && <section aria-label="Adversary">
        <h3>Adversary</h3>
        <ul className="rounds">
          {proof.rounds.map((round) => (
            <li key={round.id} className={`round round-${round.outcome}`}>
              <strong>{providerName(round.provider)}</strong> attacked {round.builtBy ? `${providerName(round.builtBy)}’s` : 'this'} change{' '}
              <span className="round-outcome">{round.outcome === 'resisted' ? 'and failed to break it' : round.outcome === 'broken' ? `and broke it (${round.findings} finding${round.findings === 1 ? '' : 's'})` : round.outcome === 'running' ? '— attacking now' : '— ended without a result'}</span>
              {round.builtBy && round.builtBy !== round.provider && <>{' '}<span className="cross">cross-provider</span></>}
              {round.trigger === 'auto' && <>{' '}<span className="cross auto" title="Started because the task moved to review">automatic</span></>}
            </li>
          ))}
        </ul>
        {openFindings.map((finding) => (
          <article key={finding.id} className={`finding sev-${finding.severity} ${finding.broke ? 'broke' : ''}`}>
            <header>
              <strong>{finding.title}</strong>
              <span>{finding.broke ? 'demonstrated' : 'concern'} · {finding.severity}</span>
            </header>
            {finding.detail && <p>{finding.detail}</p>}
            {finding.reproduction && <pre>{finding.reproduction}</pre>}
            <button className="link-like" onClick={() => void api.dismissFinding(workUnitId, finding.id).then(load)}>Dismiss</button>
          </article>
        ))}
      </section>}

      {proof.mutation && <section aria-label="Test strength">
        <h3>Test strength</h3>
        <p className="strength">
          <span className="strength-bar" aria-hidden="true"><span style={{ width: `${proof.mutation.total ? (proof.mutation.killed / proof.mutation.total) * 100 : 0}%` }} /></span>
          {proof.mutation.skipped ?? `${proof.mutation.killed} of ${proof.mutation.total} deliberate bugs caught by ${proof.mutation.command}`}
        </p>
        {survivors.length > 0 && <ul className="survivors">
          {survivors.map((mutant) => (
            <li key={mutant.id}>
              <span className="survivor-where">{mutant.path}:{mutant.line} · {mutant.operator} · tests still pass</span>
              <code className="before">− {mutant.original.trim()}</code>
              <code className="after">+ {mutant.mutated.trim()}</code>
            </li>
          ))}
        </ul>}
      </section>}

      {proof.behaviour && <section aria-label="Behaviour">
        <h3>Behaviour</h3>
        <p className="proof-muted">{proof.behaviour.error ?? `${proof.behaviour.changed} of ${proof.behaviour.total} recorded outputs changed (${proof.behaviour.command}).`}</p>
        {proof.behaviour.samples.length > 0 && <ul className="behaviour">
          {proof.behaviour.samples.slice(0, 5).map((sample) => (
            <li key={sample.index}><span>#{sample.index + 1}</span><code className="before">{sample.before}</code><code className="after">{sample.after}</code></li>
          ))}
        </ul>}
      </section>}

      <section aria-label="Reversibility">
        <h3>If this goes wrong</h3>
        <ul className="undo">
          {proof.reversibility.reasons.map((reason) => <li key={reason} className="why">{reason}</li>)}
          {proof.reversibility.undo.map((step) => <li key={step}><code>{step}</code></li>)}
        </ul>
      </section>

      {proof.policyHits.length > 0 && <section aria-label="House rules broken">
        <h3>House rules</h3>
        <ul className="undo">{proof.policyHits.map((hit, index) => <li key={index} className="why">{hit.text} — <code>{hit.path}{hit.line ? `:${hit.line}` : ''}</code></li>)}</ul>
      </section>}
    </div>
  </section>;
}

function lines(value: string): string[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean);
}

/** Write or revise a contract. Saving returns it to draft; a person approves it separately. */
function ContractEditor({ taskId, initial, onCancel, onSaved }: { taskId: string; initial: TaskContract | undefined; onCancel: (() => void) | undefined; onSaved: () => Promise<void> }) {
  const api = useApi();
  const [intent, setIntent] = useState(initial?.intent ?? '');
  const [invariants, setInvariants] = useState((initial?.invariants ?? []).join('\n'));
  const [checks, setChecks] = useState((initial?.checks ?? []).map((check) => `${check.name}: ${[check.program, ...check.args].join(' ')}`).join('\n'));
  const [radius, setRadius] = useState((initial?.blastRadius ?? []).join(', '));
  const [probe, setProbe] = useState(initial?.probe ? [initial.probe.program, ...initial.probe.args].join(' ') : '');
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input: ContractInput = {
      intent,
      invariants: lines(invariants),
      checks: lines(checks).map((line, index) => {
        const colon = line.indexOf(':');
        // "Tests: pnpm test" names the check; a bare command gets a numbered name.
        return colon > 0 && colon < 40 ? { name: line.slice(0, colon).trim(), command: line.slice(colon + 1).trim() } : { name: `Check ${index + 1}`, command: line };
      }),
      blastRadius: radius.split(',').map((item) => item.trim()).filter(Boolean),
      ...(probe.trim() ? { probe: probe.trim() } : {}),
    };
    try {
      await api.setContract(taskId, input);
      await onSaved();
    } catch (cause) {
      setError(message(cause));
    }
  };
  return <form className="contract-editor" onSubmit={submit} aria-label="Contract">
    <label>Intent<textarea rows={2} value={intent} onChange={(event) => setIntent(event.target.value)} placeholder="What this change is for, in a sentence." /></label>
    <label>Must never break<textarea rows={3} value={invariants} onChange={(event) => setInvariants(event.target.value)} placeholder={'One invariant per line\nFields containing commas are quoted'} /></label>
    <label>Must pass<textarea rows={2} value={checks} onChange={(event) => setChecks(event.target.value)} placeholder="Name: command, one per line — e.g. Tests: pnpm test" /><small>Commands run without a shell, only after you approve the contract.</small></label>
    <div className="editor-row">
      <label>Touch only<input value={radius} onChange={(event) => setRadius(event.target.value)} placeholder="src/export/**, src/api/routes.ts" /></label>
      <label>Behaviour probe<input value={probe} onChange={(event) => setProbe(event.target.value)} placeholder="node scripts/replay.mjs (optional)" /></label>
    </div>
    {error && <FieldError>{error}</FieldError>}
    <div className="editor-actions">
      {onCancel && <Button variant="secondary" size="small" onClick={onCancel}>Cancel</Button>}
      <Button variant="primary" size="small" type="submit" disabled={!intent.trim()}>Save as draft</Button>
    </div>
  </form>;
}
