import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WORKSPACE_SCHEMA_VERSION, type BoardEvent, type Preferences, type Session, type ViewSpec, type WorkspaceSnapshot } from '@review-workspace/schema';
import { SignInRequired, api, type ApiLike } from './api';
import { ApiContext } from './components/ApiContext';
import { Button } from './components/Button';
import { Placeholder } from './components/EmptyState';
import { GlobalError } from './components/ErrorBanner';
import { Icon } from './components/Icon';
import { IconButton } from './components/IconButton';
import { Dialog } from './components/Dialog';
import { BrandMark, useLiveFavicon } from './brand/BrandMark';
import { ViewCanvas } from './features/views/ViewCanvas';
import { AppearanceForm, HousekeepingPanel, ViewStudio } from './features/views/ViewStudio';
import { Detail } from './features/review/Detail';
import { MissionControl } from './features/mission/MissionControl';
import { SignIn, TeamDialog } from './features/team/Team';
import { RegistrationForm } from './features/registration/RegistrationForm';
import { QueuePane } from './features/workspace-queue/QueuePane';
import type { QueueView } from './features/workspace-queue/queueMeta';

/** Mission control, the review queue, the new-view studio, or one of the person's views. */
type Mode = 'mission' | 'review' | 'new-view' | `view:${string}`;
const MODE_KEY = 'review-workspace.mode';

function storedMode(): Mode | null {
  try {
    const value = window.localStorage.getItem(MODE_KEY);
    return value === 'mission' || value === 'review' || value?.startsWith('view:') ? value as Mode : null;
  } catch {
    return null;
  }
}

const DEFAULT_PREFERENCES: Preferences = { theme: 'system', density: 'comfortable', accent: 'forest', home: 'mission' };

/** Put a person's appearance on the document: theme, accent, density. */
function applyPreferences(preferences: Preferences) {
  const root = document.documentElement;
  const systemDark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = preferences.theme === 'system' ? (systemDark ? 'dark' : 'light') : preferences.theme;
  root.dataset.accent = preferences.accent;
  root.dataset.density = preferences.density;
}

function homeMode(home: string): Mode {
  return home === 'mission' || home === 'review' ? home : `view:${home}`;
}

const EMPTY: WorkspaceSnapshot = { schemaVersion: WORKSPACE_SCHEMA_VERSION, seq: 0, generatedAt: new Date(0).toISOString(), workUnits: [] };

export function App({ api: client = api }: { api?: ApiLike }) {
  const [snapshot, setSnapshot] = useState(EMPTY);
  const [archivedSnapshot, setArchivedSnapshot] = useState(EMPTY);
  const [selectedId, setSelectedId] = useState('');
  const [connected, setConnected] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [view, setView] = useState<QueueView>('attention');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [mode, setModeState] = useState<Mode>(() => storedMode() ?? 'review');
  const [needsYou, setNeedsYou] = useState(0);
  const [agentsWorking, setAgentsWorking] = useState(0);
  const [showTeam, setShowTeam] = useState(false);
  const [views, setViews] = useState<ViewSpec[]>([]);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [showAppearance, setShowAppearance] = useState(false);
  const [boardTick, setBoardTick] = useState(0);
  const boardListeners = useRef(new Set<(event: BoardEvent) => void>());
  const subscribeBoard = useCallback((listener: (event: BoardEvent) => void) => {
    boardListeners.current.add(listener);
    return () => { boardListeners.current.delete(listener); };
  }, []);
  const setMode = (next: Mode) => {
    setModeState(next);
    try { window.localStorage.setItem(MODE_KEY, next); } catch { /* per-viewer convenience only */ }
  };
  const fail = (reason: unknown) => {
    if (reason instanceof SignInRequired) setNeedsSignIn(true);
    else setError(reason instanceof Error ? reason.message : String(reason));
  };
  const loadViews = useCallback(async (chooseHome: boolean) => {
    try {
      const [nextViews, nextPreferences] = await Promise.all([client.views(), client.preferences()]);
      setViews(nextViews);
      setPreferences(nextPreferences);
      // The person's chosen home wins on first load unless they navigated somewhere themselves before.
      if (chooseHome && storedMode() === null && nextPreferences.home !== 'mission') {
        const home = homeMode(nextPreferences.home);
        if (!home.startsWith('view:') || nextViews.some((view) => `view:${view.id}` === home)) setModeState(home);
      }
    } catch { /* views are optional; the fixed sections still work */ }
  }, [client]);
  useLiveFavicon(agentsWorking, needsYou, preferences.accent, preferences.theme === 'system' ? (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : preferences.theme);
  useEffect(() => {
    applyPreferences(preferences);
    if (preferences.theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => applyPreferences(preferences);
    query.addEventListener?.('change', follow);
    return () => query.removeEventListener?.('change', follow);
  }, [preferences]);

  const loadProjects = useCallback(async (chooseMode: boolean) => {
    try {
      const projects = await client.projects();
      setNeedsYou(projects.reduce((sum, item) => sum + item.counts.needsYou, 0));
      setAgentsWorking(projects.reduce((sum, item) => sum + item.counts.runningAgents, 0));
      // Someone who has projects lands on mission control unless they chose otherwise.
      if (chooseMode && projects.length > 0 && storedMode() === null) setModeState('mission');
    } catch (reason) {
      if (reason instanceof SignInRequired) setNeedsSignIn(true);
    }
  }, [client]);

  const allViews = useMemo(() => [...snapshot.workUnits, ...archivedSnapshot.workUnits], [snapshot, archivedSnapshot]);
  const selected = useMemo(
    () => allViews.find((candidate) => candidate.workUnit.id === selectedId) ?? snapshot.workUnits[0],
    [allViews, snapshot, selectedId],
  );

  async function refresh() {
    try {
      const next = await client.workspace();
      setSnapshot(next);
      if (!selectedId && next.workUnits[0]) setSelectedId(next.workUnits[0].workUnit.id);
      setError('');
    } catch (reason) { fail(reason); }
  }

  async function refreshArchived() {
    try { setArchivedSnapshot(await client.archived()); } catch { /* the archived view degrades to empty */ }
  }

  useEffect(() => {
    if (needsSignIn) return;
    void client.session().then(setSession, fail);
    void refresh();
    void refreshArchived();
    void loadProjects(true);
    void loadViews(true);
    return client.events(
      (event) => { setSnapshot(event.snapshot); setSelectedId((current) => current || event.snapshot.workUnits[0]?.workUnit.id || ''); },
      setConnected,
      (event) => {
        if (event.type === 'views.changed') { void loadViews(false); return; }
        void loadProjects(false);
        setBoardTick((value) => value + 1);
        for (const listener of boardListeners.current) listener(event);
      },
    );
  }, [client, needsSignIn]); // eslint-disable-line react-hooks/exhaustive-deps

  const currentView = mode.startsWith('view:') ? views.find((view) => `view:${view.id}` === mode) : undefined;
  const viewChanged = (view: ViewSpec | null) => {
    if (!view) {
      setViews((current) => current.filter((item) => `view:${item.id}` !== mode));
      setMode('mission');
      return;
    }
    setViews((current) => (current.some((item) => item.id === view.id) ? current.map((item) => (item.id === view.id ? view : item)) : [...current, view]));
    setMode(`view:${view.id}`);
    void loadViews(false);
  };

  const openWorkUnit = (id: string) => {
    setSelectedId(id);
    setMode('review');
  };

  if (needsSignIn) {
    return <ApiContext.Provider value={client}><SignIn onSignedIn={() => { setError(''); setNeedsSignIn(false); }} /></ApiContext.Provider>;
  }

  async function archiveById(id: string) {
    await client.archive(id);
    await Promise.all([refresh(), refreshArchived()]);
  }

  async function unarchiveById(id: string) {
    await client.unarchive(id);
    await Promise.all([refresh(), refreshArchived()]);
  }

  async function archiveMany(ids: string[]) {
    await client.archiveMany(ids);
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
          <div className="topbar-left">
            <div className="brand"><BrandMark agents={agentsWorking} needsYou={needsYou} /><div><strong>Review Workspace</strong><span>Agents &amp; review</span></div></div>
            <nav className="nav-tabs" aria-label="Sections">
              <button className={mode === 'mission' ? 'active' : ''} aria-current={mode === 'mission' ? 'page' : undefined} onClick={() => setMode('mission')}>
                Mission control{needsYou > 0 && <span className="nav-badge" aria-label={`${needsYou} need you`}>{needsYou}</span>}
              </button>
              <button className={mode === 'review' ? 'active' : ''} aria-current={mode === 'review' ? 'page' : undefined} onClick={() => setMode('review')}>Review queue</button>
              {views.map((view) => {
                const key: Mode = `view:${view.id}`;
                const theirs = session && !session.local && session.user.id !== view.ownerId;
                return <button key={view.id} className={`view-tab ${mode === key ? 'active' : ''}`} aria-current={mode === key ? 'page' : undefined} onClick={() => setMode(key)} title={theirs ? `Shared by ${view.ownerName}` : view.name}>
                  <span>{view.name}</span>{theirs && <span className="shared-mark" aria-label={`shared by ${view.ownerName}`}>· {view.ownerName}</span>}
                </button>;
              })}
              <button className={`new-view ${mode === 'new-view' ? 'active' : ''}`} aria-current={mode === 'new-view' ? 'page' : undefined} onClick={() => setMode('new-view')}><Icon name="plus" />New view</button>
            </nav>
          </div>
          <div className="topbar-actions">
            {session && !session.local && <span className="who">Signed in as {session.user.name}</span>}
            <Button variant="secondary" size="small" onClick={() => setShowAppearance(true)}>Settings</Button>
            {session?.user.role === 'owner' && <Button variant="secondary" size="small" onClick={() => setShowTeam(true)}>Team</Button>}
            {session && !session.local && <Button variant="secondary" size="small" onClick={() => void client.signOut().then(() => setNeedsSignIn(true))}>Sign out</Button>}
            <span className={`connection ${connected ? 'online' : ''}`}><i />{connected ? 'Live' : 'Reconnecting'}</span>
            <IconButton onClick={() => void refresh()} title="Refresh"><Icon name="refresh" /></IconButton>
            <Button variant="primary" onClick={() => setShowRegister(true)}><Icon name="plus" />Observe worktree</Button>
          </div>
        </header>
        {error && <GlobalError>{error}</GlobalError>}
        {mode === 'new-view' && <ViewStudio onCreated={viewChanged} />}
        {mode.startsWith('view:') && (currentView
          ? <ViewCanvas key={currentView.id} view={currentView} session={session} workUnits={snapshot.workUnits} refreshKey={boardTick} subscribe={subscribeBoard} onOpenWorkUnit={openWorkUnit} onChanged={viewChanged} />
          : <Placeholder title="This view is gone." copy="It was deleted or is no longer shared. Pick another view, or make a new one." />)}
        {mode === 'mission' && <MissionControl subscribe={subscribeBoard} onOpenWorkUnit={openWorkUnit} />}
        {mode === 'review' && <div className="workspace-layout">
          <QueuePane
            snapshot={snapshot}
            archived={archivedSnapshot}
            view={view}
            onViewChange={setView}
            query={query}
            onQueryChange={setQuery}
            selectedId={selected?.workUnit.id ?? ''}
            onSelect={setSelectedId}
            onRegister={() => setShowRegister(true)}
            onArchive={archiveById}
            onUnarchive={unarchiveById}
            onArchiveMany={archiveMany}
          />
          {selected
            ? <Detail view={selected} onRefresh={refresh} onUnregister={unregisterSelected} onArchive={() => void archiveById(selected.workUnit.id)} onUnarchive={() => void unarchiveById(selected.workUnit.id)} />
            : <Placeholder title="Review work, not chat logs." copy="Register a worktree to rank its changes by concrete evidence." />}
        </div>}
        {showRegister && <RegistrationForm onClose={() => setShowRegister(false)} onSaved={refresh} />}
        {showTeam && <TeamDialog onClose={() => setShowTeam(false)} />}
        {showAppearance && <Dialog onClose={() => setShowAppearance(false)} labelledBy="settings-title">
          <h2 id="settings-title" className="dialog-title">Settings</h2>
          <section aria-labelledby="appearance-title" className="settings-section">
            <h3 id="appearance-title">Appearance</h3>
            <AppearanceForm preferences={preferences} views={views} onSaved={setPreferences} />
          </section>
          <HousekeepingPanel />
        </Dialog>}
      </div>
    </ApiContext.Provider>
  );
}
