import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { AttentionQueue, Brief, Disposition, Policy, QueueEntry, TrackRecord } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { FieldError } from '../../components/ErrorBanner';
import { Icon } from '../../components/Icon';
import { relativeTime } from '../../components/RelativeTime';
import { providerName } from '../../components/agentColor';
import './brief.css';

const GROUPS: readonly { disposition: Disposition; title: string; blurb: string }[] = [
  { disposition: 'needs-you', title: 'Needs you', blurb: 'Evidence of a problem, or a change that cannot be taken back.' },
  { disposition: 'audit', title: 'Audit sample', blurb: 'Clean on the evidence, chosen at random. Checking these is how cleared work earns trust.' },
  { disposition: 'cleared', title: 'Cleared', blurb: 'Clean evidence and reversible. Merge when ready.' },
];

const REVERSIBILITY = { reversible: 'Reversible', guarded: 'Behind a flag', irreversible: 'Hard to take back' } as const;

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The brief: what happened while you were away, across every product, and the
 * few decisions that are truly yours. One key per decision: j and k move,
 * Enter opens a change, c marks an audit clean, d records a defect.
 */
export function BriefView({ onOpenWorkUnit, refreshKey }: { onOpenWorkUnit: (id: string) => void; refreshKey: number }) {
  const api = useApi();
  const [brief, setBrief] = useState<Brief | null>(null);
  const [queue, setQueue] = useState<AttentionQueue | null>(null);
  const [records, setRecords] = useState<TrackRecord[]>([]);
  const [rules, setRules] = useState<Policy[]>([]);
  const [focus, setFocus] = useState(0);
  const [error, setError] = useState('');
  const list = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [nextBrief, nextQueue, nextRecords, nextRules] = await Promise.all([api.brief(), api.attention(), api.trackRecords(), api.policies()]);
      setBrief(nextBrief);
      setQueue(nextQueue);
      setRecords(nextRecords);
      setRules(nextRules);
      setError('');
    } catch (cause) {
      setError(message(cause));
    }
  }, [api]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const entries = queue?.entries ?? [];
  const audit = async (entry: QueueEntry, result: 'clean' | 'defect') => {
    try {
      await api.audit(entry.workUnitId, result);
      await load();
    } catch (cause) {
      setError(message(cause));
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const entry = entries[focus];
    if (event.key === 'j' || event.key === 'ArrowDown') setFocus((value) => Math.min(entries.length - 1, value + 1));
    else if (event.key === 'k' || event.key === 'ArrowUp') setFocus((value) => Math.max(0, value - 1));
    else if (event.key === 'Enter' && entry) onOpenWorkUnit(entry.workUnitId);
    else if (event.key === 'c' && entry?.disposition === 'audit') void audit(entry, 'clean');
    else if (event.key === 'd' && entry?.disposition === 'audit') void audit(entry, 'defect');
    else return;
    event.preventDefault();
  };

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${focus}"]`)?.focus();
  }, [focus]);

  if (!brief || !queue) return <div className="brief">{error ? <FieldError>{error}</FieldError> : <p className="mission-quiet">Gathering what happened…</p>}</div>;

  const stats: [number, string][] = [
    [brief.turns, 'agent turns'],
    [brief.tasksReady, 'tasks ready'],
    [brief.contractsAwaitingApproval, 'contracts to approve'],
    [brief.contractsViolated, 'contracts violated'],
    [brief.adversaryBreaks, 'adversary breaks'],
    [brief.rulesLearned, 'rules learned'],
  ];

  let index = -1;
  return <div className="brief" onKeyDown={onKeyDown}>
    <header className="brief-head">
      <p className="eyebrow">Since {relativeTime(brief.since)} · every product</p>
      <h1>{brief.headline}</h1>
      <ul className="brief-stats">
        {stats.map(([value, label]) => <li key={label} className={value ? '' : 'zero'}><strong>{value}</strong>{label}</li>)}
      </ul>
      <div className="brief-actions">
        <Button variant="secondary" size="small" onClick={() => void api.briefSeen().then(load)}><Icon name="check" />Caught up</Button>
        <span className="keys" aria-hidden="true"><kbd>j</kbd><kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>c</kbd> clean · <kbd>d</kbd> defect</span>
      </div>
    </header>
    {error && <FieldError>{error}</FieldError>}

    <div className="brief-grid">
      <div className="queue" ref={list}>
        {GROUPS.map((group) => {
          const items = entries.filter((entry) => entry.disposition === group.disposition);
          return <section key={group.disposition} className={`queue-group group-${group.disposition}`} aria-labelledby={`group-${group.disposition}`}>
            <header>
              <h2 id={`group-${group.disposition}`}>{group.title} <span>{items.length}</span></h2>
              <p>{group.blurb}</p>
            </header>
            {items.length === 0 && <p className="mission-quiet">{group.disposition === 'needs-you' ? 'Nothing needs you.' : 'None.'}</p>}
            <ul>
              {items.map((entry) => {
                index += 1;
                const position = index;
                return <li key={entry.workUnitId}>
                  <div
                    className={`queue-entry ${position === focus ? 'focused' : ''}`}
                    data-index={position}
                    tabIndex={position === focus ? 0 : -1}
                    onFocus={() => setFocus(position)}
                    role="group"
                    aria-label={entry.title}
                  >
                    <div className="entry-head">
                      <strong>{entry.title}</strong>
                      <span className={`entry-rev rev-${entry.reversibility}`}>{REVERSIBILITY[entry.reversibility]}</span>
                    </div>
                    <p className="entry-where">{entry.projectName ? `${entry.projectName} · ` : ''}<code>{entry.branch}</code></p>
                    <ul className="entry-reasons">{entry.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
                    <div className="entry-actions">
                      <Button variant={entry.disposition === 'needs-you' ? 'primary' : 'secondary'} size="small" onClick={() => onOpenWorkUnit(entry.workUnitId)}>Review</Button>
                      {entry.disposition === 'audit' && <>
                        <Button variant="secondary" size="small" onClick={() => void audit(entry, 'clean')}>Audited: clean</Button>
                        <Button variant="secondary" size="small" onClick={() => void audit(entry, 'defect')}>Found a defect</Button>
                      </>}
                    </div>
                  </div>
                </li>;
              })}
            </ul>
          </section>;
        })}
      </div>

      <aside className="brief-side">
        <section className="panel mission-panel trust-card" aria-labelledby="trust-title">
          <div className="panel-title"><span id="trust-title"><Icon name="check" />Trust in cleared work</span><span className="panel-count">{Math.round(queue.audit.rate * 100)}% sampled</span></div>
          <p className="trust-statement">{queue.audit.statement}</p>
        </section>
        <TrackRecords records={records} />
        <HouseRules rules={rules} onChanged={load} />
      </aside>
    </div>
  </div>;
}

export function TrackRecords({ records }: { records: TrackRecord[] }) {
  const areas = [...new Set(records.map((record) => record.area))];
  return <section className="panel mission-panel" aria-labelledby="records-title">
    <div className="panel-title"><span id="records-title"><Icon name="agent" />Track records</span><span className="panel-count">routes “auto” work</span></div>
    {records.length === 0
      ? <p className="mission-quiet">Records build as agents finish turns, face adversaries, and have their tests mutated.</p>
      : <div className="records-wrap"><table className="records">
        <thead><tr><th scope="col">Work</th><th scope="col">Provider</th><th scope="col">Turns</th><th scope="col">Gamed checks</th><th scope="col">Contracts</th><th scope="col">Adversaries</th><th scope="col">Bugs caught</th></tr></thead>
        <tbody>
          {areas.flatMap((area) => records.filter((record) => record.area === area).map((record, position) => (
            <tr key={`${area}-${record.provider}`} className={position === 0 ? 'area-start' : ''}>
              <th scope="row">{position === 0 ? area : ''}</th>
              <td>{providerName(record.provider)}</td>
              <td>{record.turns}</td>
              <td className={record.gamedChecks ? 'bad' : ''}>{record.gamedChecks}</td>
              <td><span className="good">{record.contractsSatisfied}✓</span> <span className={record.contractsViolated ? 'bad' : ''}>{record.contractsViolated}✕</span></td>
              <td><span className="good">{record.resisted} held</span> · <span className={record.broken ? 'bad' : ''}>{record.broken} broken</span></td>
              <td>{record.mutationKillRate !== undefined ? `${Math.round(record.mutationKillRate * 100)}%` : '—'}</td>
            </tr>
          )))}
        </tbody>
      </table></div>}
  </section>;
}

export function HouseRules({ rules, onChanged }: { rules: Policy[]; onChanged: () => Promise<void> }) {
  const api = useApi();
  const [text, setText] = useState('');
  const [pattern, setPattern] = useState('');
  const [paths, setPaths] = useState('');
  const [error, setError] = useState('');
  const add = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api.createPolicy({ kind: 'taste', text, ...(pattern.trim() ? { pattern: pattern.trim() } : {}), paths: paths.split(',').map((item) => item.trim()).filter(Boolean), source: 'manual' });
      setText(''); setPattern(''); setPaths('');
      await onChanged();
    } catch (cause) {
      setError(message(cause));
    }
  };
  return <section className="panel mission-panel" aria-labelledby="rules-title">
    <div className="panel-title"><span id="rules-title"><Icon name="gate" />House rules</span><span className="panel-count">{rules.length}</span></div>
    <p className="rules-blurb">Learned from your reviews. Every agent is told them; the Lens enforces the ones with a pattern.</p>
    <ul className="rules">
      {rules.map((rule) => (
        <li key={rule.id} className={`rule-${rule.kind}`}>
          <span className="rule-kind">{rule.kind === 'suppression' ? 'accepted' : rule.kind}</span>
          <div>
            <strong>{rule.text}</strong>
            <span>{rule.paths.length ? rule.paths.join(', ') : 'everywhere'}{rule.pattern ? <> · <code>/{rule.pattern}/</code></> : ''} · from {rule.source === 'comment' ? 'a review comment' : rule.source === 'dismissal' ? 'a dismissal' : 'you'}{rule.hits ? ` · enforced ${rule.hits}×` : ''}</span>
          </div>
          <button className="link-like" onClick={() => void api.deletePolicy(rule.id).then(onChanged)} aria-label={`Forget rule: ${rule.text}`}>Forget</button>
        </li>
      ))}
    </ul>
    <form className="rule-form" onSubmit={add}>
      <label className="visually-hidden" htmlFor="rule-text">New house rule</label>
      <input id="rule-text" value={text} onChange={(event) => setText(event.target.value)} placeholder="New rule, e.g. Money is never a float" />
      <label className="visually-hidden" htmlFor="rule-pattern">Pattern</label>
      <input id="rule-pattern" value={pattern} onChange={(event) => setPattern(event.target.value)} placeholder="Pattern (optional regex)" />
      <label className="visually-hidden" htmlFor="rule-paths">Paths</label>
      <input id="rule-paths" value={paths} onChange={(event) => setPaths(event.target.value)} placeholder="Paths, e.g. src/billing/**" />
      <Button variant="secondary" size="small" type="submit" disabled={!text.trim()}>Add rule</Button>
    </form>
    {error && <FieldError>{error}</FieldError>}
  </section>;
}
