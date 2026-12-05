import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Checkpoint, Lens, LensCategory, LensFile, LensFlag, LensHunk, LensLine, Timeline, WorkUnitView } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { FieldError } from '../../components/ErrorBanner';
import { Icon } from '../../components/Icon';
import { relativeTime } from '../../components/RelativeTime';
import { agentColor, providerName, shortAgent } from '../../components/agentColor';
import { ProofPanel } from '../proof/ProofPanel';
import './lens.css';

/** Long hunks render this many lines until expanded, so a huge change never floods the DOM. */
const HUNK_PREVIEW = 80;
/** Source files open by default; the rest expand on demand. */
const SOURCE_OPEN = 3;
const PLAY_STEP_MS = 2_400;

interface Draft {
  key: string;
  path: string;
  line?: number;
  excerpt: string;
  text: string;
  /** Also learn this comment as a house rule for the file's folder. */
  rule?: boolean;
}

interface Range {
  from: string;
  to: string;
  index: number;
}

const SECTION: Record<LensCategory, { title: string; blurb: string }> = {
  'read-first': { title: 'Read first', blurb: 'Where a check may have been gamed, or work no agent action explains.' },
  source: { title: 'Source', blurb: 'The change itself, each hunk traced to the turn that wrote it.' },
  skippable: { title: 'Skippable', blurb: 'Lockfiles, generated output, snapshots, and whitespace.' },
};

function lineNumber(line: LensLine): number | undefined {
  return line.newLine ?? line.oldLine;
}

function plural(count: number, word: string) {
  return `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * The Lens tab: read an agent's change the way a careful senior reviewer
 * would. A verdict and an attention budget up top; a replay of how the change
 * was built; then the hunks that need a person, the source traced to the turn
 * that wrote each line, and the noise folded away. Comments go straight to
 * the agent as its next instruction.
 */
export function LensPanel({ view }: { view: WorkUnitView }) {
  const api = useApi();
  const workUnitId = view.workUnit.id;
  const fingerprint = view.change?.fingerprint ?? '';
  const [lens, setLens] = useState<Lens | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [range, setRange] = useState<Range | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [composer, setComposer] = useState<{ hunkId: string; index: number } | null>(null);
  const [sent, setSent] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRange(null);
    setPlaying(false);
    setDrafts([]);
    setComposer(null);
    setSent('');
  }, [workUnitId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = range ? api.lens(workUnitId, range.from, range.to) : api.lens(workUnitId);
    load.then((next) => { if (!cancelled) { setLens(next); setError(''); } })
      .catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [api, workUnitId, fingerprint, range?.from, range?.to, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    api.timeline(workUnitId).then((next) => { if (!cancelled) setTimeline(next); }).catch(() => { if (!cancelled) setTimeline(null); });
    return () => { cancelled = true; };
  }, [api, workUnitId, fingerprint]);

  const checkpoints = timeline?.checkpoints ?? [];
  const selectTurn = useCallback((index: number | null) => {
    if (index === null) return setRange(null);
    const checkpoint = checkpoints[index];
    if (!checkpoint) return;
    setRange({ from: index === 0 ? 'base' : checkpoints[index - 1]!.id, to: checkpoint.id, index });
  }, [checkpoints]);

  // Replay: step through each turn's slice, then return to the whole change.
  useEffect(() => {
    if (!playing) return;
    const next = range === null ? 0 : range.index + 1;
    const timer = setTimeout(() => {
      if (next >= checkpoints.length) {
        setPlaying(false);
        selectTurn(null);
      } else {
        selectTurn(next);
      }
    }, range === null ? 50 : PLAY_STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, range, checkpoints.length, selectTurn]);

  const sections = useMemo(() => {
    const groups: Record<LensCategory, LensFile[]> = { 'read-first': [], source: [], skippable: [] };
    for (const file of lens?.files ?? []) groups[file.category].push(file);
    return groups;
  }, [lens]);

  const agentNames = useMemo(() => new Map((lens?.agents ?? []).map((agent) => [agent.threadId, agent])), [lens]);
  const flagged = useMemo(() => (lens?.files ?? []).flatMap((file) => file.hunks.filter((hunk) => hunk.flags.some((item) => item.severity !== 'info')).map((hunk) => ({ file, hunk }))), [lens]);

  const addDraft = (draft: Omit<Draft, 'key'>) => {
    setDrafts((current) => [...current, { ...draft, key: `${draft.path}:${draft.line ?? 0}:${current.length}:${Date.now()}` }]);
    setComposer(null);
    setSent('');
  };

  const send = async (items: Draft[]) => {
    setError('');
    try {
      const result = await api.comment(workUnitId, { items: items.map(({ path, line, excerpt, text, rule }) => ({ path, ...(line ? { line } : {}), ...(excerpt ? { excerpt } : {}), text, ...(rule ? { rule } : {}) })) });
      const name = agentNames.get(result.threadId)?.name;
      setSent(`${plural(items.length, 'comment')} ${result.delivered === 'queued' ? 'queued for' : 'sent to'} ${name ? `agent ${shortAgent(name)}` : 'the agent'}. Its reply and fixes will appear here as it works.`);
      setDrafts((current) => current.filter((draft) => !items.includes(draft)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const accept = async (path: string, flag: LensFlag) => {
    setError('');
    try {
      await api.acceptFlag(workUnitId, { path, flagCode: flag.code });
      setSent(`Learned: “${flag.title}” is fine in ${path}. It will not be flagged there again, for any agent.`);
      setReload((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const askAboutFlags = () => {
    const items: Draft[] = flagged.map(({ file, hunk }, index) => {
      const top = hunk.flags.find((item) => item.severity !== 'info')!;
      const first = top.lines?.[0] !== undefined ? hunk.lines[top.lines[0]] : hunk.lines.find((line) => line.kind !== 'ctx');
      return {
        key: `flag-${index}`,
        path: file.path,
        ...(first && lineNumber(first) ? { line: lineNumber(first)! } : {}),
        excerpt: first?.text ?? '',
        text: `${top.title}. Explain why this is right, or revert it and fix the code instead.`,
      };
    });
    void send(items);
  };

  // j / k move between hunks that need a person.
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
    if (event.key !== 'j' && event.key !== 'k') return;
    const hunks = [...(root.current?.querySelectorAll<HTMLElement>('[data-hunk]') ?? [])];
    if (hunks.length === 0) return;
    const current = hunks.findIndex((element) => element === document.activeElement);
    const next = event.key === 'j' ? Math.min(hunks.length - 1, current + 1) : Math.max(0, current - 1);
    hunks[next]?.focus();
    hunks[next]?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    event.preventDefault();
  };

  if (!lens) {
    return <div className="lens-shell"><div className="lens-loading">{error ? <FieldError>{error}</FieldError> : 'Reading the change…'}</div></div>;
  }

  return <div className="lens-shell" ref={root} onKeyDown={onKeyDown}>
    <Verdict lens={lens} flaggedCount={flagged.length} canAsk={flagged.length > 0 && lens.agents.length > 0} onAsk={askAboutFlags} />
    {!range && <ProofPanel view={view} />}
    {checkpoints.length > 0 && <Replay
      checkpoints={checkpoints}
      baseLabel={timeline?.base.label ?? 'Base'}
      range={range}
      playing={playing}
      onSelect={(index) => { setPlaying(false); selectTurn(index); }}
      onPlay={() => { setRange(null); setPlaying((value) => !value); }}
    />}
    {sent && <p className="lens-sent" role="status"><Icon name="check" />{sent}</p>}
    {error && <FieldError>{error}</FieldError>}
    <div className={`lens-body ${loading ? 'is-loading' : ''}`} key={`${lens.range.from}-${lens.range.to}`}>
      {lens.files.length === 0 && <p className="lens-empty">{range ? 'This turn changed nothing that is still different.' : lens.summary.verdict}</p>}
      {(['read-first', 'source', 'skippable'] as const).map((category) => sections[category].length > 0 && (
        <section key={category} className={`lens-section section-${category}`} aria-labelledby={`lens-${category}`}>
          <header className="lens-section-head">
            <h2 id={`lens-${category}`}>{SECTION[category].title} <span>{plural(sections[category].length, 'file')}</span></h2>
            <p>{SECTION[category].blurb}</p>
          </header>
          {category === 'skippable'
            ? <ul className="skippable-list">{sections.skippable.map((file) => (
              <li key={file.path}><code>{file.path}</code><span className="skip-reason">{file.reason ?? 'mechanical'}</span><span className="stat"><ins>+{file.added}</ins> <del>−{file.removed}</del></span></li>
            ))}</ul>
            : sections[category].map((file, index) => (
              <FileBlock
                key={file.path}
                file={file}
                defaultOpen={category === 'read-first' || index < SOURCE_OPEN}
                composer={composer}
                drafts={drafts}
                onCompose={setComposer}
                onDraft={addDraft}
                onDiscard={(key) => setDrafts((current) => current.filter((draft) => draft.key !== key))}
                onAccept={(path, flag) => void accept(path, flag)}
              />
            ))}
        </section>
      ))}
    </div>
    {drafts.length > 0 && <div className="lens-tray" role="region" aria-label="Comments for the agent">
      <span><strong>{plural(drafts.length, 'comment')}</strong> for the agent working here</span>
      <Button variant="secondary" size="small" onClick={() => setDrafts([])}>Discard</Button>
      <Button variant="primary" size="small" onClick={() => void send(drafts)}><Icon name="play" />Send to agent</Button>
    </div>}
  </div>;
}

function Verdict({ lens, flaggedCount, canAsk, onAsk }: { lens: Lens; flaggedCount: number; canAsk: boolean; onAsk: () => void }) {
  const { summary } = lens;
  const total = Math.max(1, summary.changedLines);
  const segments = [
    { key: 'read-first', label: 'read first', value: summary.readFirstLines },
    { key: 'source', label: 'source', value: summary.sourceLines },
    { key: 'skippable', label: 'skippable', value: summary.skippableLines },
  ];
  const provenanceTotal = summary.provenance.traced + summary.provenance.touched + summary.provenance.unexplained;
  const traced = provenanceTotal ? Math.round(((summary.provenance.traced + summary.provenance.touched) / provenanceTotal) * 100) : null;
  return <section className="lens-verdict" aria-label="Verdict">
    <div className="verdict-top">
      <div>
        <p className="eyebrow">{lens.range.label}</p>
        <p className="verdict-text">{summary.verdict}</p>
      </div>
      {canAsk && <Button variant="secondary" size="small" onClick={onAsk}><Icon name="agent" />Ask the agent about {plural(flaggedCount, 'flag')}</Button>}
    </div>
    <div className="budget" aria-label={`Attention budget: ${segments.map((item) => `${item.value} ${item.label}`).join(', ')}`}>
      <div className="budget-bar">
        {segments.map((item) => item.value > 0 && <span key={item.key} className={`budget-${item.key}`} style={{ flexGrow: item.value / total }} />)}
      </div>
      <div className="budget-legend">
        {segments.map((item) => <span key={item.key} className={`legend-${item.key}`}><i />{item.value.toLocaleString()} {item.label}</span>)}
      </div>
    </div>
    <div className="verdict-meta">
      <span className={`flag-count sev-high ${summary.flags.high ? '' : 'zero'}`}>{summary.flags.high} high</span>
      <span className={`flag-count sev-medium ${summary.flags.medium ? '' : 'zero'}`}>{summary.flags.medium} medium</span>
      <span className={`flag-count sev-info ${summary.flags.info ? '' : 'zero'}`}>{summary.flags.info} info</span>
      {traced !== null
        ? <span className="provenance-meter" title="Changed lines whose writing edit was recorded">
          <span className="meter"><span style={{ width: `${traced}%` }} /></span>{traced}% traced to agent actions{summary.provenance.unexplained ? ` · ${plural(summary.provenance.unexplained, 'line')} unexplained` : ''}
        </span>
        : <span className="provenance-meter muted">No agent transcripts for this worktree</span>}
    </div>
  </section>;
}

function Replay({ checkpoints, baseLabel, range, playing, onSelect, onPlay }: {
  checkpoints: Checkpoint[];
  baseLabel: string;
  range: Range | null;
  playing: boolean;
  onSelect: (index: number | null) => void;
  onPlay: () => void;
}) {
  const selected = range ? checkpoints[range.index] : undefined;
  return <section className="replay" aria-label="Replay">
    <div className="replay-head">
      <span className="replay-title"><Icon name="refresh" />Replay</span>
      <Button variant="secondary" size="small" onClick={onPlay} aria-pressed={playing}>{playing ? 'Stop' : <><Icon name="play" />Play</>}</Button>
      <button className={`replay-whole ${range ? '' : 'active'}`} onClick={() => onSelect(null)} aria-pressed={!range}>Whole change</button>
    </div>
    <ol className="replay-track">
      <li className="replay-base"><span className="node" aria-hidden="true" /><span className="node-label">{baseLabel}</span></li>
      {checkpoints.map((checkpoint, index) => {
        const active = range?.index === index;
        return <li key={checkpoint.id} className={`${active ? 'active' : ''} ${range && index < range.index ? 'past' : ''}`}>
          <button
            className="node-button"
            style={{ ['--agent' as string]: agentColor(checkpoint.threadId) }}
            onClick={() => onSelect(index)}
            aria-pressed={active}
            aria-label={`Turn ${index + 1}: ${checkpoint.label}`}
            title={`${checkpoint.label}\n${checkpoint.agent ?? ''} · ${checkpoint.files.length} files · +${checkpoint.additions} −${checkpoint.deletions}`}
          >
            <span className="node" aria-hidden="true" />
            <span className="node-label">Turn {index + 1}</span>
            <span className="node-sub">{providerName(checkpoint.provider)} · {relativeTime(checkpoint.at)}</span>
          </button>
        </li>;
      })}
    </ol>
    {selected && <div className="replay-detail" aria-live="polite">
      <span className="replay-quote">“{selected.label}”</span>
      <span className="replay-stats" style={{ ['--agent' as string]: agentColor(selected.threadId) }}>
        <i aria-hidden="true" />agent {shortAgent(selected.agent)} · {plural(selected.files.length, 'file')} · <ins>+{selected.additions}</ins> <del>−{selected.deletions}</del>{selected.outcome && selected.outcome !== 'completed' ? ` · turn ${selected.outcome}` : ''}
      </span>
    </div>}
  </section>;
}

interface ComposeProps {
  composer: { hunkId: string; index: number } | null;
  drafts: Draft[];
  onCompose: (target: { hunkId: string; index: number } | null) => void;
  onDraft: (draft: Omit<Draft, 'key'>) => void;
  onDiscard: (key: string) => void;
  /** Accept a flag in a file: the person judged it fine, so it becomes a learned suppression. */
  onAccept: (path: string, flag: LensFlag) => void;
}

function FileBlock({ file, defaultOpen, ...compose }: { file: LensFile; defaultOpen: boolean } & ComposeProps) {
  const [open, setOpen] = useState(defaultOpen);
  const allFlags = [...file.flags, ...file.hunks.flatMap((hunk) => hunk.flags)];
  const worst = allFlags.some((item) => item.severity === 'high') ? 'high' : allFlags.some((item) => item.severity === 'medium') ? 'medium' : undefined;
  const authors = [...new Set(file.hunks.flatMap((hunk) => (hunk.provenance?.threadId ? [hunk.provenance.threadId] : [])))];
  return <article className={`lens-file ${worst ? `worst-${worst}` : ''}`} aria-label={file.path}>
    <button className="lens-file-head" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
      <span className="chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
      <code>{file.path}</code>
      {file.previousPath && <span className="renamed">from {file.previousPath}</span>}
      <span className={`status status-${file.status}`}>{file.status}</span>
      {file.isTest && <span className="test-badge">test</span>}
      <span className="authors" aria-hidden="true">{authors.map((id) => <i key={id} style={{ background: agentColor(id) }} />)}</span>
      <span className="stat"><ins>+{file.added}</ins> <del>−{file.removed}</del></span>
    </button>
    {open && <div className="lens-file-body">
      {file.flags.map((item) => <FlagCallout key={item.code} flag={item} onAccept={() => compose.onAccept(file.path, item)} />)}
      {file.hunks.map((hunk) => <HunkView key={hunk.id} file={file} hunk={hunk} {...compose} />)}
    </div>}
  </article>;
}

function FlagCallout({ flag, onAccept }: { flag: LensFlag; onAccept?: () => void }) {
  return <div className={`flag-callout sev-${flag.severity}`} role="note">
    <strong>{flag.title}</strong>
    <span>{flag.detail}</span>
    {onAccept && flag.code !== 'policy' && <button className="accept-flag" onClick={onAccept}>Fine here — don’t flag this in this file again</button>}
  </div>;
}

function ProvenanceChip({ hunk }: { hunk: LensHunk }) {
  const [open, setOpen] = useState(false);
  const p = hunk.provenance;
  if (!p) return null;
  if (p.kind === 'unexplained') {
    return <div className="provenance unexplained"><span className="chip"><i aria-hidden="true" />No recorded agent action wrote this</span></div>;
  }
  const turn = p.turnId?.match(/(\d+)$/)?.[1];
  return <div className={`provenance ${open ? 'open' : ''}`} style={{ ['--agent' as string]: agentColor(p.threadId) }}>
    <button className="chip" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={`Why this hunk exists: written by agent ${shortAgent(p.agent)}`}>
      <i aria-hidden="true" />
      <span>agent {shortAgent(p.agent)}</span>
      <span className="chip-sub">{providerName(p.provider)}{p.tool ? ` · ${p.tool}` : ''}{p.at ? ` · ${relativeTime(p.at)}` : ''}{p.kind === 'agent-touched' ? ' · touched, text not matched' : ''}</span>
      <span className="why">{open ? 'Hide why' : 'Why?'}</span>
    </button>
    {open && <div className="why-card">
      {p.taskTitle && <p className="why-task">Task · {p.taskTitle}{turn ? '' : ''}</p>}
      {p.instruction && <blockquote><span>Asked</span>{p.instruction}</blockquote>}
      {p.rationale && <blockquote className="said"><span>Said before editing</span>{p.rationale}</blockquote>}
      {!p.instruction && !p.rationale && <p className="muted">The transcript has no message before this edit.</p>}
      {p.confidence !== undefined && p.confidence < 1 && <p className="muted">{Math.round(p.confidence * 100)}% of the added lines match this edit; later edits wrote the rest.</p>}
    </div>}
  </div>;
}

function HunkView({ file, hunk, composer, drafts, onCompose, onDraft, onDiscard, onAccept }: { file: LensFile; hunk: LensHunk } & ComposeProps) {
  const [rule, setRule] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const flaggedLines = useMemo(() => {
    const map = new Map<number, LensFlag['severity']>();
    for (const item of hunk.flags) for (const index of item.lines ?? []) if (!map.has(index) || item.severity === 'high') map.set(index, item.severity);
    return map;
  }, [hunk.flags]);
  const shown = expanded ? hunk.lines : hunk.lines.slice(0, HUNK_PREVIEW);
  const hunkDrafts = drafts.filter((draft) => draft.key.startsWith(`${file.path}:`));
  return <div className="lens-hunk" data-hunk tabIndex={-1} aria-label={`${file.path} ${hunk.header}`}>
    <div className="hunk-head">
      <code className="hunk-range">{hunk.header.match(/^@@[^@]*@@/)?.[0] ?? hunk.header}</code>
      <ProvenanceChip hunk={hunk} />
    </div>
    {hunk.flags.map((item) => <FlagCallout key={item.code} flag={item} onAccept={() => onAccept(file.path, item)} />)}
    <table className="hunk-lines">
      <tbody>
        {shown.map((line, index) => {
          const severity = flaggedLines.get(index);
          const number = lineNumber(line);
          const composing = composer?.hunkId === hunk.id && composer.index === index;
          const lineDrafts = hunkDrafts.filter((draft) => draft.line === number && draft.excerpt === line.text);
          return [
            <tr key={index} className={`line-${line.kind} ${severity ? `flagged-${severity}` : ''}`}>
              <td className="num old">{line.oldLine ?? ''}</td>
              <td className="num new">
                <button className="comment-line" onClick={() => { onCompose(composing ? null : { hunkId: hunk.id, index }); setText(''); }} aria-label={`Comment on ${line.kind === 'del' ? 'removed ' : ''}${file.path} line ${number ?? ''}`}>{line.newLine ?? ''}</button>
              </td>
              <td className="mark" aria-hidden="true">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}</td>
              <td className="code"><code>{line.text || ' '}</code></td>
            </tr>,
            ...lineDrafts.map((draft) => <tr key={draft.key} className="draft-row"><td colSpan={4}><div className="draft"><span>{draft.text}</span><button onClick={() => onDiscard(draft.key)} aria-label="Remove comment">×</button></div></td></tr>),
            composing && <tr key={`c${index}`} className="composer-row"><td colSpan={4}>
              <form className="line-composer" onSubmit={(event) => { event.preventDefault(); if (text.trim()) onDraft({ path: file.path, ...(number ? { line: number } : {}), excerpt: line.text, text: text.trim(), ...(rule ? { rule: true } : {}) }); setRule(false); }}>
                <label className="visually-hidden" htmlFor={`compose-${hunk.id}-${index}`}>Comment for the agent</label>
                <textarea id={`compose-${hunk.id}-${index}`} autoFocus rows={2} value={text} onChange={(event) => setText(event.target.value)} placeholder="Tell the agent what to change here…" />
                <div><label className="rule-toggle"><input type="checkbox" checked={rule} onChange={(event) => setRule(event.target.checked)} />Make this a house rule for every agent</label><Button variant="secondary" size="small" onClick={() => onCompose(null)}>Cancel</Button><Button variant="primary" size="small" type="submit" disabled={!text.trim()}>Add comment</Button></div>
              </form>
            </td></tr>,
          ];
        })}
      </tbody>
    </table>
    {hunk.lines.length > HUNK_PREVIEW && !expanded && <button className="more-lines" onClick={() => setExpanded(true)}>Show {hunk.lines.length - HUNK_PREVIEW} more lines</button>}
    {hunk.truncated && <p className="muted truncated">Long hunk cut here; the Diff tab has every line.</p>}
  </div>;
}
