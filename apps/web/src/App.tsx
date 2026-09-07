import { useEffect, useMemo, useState } from 'react';
import { WORKSPACE_SCHEMA_VERSION, type WorkspaceSnapshot } from '@review-workspace/schema';
import { api, type ApiLike } from './api';
import { ApiContext } from './components/ApiContext';
import { Button } from './components/Button';
import { Placeholder } from './components/EmptyState';
import { GlobalError } from './components/ErrorBanner';
import { Icon } from './components/Icon';
import { IconButton } from './components/IconButton';
import { CommandCenter } from './features/command-center/CommandCenter';
import { Detail } from './features/review/Detail';
import { RegistrationForm } from './features/registration/RegistrationForm';
import { ProjectRail } from './features/projects/ProjectRail';
import { WorktreeTable } from './features/projects/WorktreeTable';
import { ARCHIVED_LANE, ATTENTION_LANE, buildProjects, matchesQuery, needsAttention } from './features/projects/projectModel';

const EMPTY: WorkspaceSnapshot = { schemaVersion: WORKSPACE_SCHEMA_VERSION, seq: 0, generatedAt: new Date(0).toISOString(), workUnits: [] };

export function App({ api: client = api }: { api?: ApiLike }) {
  const [snapshot, setSnapshot] = useState(EMPTY);
  const [archivedSnapshot, setArchivedSnapshot] = useState(EMPTY);
  const [laneId, setLaneId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [connected, setConnected] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<'review' | 'command'>('review');

  const projects = useMemo(() => buildProjects(snapshot.workUnits), [snapshot]);
  const attention = useMemo(() => snapshot.workUnits.filter(needsAttention), [snapshot]);

  // The rail opens on the repository with the most worktrees until one is picked.
  const activeLane = laneId || projects[0]?.id || ATTENTION_LANE;
  const project = projects.find((candidate) => candidate.id === activeLane);
  const archivedLane = activeLane === ARCHIVED_LANE;

  const laneViews = useMemo(() => {
    const views = archivedLane
      ? archivedSnapshot.workUnits
      : activeLane === ATTENTION_LANE ? attention : project?.worktrees ?? [];
    return views.filter((view) => matchesQuery(view, query));
  }, [activeLane, archivedLane, archivedSnapshot, attention, project, query]);

  const laneTitle = archivedLane ? 'Archived'
    : activeLane === ATTENTION_LANE ? 'Needs attention'
      : project?.name ?? '';
  const laneSubtitle = archivedLane ? 'Retained and never deleted. Restore to resume observing.'
    : activeLane === ATTENTION_LANE ? 'Across every project'
      : project?.root ?? '';

  const allViews = useMemo(
    () => [...snapshot.workUnits, ...archivedSnapshot.workUnits],
    [snapshot, archivedSnapshot],
  );
  const selected = selectedId ? allViews.find((candidate) => candidate.workUnit.id === selectedId) : undefined;

  async function refresh() {
    try {
      setSnapshot(await client.workspace());
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoaded(true);
    }
  }

  async function refreshArchived() {
    try { setArchivedSnapshot(await client.archived()); } catch { /* the archived view degrades to empty */ }
  }

  useEffect(() => {
    void refresh();
    void refreshArchived();
    return client.events((event) => setSnapshot(event.snapshot), setConnected);
  }, [client]);

  async function archiveById(id: string) {
    await client.archive(id);
    if (id === selectedId) setSelectedId('');
    await Promise.all([refresh(), refreshArchived()]);
  }

  async function unarchiveById(id: string) {
    await client.unarchive(id);
    await Promise.all([refresh(), refreshArchived()]);
  }

  async function archiveManyIds(ids: string[]) {
    await client.archiveMany(ids);
    if (ids.includes(selectedId)) setSelectedId('');
    await Promise.all([refresh(), refreshArchived()]);
  }

  async function unregisterSelected() {
    if (!selected) return;
    await client.unregister(selected.workUnit.id);
    setSelectedId('');
    await Promise.all([refresh(), refreshArchived()]);
  }

  return (
    <ApiContext.Provider value={client}>
      <div className="app-shell">
        <header className="topbar">
          <div className="brand"><span className="brand-mark">R</span><div><strong>Review Workspace</strong><span>Repo channel</span></div></div>
          <div className="topbar-actions">
            <input
              className="workspace-search"
              type="search"
              value={query}
              placeholder="Search branch, agent, file"
              aria-label="Search worktrees"
              onChange={(event) => setQuery(event.target.value)}
            />
            <span className={`connection ${connected ? 'online' : ''}`}><i />{connected ? 'Live' : 'Reconnecting'}</span>
            <IconButton onClick={() => void refresh()} title="Refresh"><Icon name="refresh" /></IconButton>
            <Button
              variant="secondary"
              aria-pressed={view === 'command'}
              onClick={() => setView(view === 'command' ? 'review' : 'command')}
            >
              <Icon name="agent" />{view === 'command' ? 'Back to review' : 'Cockpit'}
            </Button>
            <Button variant="primary" onClick={() => setShowRegister(true)}><Icon name="plus" />Observe worktree</Button>
          </div>
        </header>
        {error && <GlobalError>{error}</GlobalError>}
        {view === 'command' ? (
          <CommandCenter snapshot={snapshot} />
        ) : (
        <div className="workspace-layout project-first">
          <ProjectRail
            projects={projects}
            attentionCount={attention.length}
            archivedCount={archivedSnapshot.workUnits.length}
            loading={!loaded}
            selectedId={activeLane}
            onSelect={(id) => { setLaneId(id); setSelectedId(''); }}
            onRegister={() => setShowRegister(true)}
          />
          {selected ? (
            <Detail
              view={selected}
              onBack={() => setSelectedId('')}
              onRefresh={refresh}
              onUnregister={unregisterSelected}
              onArchive={() => void archiveById(selected.workUnit.id)}
              onUnarchive={() => void unarchiveById(selected.workUnit.id)}
            />
          ) : projects.length === 0 && !archivedLane ? (
            <Placeholder
              title="Review work, not chat logs."
              copy="Register a worktree to see which agents are working and what each branch still needs."
              action={{ label: 'Observe first worktree', onClick: () => setShowRegister(true) }}
            />
          ) : (
            <WorktreeTable
              title={laneTitle}
              subtitle={laneSubtitle}
              views={laneViews}
              selectedId={selectedId}
              archived={archivedLane}
              onSelect={setSelectedId}
              onArchive={(id) => void archiveById(id)}
              onUnarchive={(id) => void unarchiveById(id)}
              onArchiveMany={(ids) => void archiveManyIds(ids)}
            />
          )}
        </div>
        )}
        {showRegister && <RegistrationForm onClose={() => setShowRegister(false)} onSaved={refresh} />}
      </div>
    </ApiContext.Provider>
  );
}
