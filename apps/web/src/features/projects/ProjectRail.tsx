import { ARCHIVED_LANE, ATTENTION_LANE, type Project } from './projectModel';
import { Icon } from '../../components/Icon';
import './projects.css';

/**
 * The primary navigation: repositories, not a flat queue of work units.
 * Attention remains reachable as the first lane so urgency is never more than
 * one click away, but it is no longer what the operator lands on.
 */
export function ProjectRail({
  projects, attentionCount, archivedCount, loading, selectedId, onSelect, onRegister,
}: {
  projects: readonly Project[];
  attentionCount: number;
  archivedCount: number;
  loading: boolean;
  selectedId: string;
  onSelect: (id: string) => void;
  onRegister: () => void;
}) {
  return (
    <nav className="project-rail" aria-label="Projects">
      <div className="rail-heading">
        <p className="eyebrow">Workspace</p>
        <h2>Projects</h2>
        {loading && <span className="rail-loading">Loading</span>}
      </div>

      <button
        type="button"
        className={`rail-row rail-attention ${selectedId === ATTENTION_LANE ? 'selected' : ''}`}
        aria-current={selectedId === ATTENTION_LANE ? 'true' : undefined}
        onClick={() => onSelect(ATTENTION_LANE)}
      >
        <Icon name="warning" />
        <span className="rail-name">Needs attention</span>
        {attentionCount > 0 && <span className="rail-count rail-count-alert">{attentionCount}</span>}
      </button>

      <div className="rail-divider" role="presentation" />

      <ul className="rail-list">
        {projects.map((project) => (
          <li key={project.id}>
            <button
              type="button"
              className={`rail-row ${selectedId === project.id ? 'selected' : ''}`}
              aria-current={selectedId === project.id ? 'true' : undefined}
              onClick={() => onSelect(project.id)}
              title={project.root}
            >
              <span className="rail-name">{project.name}</span>
              <span className="rail-meta">
                {project.working > 0 && (
                  <span className="rail-working" title={`${project.working} agent${project.working === 1 ? '' : 's'} working now`}>
                    <span className="agent-dot" />
                  </span>
                )}
                <span className="rail-count">{project.worktrees.length}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {projects.length === 0 && !loading && (
        <p className="rail-empty">No worktrees are registered yet.</p>
      )}

      <div className="rail-divider" role="presentation" />

      <button
        type="button"
        className={`rail-row ${selectedId === ARCHIVED_LANE ? 'selected' : ''}`}
        aria-current={selectedId === ARCHIVED_LANE ? 'true' : undefined}
        onClick={() => onSelect(ARCHIVED_LANE)}
      >
        <Icon name="archive" />
        <span className="rail-name">Archived</span>
        <span className="rail-count">{archivedCount}</span>
      </button>

      <button type="button" className="rail-add" onClick={onRegister}>
        <Icon name="plus" />Observe worktree
      </button>
    </nav>
  );
}
