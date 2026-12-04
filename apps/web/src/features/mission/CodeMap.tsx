import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BoardEvent, MapChange, MapCollision, MapEntry, MapTree, ProjectMap } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { FieldError } from '../../components/ErrorBanner';
import { Icon } from '../../components/Icon';
import { relativeTime } from '../../components/RelativeTime';
import { agentColor, providerName, shortAgent } from '../../components/agentColor';
import { squarify, type Rect } from './treemap';
import './map.css';

const HEIGHT = 560;
const REFRESH_MS = 10_000;

interface Tile {
  entry: MapEntry;
  value: number;
  virtual?: boolean;
}

function within(path: string, prefix: string): boolean {
  return prefix === '' || path === prefix || path.startsWith(`${prefix}/`);
}

function staticPrefix(glob: string): string {
  const wildcard = glob.search(/[*?[{]/);
  return (wildcard === -1 ? glob : glob.slice(0, wildcard)).replace(/\/+$/, '');
}

function claimTouches(glob: string, path: string): boolean {
  const prefix = staticPrefix(glob);
  return prefix === '' || within(prefix, path) || within(path, prefix);
}

/** Color key for a branch: its task when it has one, so claims and changes match. */
const keyOf = (change: Pick<MapChange, 'taskId' | 'workUnitId'>) => change.taskId ?? change.workUnitId;

/**
 * The living map: a project's code as territory. Each tile is a directory or
 * file sized by bytes; branches paint the files they change, claims outline
 * the ground a task has staked, live agents pulse where they are writing, and
 * the collision radar lists branches Git says will conflict with each other.
 */
export function CodeMap({ projectId, subscribe, onOpenWorkUnit }: { projectId: string; subscribe: (listener: (event: BoardEvent) => void) => () => void; onOpenWorkUnit: (id: string) => void }) {
  const api = useApi();
  const [overlay, setOverlay] = useState<ProjectMap | null>(null);
  const [repo, setRepo] = useState('');
  const [dir, setDir] = useState('');
  const [tree, setTree] = useState<MapTree | null>(null);
  const [error, setError] = useState('');
  const [width, setWidth] = useState(900);
  const [focus, setFocus] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  const loadOverlay = useCallback(async () => {
    try {
      const next = await api.projectMap(projectId);
      setOverlay(next);
      setRepo((current) => current || next.repositories[0]?.root || '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [api, projectId]);

  useEffect(() => {
    setRepo('');
    setDir('');
    void loadOverlay();
    const timer = setInterval(() => void loadOverlay(), REFRESH_MS);
    const unsubscribe = subscribe((event) => { if (event.type === 'board.changed' && event.projectId === projectId) void loadOverlay(); });
    return () => { clearInterval(timer); unsubscribe(); };
  }, [projectId, loadOverlay, subscribe]);

  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    api.mapTree(projectId, repo, dir)
      .then((next) => { if (!cancelled) { setTree(next); setError(''); } })
      .catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { cancelled = true; };
  }, [api, projectId, repo, dir]);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(320, Math.floor(element.getBoundingClientRect().width) || 900));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const changes = useMemo(() => (overlay?.changes ?? []).filter((change) => change.repositoryRoot === repo), [overlay, repo]);
  const claims = useMemo(() => (overlay?.claims ?? []).filter((claim) => claim.repositoryRoot === repo), [overlay, repo]);
  const presence = useMemo(() => (overlay?.presence ?? []).filter((item) => item.repositoryRoot === repo), [overlay, repo]);
  const collisions = useMemo(() => (overlay?.collisions ?? []).filter((item) => item.repositoryRoot === repo), [overlay, repo]);
  const branches = useMemo(() => {
    const map = new Map<string, { key: string; title: string; branch: string; workUnitId: string; lines: number }>();
    for (const change of overlay?.changes ?? []) {
      const key = keyOf(change);
      const current = map.get(key) ?? { key, title: change.taskTitle ?? change.branch, branch: change.branch, workUnitId: change.workUnitId, lines: 0 };
      current.lines += change.additions + change.deletions;
      map.set(key, current);
    }
    return [...map.values()];
  }, [overlay]);
  const unitKey = useMemo(() => new Map((overlay?.changes ?? []).map((change) => [change.workUnitId, keyOf(change)])), [overlay]);

  // Tiles: the tree at HEAD plus files and folders branches added that HEAD does not have yet.
  const tiles = useMemo<Tile[]>(() => {
    const entries = tree?.entries ?? [];
    const known = new Set(entries.map((entry) => entry.path));
    const result: Tile[] = entries.map((entry) => ({ entry, value: entry.size }));
    const virtual = new Map<string, Tile>();
    for (const change of changes) {
      if (!within(change.path, dir) || change.path === dir) continue;
      const rest = dir ? change.path.slice(dir.length + 1) : change.path;
      const head = rest.split('/')[0]!;
      const path = dir ? `${dir}/${head}` : head;
      if (known.has(path)) continue;
      const isDir = rest.includes('/');
      const existing = virtual.get(path);
      const size = Math.max(400, (change.additions + 1) * 40);
      if (existing) {
        existing.value += size;
        existing.entry = { ...existing.entry, size: existing.value, files: existing.entry.files + 1 };
      } else {
        virtual.set(path, { entry: { name: head, path, kind: isDir ? 'dir' : 'file', size, files: 1 }, value: size, virtual: true });
      }
    }
    const all = [...result, ...virtual.values()];
    // Keep tiny tiles visible, and give anything an agent touched room to be seen:
    // the map is about where work is happening, not only where bytes are.
    const total = all.reduce((sum, tile) => sum + tile.value, 0) || 1;
    const active = (path: string) => changes.some((change) => within(change.path, path)) || presence.some((item) => within(item.path, path));
    return all.map((tile) => ({ ...tile, value: Math.max(tile.value, total * (active(tile.entry.path) ? 0.07 : 0.004)) }));
  }, [tree, changes, presence, dir]);

  const laid = useMemo(() => squarify(tiles, { x: 0, y: 0, w: width, h: HEIGHT }, 2), [tiles, width]);

  const crumbs = dir ? dir.split('/') : [];
  const repoName = overlay?.repositories.find((item) => item.root === repo)?.name ?? 'repository';

  const jumpTo = (path: string) => {
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    setDir(parent);
    setFocus(path);
  };

  return <div className="code-map">
    <div className="map-main">
      <div className="map-toolbar">
        {(overlay?.repositories.length ?? 0) > 1 && <>
          <label className="visually-hidden" htmlFor="map-repo">Repository</label>
          <select id="map-repo" value={repo} onChange={(event) => { setRepo(event.target.value); setDir(''); }}>
            {overlay!.repositories.map((item) => <option key={item.root} value={item.root}>{item.name}</option>)}
          </select>
        </>}
        <nav className="map-crumbs" aria-label="Location">
          <button onClick={() => setDir('')} aria-current={dir === '' ? 'location' : undefined}>{repoName}</button>
          {crumbs.map((crumb, index) => {
            const path = crumbs.slice(0, index + 1).join('/');
            return <span key={path}><span aria-hidden="true">/</span><button onClick={() => setDir(path)} aria-current={path === dir ? 'location' : undefined}>{crumb}</button></span>;
          })}
        </nav>
        <span className="map-hint">Click a folder to zoom in · click a changed file to review it</span>
      </div>
      {error && <FieldError>{error}</FieldError>}
      <div className="map-frame" ref={frame}>
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="group" aria-label={`Map of ${repoName}${dir ? `/${dir}` : ''}`}>
          <defs>
            <pattern id="overlap-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="8" height="8" fill="#f5e2de" />
              <rect width="3" height="8" fill="#e5a497" />
            </pattern>
          </defs>
          {laid.map(({ entry, rect, virtual }) => (
            <MapTile
              key={entry.path}
              entry={entry}
              rect={rect}
              virtual={Boolean(virtual)}
              focused={focus === entry.path}
              changes={changes.filter((change) => within(change.path, entry.path))}
              claims={claims.filter((claim) => claimTouches(claim.glob, entry.path)).map((claim) => claim.taskId)}
              presence={presence.filter((item) => within(item.path, entry.path))}
              conflicted={collisions.some((collision) => collision.kind === 'conflict' && collision.paths.some((path) => within(path, entry.path)))}
              unitKey={unitKey}
              onOpen={() => {
                if (entry.kind === 'dir') { setDir(entry.path); setFocus(null); return; }
                const change = changes.find((item) => item.path === entry.path);
                if (change) onOpenWorkUnit(change.workUnitId);
              }}
            />
          ))}
          {laid.length === 0 && <text x={width / 2} y={HEIGHT / 2} textAnchor="middle" className="map-empty">{tree ? 'Nothing here at HEAD.' : 'Loading the map…'}</text>}
        </svg>
      </div>
      <ul className="map-legend" aria-label="Branches">
        {branches.map((branch) => (
          <li key={branch.key}><i style={{ background: agentColor(branch.key) }} /> <strong>{branch.title}</strong> <code>{branch.branch}</code> <span>{branch.lines} lines</span></li>
        ))}
        <li><i className="legend-claim" /> claimed ground</li>
        <li><i className="legend-overlap" /> two branches</li>
        <li><i className="legend-agent" /> agent writing now</li>
      </ul>
    </div>
    <aside className="map-side">
      <Radar collisions={collisions} onJump={jumpTo} onOpenWorkUnit={onOpenWorkUnit} />
      <section className="panel mission-panel" aria-labelledby="presence-title">
        <div className="panel-title"><span id="presence-title"><Icon name="agent" />Where agents are</span><span className="panel-count">{presence.filter((item) => item.running).length} live</span></div>
        {presence.length === 0
          ? <p className="mission-quiet">No agent has written here in the last 15 minutes.</p>
          : <ul className="presence-list">
            {presence.map((item) => {
              const key = item.workUnitId ? unitKey.get(item.workUnitId) : undefined;
              return <li key={item.threadId}>
                <span className={`presence-dot ${item.running ? 'live' : ''}`} style={{ ['--agent' as string]: agentColor(key ?? item.threadId) }} aria-hidden="true" />
                <span className="presence-main">
                  <strong>agent {shortAgent(item.name)} <span>{providerName(item.provider)}</span></strong>
                  <button className="link-like" onClick={() => jumpTo(item.path)}><code>{item.path}</code></button>
                </span>
                <span className="presence-time">{item.running ? 'writing' : relativeTime(item.at)}</span>
              </li>;
            })}
          </ul>}
      </section>
    </aside>
  </div>;
}

function MapTile({ entry, rect, virtual, focused, changes, claims, presence, conflicted, unitKey, onOpen }: {
  entry: MapEntry;
  rect: Rect;
  virtual: boolean;
  focused: boolean;
  changes: MapChange[];
  claims: string[];
  presence: ProjectMap['presence'];
  conflicted: boolean;
  unitKey: ReadonlyMap<string, string>;
  onOpen: () => void;
}) {
  const keys = [...new Set(changes.map(keyOf))];
  const lines = changes.reduce((sum, change) => sum + change.additions + change.deletions, 0);
  const intensity = Math.min(1, 0.35 + Math.log10(lines + 1) / 3);
  // A file two branches change is contested ground; a folder just holds several branches' work.
  const contested = entry.kind === 'file' && keys.length > 1;
  const solo = keys.length === 1;
  const fill = contested ? 'url(#overlap-hatch)' : solo ? agentColor(keys[0]) : keys.length > 1 ? 'var(--amber-soft)' : entry.kind === 'dir' ? 'var(--surface-3)' : 'var(--surface-2)';
  const shares = keys.map((key) => ({ key, lines: changes.filter((change) => keyOf(change) === key).reduce((sum, change) => sum + change.additions + change.deletions + 1, 0) }));
  const shareTotal = shares.reduce((sum, item) => sum + item.lines, 0) || 1;
  const big = rect.w > 70 && rect.h > 34;
  const clickable = entry.kind === 'dir' || changes.length > 0;
  const label = `${entry.kind === 'dir' ? 'Folder' : 'File'} ${entry.path}${entry.kind === 'dir' ? `, ${entry.files} file${entry.files === 1 ? '' : 's'}` : ''}${changes.length ? `, ${lines} changed line${lines === 1 ? '' : 's'} on ${keys.length} branch${keys.length === 1 ? '' : 'es'}` : ''}${presence.length ? `, ${presence.length} agent${presence.length === 1 ? '' : 's'} here` : ''}${conflicted ? ', branches conflict here' : ''}`;
  return <g
    className={`tile ${entry.kind} ${clickable ? 'clickable' : ''} ${conflicted ? 'conflicted' : ''} ${focused ? 'focused' : ''}`}
    transform={`translate(${rect.x},${rect.y})`}
    role={clickable ? 'button' : 'img'}
    tabIndex={clickable ? 0 : undefined}
    aria-label={label}
    onClick={clickable ? onOpen : undefined}
    onKeyDown={clickable ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(); } } : undefined}
  >
    <title>{label}</title>
    <rect width={rect.w} height={rect.h} rx={4} style={{ fill }} fillOpacity={solo ? intensity : 1} className="tile-bg" />
    {entry.kind === 'dir' && keys.length > 1 && rect.w > 30 && rect.h > 20 && (() => {
      let offset = 6;
      const width = rect.w - 12;
      return <g className="tile-shares" aria-hidden="true">{shares.map((share) => {
        const w = Math.max(3, (share.lines / shareTotal) * width);
        const bar = <rect key={share.key} x={offset} y={rect.h - 12} width={Math.max(0, w - 1.5)} height={6} rx={2} fill={agentColor(share.key)} />;
        offset += w;
        return bar;
      })}</g>;
    })()}
    {claims.length > 0 && <rect x={1.5} y={1.5} width={Math.max(0, rect.w - 3)} height={Math.max(0, rect.h - 3)} rx={3} fill="none" stroke={agentColor(claims[0])} strokeWidth={1.6} strokeDasharray="5 3" className="tile-claim" />}
    {conflicted && <rect width={rect.w} height={rect.h} rx={4} fill="none" className="tile-conflict" />}
    {big && <text x={8} y={17} className={`tile-label ${keys.length === 1 && intensity > 0.55 ? 'on-color' : ''}`}>
      {entry.kind === 'dir' ? `${entry.name}/` : entry.name}{virtual ? ' · new' : ''}{contested ? ' · 2 branches' : ''}
    </text>}
    {big && entry.kind === 'dir' && rect.h > 50 && <text x={8} y={31} className={`tile-sub ${keys.length === 1 && intensity > 0.55 ? 'on-color' : ''}`}>{entry.files} file{entry.files === 1 ? '' : 's'}{lines ? ` · ${lines} line${lines === 1 ? '' : 's'} changed` : ''}</text>}
    {conflicted && rect.w > 24 && rect.h > 24 && <text x={rect.w - 16} y={18} className="tile-warn" aria-hidden="true">!</text>}
    {presence.slice(0, 4).map((item, index) => {
      const cx = Math.min(rect.w - 12, 16 + index * 22);
      const cy = Math.max(12, rect.h - (entry.kind === 'dir' && keys.length > 1 ? 30 : 16));
      const key = item.workUnitId ? unitKey.get(item.workUnitId) : undefined;
      return <g key={item.threadId} className={`agent-pin ${item.running ? 'live' : ''}`} transform={`translate(${cx},${cy})`}>
        {item.running && <circle r={9} className="pulse" fill={agentColor(key ?? item.threadId)} />}
        <circle r={9} fill={agentColor(key ?? item.threadId)} stroke="#fff" strokeWidth={2} />
        <text textAnchor="middle" dy="3.5" className="pin-letter">{item.provider === 'codex' ? 'X' : 'C'}</text>
      </g>;
    })}
  </g>;
}

function Radar({ collisions, onJump, onOpenWorkUnit }: { collisions: MapCollision[]; onJump: (path: string) => void; onOpenWorkUnit: (id: string) => void }) {
  return <section className="panel mission-panel radar" aria-labelledby="radar-title">
    <div className="panel-title"><span id="radar-title"><Icon name="warning" />Collision radar</span><span className="panel-count">{collisions.length}</span></div>
    {collisions.length === 0
      ? <p className="mission-quiet">No two branches touch the same files. Git finds no conflicts between them.</p>
      : <ul className="radar-list">
        {collisions.map((collision, index) => (
          <li key={index} className={`radar-${collision.kind}`}>
            <p className="radar-kind">{collision.kind === 'conflict' ? 'Will conflict when merged' : 'Both editing'}</p>
            <div className="radar-sides">
              {[collision.a, collision.b].map((side) => (
                <button key={side.workUnitId} className="radar-side" onClick={() => onOpenWorkUnit(side.workUnitId)}>
                  <strong>{side.taskTitle ?? side.branch}</strong>
                  <span>{side.agent ? `agent ${shortAgent(side.agent)} · ` : ''}<code>{side.branch}</code></span>
                </button>
              ))}
            </div>
            <div className="radar-paths">{collision.paths.slice(0, 6).map((path) => <button key={path} className="link-like" onClick={() => onJump(path)}><code>{path}</code></button>)}{collision.paths.length > 6 && <span>+{collision.paths.length - 6} more</span>}</div>
            {collision.kind === 'conflict' && <p className="radar-advice">Git’s merge-tree already fails on these branches. Merge one, then have the other agent rebase — or message one of them now.</p>}
          </li>
        ))}
      </ul>}
  </section>;
}
