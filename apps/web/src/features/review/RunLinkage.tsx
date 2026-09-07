import { useEffect, useState } from 'react';
import type { WorkUnitView } from '@review-workspace/schema';
import { ConductorUnavailableError, type WorktreeLinkage } from '../../api';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';

/** Bounded identifiers for display, never full vendor session ids. */
function bounded(id: string): string {
  return id.length <= 14 ? id : `${id.slice(0, 14)}…`;
}

/**
 * The Drive-to-Verify linkage shown on every review: which run and session
 * produced this work unit, the commit/base it was reviewed against, and the
 * exact diff fingerprint that bound the review and its trusted checks.
 */
export function RunLinkage({ view, onChanged }: { view: WorkUnitView; onChanged?: () => void }) {
  const api = useApi();
  const [link, setLink] = useState<WorktreeLinkage | undefined>();
  const [correctionError, setCorrectionError] = useState('');
  const change = view.change;

  useEffect(() => {
    let cancelled = false;
    api.conductorLinkage()
      .then((links) => { if (!cancelled) setLink(links.find((entry) => entry.workUnitId === view.workUnit.id)); })
      .catch((reason: unknown) => { if (!(reason instanceof ConductorUnavailableError)) setCorrectionError(''); });
    return () => { cancelled = true; };
  }, [api, view.workUnit.id]);

  async function requestCorrection() {
    const summary = window.prompt('What should the agent correct?');
    if (summary === null || summary.trim() === '') return;
    if (link === undefined || link.runId === '') {
      setCorrectionError('This work unit is not linked to a run, so a correction cannot be dispatched to its originating agent.');
      return;
    }
    setCorrectionError('');
    try {
      await api.conductorCorrection({ parentRunId: link.runId, worktreePath: view.workUnit.worktreePath, summary: summary.trim() });
      onChanged?.();
    } catch (reason) {
      setCorrectionError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const rows: Array<{ label: string; value: string }> = [
    ...(link !== undefined ? [{ label: 'Run', value: bounded(link.runId) }] : []),
    ...(link?.sessionId ? [{ label: 'Session', value: bounded(link.sessionId) }] : []),
    { label: 'Worktree', value: view.workUnit.worktreePath },
    { label: 'Commit', value: change ? `${change.headCommit} vs ${change.baseCommit}` : '—' },
    ...(change?.fingerprint ? [{ label: 'Diff fingerprint', value: bounded(change.fingerprint) }] : []),
  ];

  return (
    <section className="panel linkage-panel">
      <div className="panel-title">
        <span>Origin and evidence</span>
        {link !== undefined && <span className="muted-copy">produced by run {bounded(link.runId)}</span>}
      </div>
      <dl className="linkage-list">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd><code>{row.value}</code></dd>
          </div>
        ))}
      </dl>
      {link !== undefined && (
        <div className="linkage-actions">
          <Button variant="secondary" size="small" onClick={() => void requestCorrection()}>Request correction</Button>
          <span className="muted-copy">A failed review finding becomes an explicit correction run on this worktree.</span>
        </div>
      )}
      {correctionError !== '' && <div className="form-error" role="alert">{correctionError}</div>}
    </section>
  );
}
