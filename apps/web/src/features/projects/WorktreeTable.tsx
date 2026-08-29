import { useState } from 'react';
import type { WorkUnitView } from '@review-workspace/schema';
import { relativeTime } from '../../components/RelativeTime';
import { ACTIVITY_COPY } from '../activity/AgentPill';
import { summarizeNeed } from './projectModel';
import './projects.css';

/**
 * Registration defaults the task to `Observe <folder>`, which restates the
 * branch column and adds a line of noise to every row. A task the operator
 * actually wrote is worth showing; the default is not.
 */
function describedTask(view: WorkUnitView): string | null {
  const unit = view.workUnit;
  const folder = unit.worktreePath.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
  return unit.task === `Observe ${folder}` ? null : unit.task;
}

/**
 * What the agent says it is doing, when a local model has summarised the
 * transcript. It outranks the registration task, which is a label the operator
 * typed once; the summary describes the work as it stands now.
 */
function WorkLine({ view }: { view: WorkUnitView }) {
  const summary = view.agentActivity.summary;
  if (summary) {
    return (
      <span className="branch-summary" title={`Summarised locally by ${summary.model}. Advisory — it reports what the agent said, not what changed.`}>
        {summary.text}
      </span>
    );
  }
  const task = describedTask(view);
  return task ? <span className="branch-task">{task}</span> : null;
}

function agentName(view: WorkUnitView): string {
  const unit = view.workUnit;
  const observed = [...new Set(view.agentActivity.sessions.map((session) => session.agentLabel))];
  return unit.agentDisplayName || observed[0] || unit.agentLabel || '—';
}

/**
 * What an agent is doing, stated only as far as the evidence goes.
 *
 * A transcript records turn boundaries, not intent or completion, so there is no
 * honest percentage to show here. `working` means a turn is open and the agent
 * is still writing; `idle` means its last turn ended, which is not a claim that
 * the work is finished or correct.
 */
function ActivityCell({ view }: { view: WorkUnitView }) {
  const activity = view.agentActivity;
  const when = activity.lastActivityAt ? relativeTime(activity.lastActivityAt) : null;
  return (
    <div className={`activity-cell activity-${activity.state}`}>
      <span className="agent-dot" />
      <span className="activity-state">{ACTIVITY_COPY[activity.state]}</span>
      {when && <span className="activity-when">{when}</span>}
    </div>
  );
}

function ChangeCell({ view }: { view: WorkUnitView }) {
  const change = view.change;
  if (!change) return <span className="muted-copy">—</span>;
  if (change.files.length === 0) return <span className="muted-copy">No changes</span>;
  return (
    <div className="change-cell">
      <span className="change-files">{change.files.length} file{change.files.length === 1 ? '' : 's'}</span>
      <span className="change-lines"><b>+{change.additions}</b><i>−{change.deletions}</i></span>
    </div>
  );
}

/** Distance from the base branch: the one progress signal Git can actually back. */
function BaseCell({ view }: { view: WorkUnitView }) {
  const change = view.change;
  if (!change) return <span className="muted-copy">—</span>;
  return (
    <div className="base-cell" title={`Against ${view.workUnit.baseRef}`}>
      <span className={change.ahead > 0 ? 'ahead' : 'muted-copy'}>↑{change.ahead}</span>
      <span className={change.behind > 0 ? 'behind' : 'muted-copy'}>↓{change.behind}</span>
    </div>
  );
}

export function WorktreeTable({
  title, subtitle, views, selectedId, archived, onSelect, onArchive, onUnarchive, onArchiveMany,
}: {
  title: string;
  subtitle: string;
  views: readonly WorkUnitView[];
  selectedId: string;
  /** The archived lane offers restore instead of archive. */
  archived?: boolean;
  onSelect: (id: string) => void;
  onArchive: (id: string) => void;
  onUnarchive: (id: string) => void;
  onArchiveMany: (ids: string[]) => void;
}) {
  const [checked, setChecked] = useState<readonly string[]>([]);
  const visible = new Set(views.map((view) => view.workUnit.id));
  const selection = checked.filter((id) => visible.has(id));

  const toggle = (id: string) => {
    setChecked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  return (
    <section className="worktree-pane">
      <header className="worktree-header">
        <div>
          <h1>{title}</h1>
          <p className="worktree-subtitle">{subtitle}</p>
        </div>
        <div className="worktree-header-actions">
          {selection.length > 0 && !archived && (
            <button
              type="button"
              className="bulk-archive"
              onClick={() => { onArchiveMany(selection); setChecked([]); }}
            >
              Archive selected ({selection.length})
            </button>
          )}
          <span className="worktree-count">{views.length} worktree{views.length === 1 ? '' : 's'}</span>
        </div>
      </header>

      {views.length === 0 ? (
        <p className="worktree-empty">Nothing to show here.</p>
      ) : (
        <table className="worktree-table">
          <thead>
            <tr>
              {!archived && <th scope="col" className="select-column"><span className="sr-only">Select</span></th>}
              <th scope="col">Branch</th>
              <th scope="col">Agent</th>
              <th scope="col">Activity</th>
              <th scope="col">Changes</th>
              <th scope="col" title="Commits ahead of and behind the base branch">Base</th>
              <th scope="col">Needs</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {views.map((view) => {
              const unit = view.workUnit;
              const need = summarizeNeed(view);
              return (
                <tr
                  key={unit.id}
                  className={selectedId === unit.id ? 'selected' : ''}
                  aria-selected={selectedId === unit.id}
                >
                  {!archived && (
                    <td className="select-column">
                      <input
                        type="checkbox"
                        aria-label={`Select ${unit.task}`}
                        checked={checked.includes(unit.id)}
                        onChange={() => toggle(unit.id)}
                      />
                    </td>
                  )}
                  <th scope="row">
                    <button type="button" className="branch-button" onClick={() => onSelect(unit.id)} title={unit.worktreePath}>
                      {unit.branch}
                    </button>
                    <WorkLine view={view} />
                  </th>
                  <td className="agent-name">{agentName(view)}</td>
                  <td><ActivityCell view={view} /></td>
                  <td><ChangeCell view={view} /></td>
                  <td><BaseCell view={view} /></td>
                  <td>
                    {need.need
                      ? <span className={`need need-${need.tone}`}>{need.need}</span>
                      : <span className="muted-copy">Nothing</span>}
                  </td>
                  <td className="row-actions">
                    {archived
                      ? <button type="button" className="row-action" aria-label={`Restore ${unit.task}`} onClick={() => onUnarchive(unit.id)}>Restore</button>
                      : <button type="button" className="row-action" aria-label={`Archive ${unit.task}`} onClick={() => onArchive(unit.id)}>Archive</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
