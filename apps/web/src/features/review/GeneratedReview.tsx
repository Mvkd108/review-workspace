import type { WorkUnitView } from '@review-workspace/schema';
import { Icon } from '../../components/Icon';
import { StatusPill } from '../../components/Pill';
import { readinessNextAction } from '../gates/gateStatus';
import { AgentPill } from '../activity/AgentPill';
import { GateStatusPill } from '../gates/GateStatusPill';
import { gateStatus } from '../gates/gateStatus';
import { ReviewSummary } from './ReviewSummary';
import { generateReviewView } from './generateView';
import { isRenderable, type ReviewBlock } from './viewSchema';
import './generated.css';

/**
 * Renders a generated review surface.
 *
 * Every block draws from data this component fetched itself; the description
 * only says which blocks appear and in what order. A generator can therefore be
 * wrong about emphasis, which costs a worse-ordered page, and cannot be wrong
 * about facts.
 */

/** Changed files rolled up by top-level area, for a change too large to read. */
function ChangeShape({ view }: { view: WorkUnitView }) {
  const files = view.change?.files ?? [];
  const areas = new Map<string, { files: number; additions: number; deletions: number }>();
  for (const file of files) {
    const area = file.path.split('/')[0] ?? file.path;
    const entry = areas.get(area) ?? { files: 0, additions: 0, deletions: 0 };
    entry.files += 1;
    entry.additions += file.additions;
    entry.deletions += file.deletions;
    areas.set(area, entry);
  }
  const ranked = [...areas.entries()].sort((a, b) => b[1].files - a[1].files).slice(0, 8);

  return (
    <article className="panel">
      <div className="panel-title">
        <span><Icon name="file" />Where the change lands</span>
        <span className="muted-copy">{files.length} files across {areas.size} area{areas.size === 1 ? '' : 's'}</span>
      </div>
      <table className="shape-table">
        <thead><tr><th scope="col">Area</th><th scope="col">Files</th><th scope="col">Lines</th></tr></thead>
        <tbody>
          {ranked.map(([area, entry]) => (
            <tr key={area}>
              <th scope="row">{area}</th>
              <td>{entry.files}</td>
              <td className="shape-lines"><b>+{entry.additions}</b><i>−{entry.deletions}</i></td>
            </tr>
          ))}
        </tbody>
      </table>
      {areas.size > ranked.length && <p className="muted-copy shape-more">{areas.size - ranked.length} further areas not shown.</p>}
    </article>
  );
}

function ReadDiff({ view, fileCount }: { view: WorkUnitView; fileCount: number }) {
  const files = view.change?.files ?? [];
  return (
    <article className="panel">
      <div className="panel-title"><span><Icon name="file" />Small enough to read</span><span className="muted-copy">{fileCount} file{fileCount === 1 ? '' : 's'}</span></div>
      <ul className="read-list">
        {files.slice(0, 8).map((file) => (
          <li key={file.path}>
            <span className={`file-status status-${file.status}`}>{file.status[0]?.toUpperCase()}</span>
            <span className="file-path">{file.path}</span>
            <span className="diff-stat"><b>+{file.additions}</b><i>-{file.deletions}</i></span>
          </li>
        ))}
      </ul>
      <p className="muted-copy">Open the Diff tab to read them.</p>
    </article>
  );
}

function Block({ block, view }: { block: ReviewBlock; view: WorkUnitView }) {
  switch (block.kind) {
    case 'reasons':
      return (
        <article className="panel attention-panel">
          <div className="panel-title"><span><Icon name="warning" />Why it needs attention</span><span className={`risk-label risk-${view.risk.level}`}>{view.risk.level}</span></div>
          {view.risk.reasons.length
            ? <ul className="reason-list">{view.risk.reasons.map((item) => <li key={item.code}><strong>{item.label}</strong><span>{item.detail}</span></li>)}</ul>
            : <div className="positive"><Icon name="check" /><span>No elevated risk reasons detected.</span></div>}
        </article>
      );
    case 'readiness': {
      const next = readinessNextAction(view);
      return (
        <article className="panel readiness-panel">
          <div className="panel-title"><span><Icon name={view.mergeReadiness.status === 'ready' ? 'check' : 'branch'} />Merge readiness</span><StatusPill status={view.mergeReadiness.status} /></div>
          <ul className="plain-list">{view.mergeReadiness.reasons.map((item) => <li key={item}>{item}</li>)}</ul>
          {next && <div className="readiness-next"><Icon name="warning" /><span>Next: {next}</span></div>}
        </article>
      );
    }
    case 'changeShape':
      return <ChangeShape view={view} />;
    case 'readDiff':
      return <ReadDiff view={view} fileCount={block.fileCount} />;
    case 'checks':
      return (
        <article className="panel">
          <div className="panel-title"><span><Icon name="gate" />Trusted checks</span></div>
          <ul className="check-list">
            {view.gateDefinitions.map((gate) => (
              <li key={gate.id}>
                <strong>{gate.name}</strong>
                <GateStatusPill state={gateStatus(view, gate.id).state} />
              </li>
            ))}
          </ul>
        </article>
      );
    case 'agent':
      return (
        <article className="panel">
          <div className="panel-title"><span><Icon name="agent" />Agent activity</span><AgentPill activity={view.agentActivity} /></div>
          <p className="muted-copy">Advisory. A transcript reports what an agent said it did; only Git says what changed.</p>
        </article>
      );
    case 'note':
      return (
        <article className={`generated-note note-${block.tone}`}>
          <Icon name={block.tone === 'warn' ? 'warning' : 'check'} />
          <span>{block.text}</span>
        </article>
      );
  }
}

export function GeneratedReview({ view }: { view: WorkUnitView }) {
  const description = generateReviewView(view);

  // Validated rather than trusted. A description this renderer does not
  // understand falls back to the hand-built surface, so a generator bug costs a
  // less-tailored page and never a blank one.
  if (!isRenderable(description)) return <ReviewSummary view={view} />;

  const primary = description.blocks.filter((block) => block.emphasis === 'primary');
  const secondary = description.blocks.filter((block) => block.emphasis === 'secondary');

  return (
    <div className="generated-review">
      {primary.map((block, index) => <Block key={`${block.kind}-${index}`} block={block} view={view} />)}
      {secondary.length > 0 && (
        <div className="generated-secondary">
          {secondary.map((block, index) => <Block key={`${block.kind}-${index}`} block={block} view={view} />)}
        </div>
      )}
      {/* The arrangement rationale is a generator detail, not operator surface:
          hidden by default so normal mode never exposes internal reasoning. */}
      <details className="generated-rationale">
        <summary>Why this order</summary>
        {description.rationale}
      </details>
    </div>
  );
}
