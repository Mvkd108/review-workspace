import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ProviderKind, RuntimeMode, Thread, ThreadEvent, ThreadItem, WorkUnitView } from '@review-workspace/schema';
import { useApi } from '../../components/ApiContext';
import { Button } from '../../components/Button';
import { FieldError } from '../../components/ErrorBanner';
import { Icon } from '../../components/Icon';
import './threads.css';

export const PROVIDERS: readonly { id: ProviderKind; label: string }[] = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
];

export const RUNTIME_MODES: readonly { id: RuntimeMode; label: string; hint: string }[] = [
  { id: 'plan', label: 'Plan (read-only)', hint: 'The agent reads and plans; it does not edit files or run changing commands.' },
  { id: 'supervised', label: 'Supervised', hint: 'The agent asks you before each tool it would otherwise prompt for. Claude Code only.' },
  { id: 'auto-accept-edits', label: 'Auto-accept edits', hint: 'File edits are applied; other actions follow the provider’s own review.' },
  { id: 'auto', label: 'Auto', hint: 'The provider’s automatic review approves routine actions.' },
  { id: 'full-access', label: 'Full access', hint: 'Commands and edits run without any prompt. Use only in a worktree you can discard.' },
];

/** Events beyond this many are collapsed behind "Show earlier" so a long thread never floods the DOM. */
const VISIBLE_EVENTS = 300;

export const providerLabel = (kind: ProviderKind) => PROVIDERS.find((provider) => provider.id === kind)?.label ?? kind;
export const modeLabel = (mode: RuntimeMode) => RUNTIME_MODES.find((item) => item.id === mode)?.label ?? mode;

type ToolPair = { call?: Extract<ThreadItem, { kind: 'tool-call' }>; result?: Extract<ThreadItem, { kind: 'tool-result' }> };
export type Row =
  | { key: string; kind: 'item'; event: ThreadEvent; resolved?: Extract<ThreadItem, { kind: 'approval-resolved' }> }
  | { key: string; kind: 'tool'; pair: ToolPair };

/** Pair each tool call with its result so a command and its output read as one row. */
export function toRows(events: readonly ThreadEvent[]): Row[] {
  const rows: Row[] = [];
  const open = new Map<string, ToolPair>();
  const resolutions = new Map<string, Extract<ThreadItem, { kind: 'approval-resolved' }>>();
  for (const event of events) if (event.item.kind === 'approval-resolved') resolutions.set(event.item.approvalId, event.item);
  for (const event of events) {
    const item = event.item;
    if (item.kind === 'approval-resolved') continue;
    if (item.kind === 'approval-requested') {
      const resolved = resolutions.get(item.approvalId);
      rows.push({ key: `e${event.seq}`, kind: 'item', event, ...(resolved ? { resolved } : {}) });
      continue;
    }
    if (item.kind === 'tool-call') {
      const pair: ToolPair = { call: item };
      if (item.toolCallId) open.set(`${event.turnId}:${item.toolCallId}`, pair);
      rows.push({ key: `e${event.seq}`, kind: 'tool', pair });
    } else if (item.kind === 'tool-result') {
      const pair = open.get(`${event.turnId}:${item.toolCallId}`);
      if (pair && !pair.result) pair.result = item;
      else rows.push({ key: `e${event.seq}`, kind: 'tool', pair: { result: item } });
    } else {
      rows.push({ key: `e${event.seq}`, kind: 'item', event });
    }
  }
  return rows;
}

function formatDuration(ms: number): string {
  if (ms < 1_000) return `${ms} ms`;
  const seconds = Math.round(ms / 1_000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function ApprovalRow({ item, resolved }: { item: Extract<ThreadItem, { kind: 'approval-requested' }>; resolved: Extract<ThreadItem, { kind: 'approval-resolved' }> | undefined }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const decide = async (decision: 'allow' | 'deny') => {
    setBusy(true);
    setError('');
    try {
      await api.resolveApproval(item.approvalId, decision);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return <div className={`thread-approval ${resolved ? `approval-${resolved.decision}` : 'approval-pending'}`} role={resolved ? undefined : 'group'} aria-label={resolved ? undefined : `Approval: ${item.summary}`}>
    <span className="approval-label">{resolved ? (resolved.decision === 'allow' ? `Allowed by ${resolved.by}` : `Denied by ${resolved.by}`) : 'Waiting for your approval'}</span>
    <code>{item.summary}</code>
    {resolved?.message && <span className="approval-message">{resolved.message}</span>}
    {!resolved && <span className="approval-actions">
      <Button variant="primary" size="small" disabled={busy} onClick={() => void decide('allow')}>Allow</Button>
      <Button variant="secondary" size="small" disabled={busy} onClick={() => void decide('deny')}>Deny</Button>
    </span>}
    {error && <FieldError>{error}</FieldError>}
  </div>;
}

export function TranscriptRow({ row }: { row: Row }) {
  if (row.kind === 'tool') {
    const { call, result } = row.pair;
    const state = !result ? 'running' : result.isError ? 'error' : 'ok';
    return <details className={`thread-tool tool-${state}`}>
      <summary>
        <span className="tool-name">{call?.name ?? 'tool'}</span>
        <span className="tool-summary">{call?.summary ?? ''}</span>
        <span className="tool-state">{state === 'running' ? 'running' : state === 'error' ? 'failed' : 'done'}</span>
      </summary>
      {result?.output ? <pre>{result.output}</pre> : <p className="tool-empty">{result ? 'No output.' : 'Waiting for output…'}</p>}
    </details>;
  }
  const item = row.event.item;
  switch (item.kind) {
    case 'user-message':
      return <div className="thread-message from-user"><span className="message-role">You</span><p>{item.text}</p></div>;
    case 'assistant-message':
      return <div className="thread-message from-agent"><span className="message-role">Agent</span><p>{item.text}</p></div>;
    case 'reasoning':
      return <details className="thread-reasoning"><summary>Reasoning</summary><p>{item.text}</p></details>;
    case 'turn-started':
      return <div className="thread-divider">Turn started · {modeLabel(item.runtimeMode)}{item.model ? ` · ${item.model}` : ''}</div>;
    case 'turn-finished':
      return <div className={`thread-divider outcome-${item.outcome}`}>
        Turn {item.outcome} · {formatDuration(item.durationMs)}
        {item.detail ? <span className="divider-detail">{item.detail}</span> : null}
      </div>;
    case 'notice':
      return <div className="thread-notice" role="note">{item.text}</div>;
    case 'approval-requested':
      return <ApprovalRow item={item} resolved={row.kind === 'item' ? row.resolved : undefined} />;
    default:
      return null;
  }
}

/**
 * Managed agent threads for one work unit: start a thread on the worktree,
 * follow its turns live, send follow-ups, and stop a running turn. The
 * agent's edits are reviewed through the Files, Diff, and Checks tabs like any
 * other change; nothing here affects merge readiness.
 */
export function ThreadPanel({ view }: { view: WorkUnitView }) {
  const api = useApi();
  const workUnitId = view.workUnit.id;
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [events, setEvents] = useState<ThreadEvent[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [prompt, setPrompt] = useState('');
  const defaultProvider: ProviderKind = view.workUnit.agentLabel === 'codex' ? 'codex' : 'claude-code';
  const [provider, setProvider] = useState<ProviderKind>(defaultProvider);
  const [mode, setMode] = useState<RuntimeMode>('auto-accept-edits');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const transcriptEnd = useRef<HTMLDivElement>(null);

  const loadThreads = useCallback(async () => {
    try {
      setThreads(await api.threads(workUnitId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [api, workUnitId]);

  useEffect(() => {
    setSelectedId(null);
    setThreads([]);
    setProvider(defaultProvider);
    void loadThreads();
  }, [workUnitId, loadThreads, defaultProvider]);

  useEffect(() => {
    setThread(null);
    setEvents([]);
    setShowAll(false);
    if (!selectedId) return;
    return api.threadEvents(selectedId, 0, (message) => {
      if (message.type === 'thread.updated') {
        setThread(message.thread);
        setThreads((current) => current.some((item) => item.id === message.thread.id)
          ? current.map((item) => item.id === message.thread.id ? message.thread : item)
          : [message.thread, ...current]);
      } else {
        setEvents((current) => current.length > 0 && current[current.length - 1]!.seq >= message.event.seq ? current : [...current, message.event]);
      }
    });
  }, [api, selectedId]);

  useEffect(() => {
    if (thread) setMode(thread.runtimeMode);
  }, [thread?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView?.({ block: 'end' });
  }, [events.length]);

  const rows = useMemo(() => toRows(events), [events]);
  const visibleRows = showAll ? rows : rows.slice(-VISIBLE_EVENTS);
  const running = thread?.status === 'running';
  const otherRunning = threads.some((item) => item.status === 'running' && item.id !== selectedId);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      if (selectedId) {
        await api.sendTurn(selectedId, { prompt, runtimeMode: mode });
      } else {
        const created = await api.createThread(workUnitId, { provider, prompt, runtimeMode: mode });
        setSelectedId(created.thread.id);
        await loadThreads();
      }
      setPrompt('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!selectedId) return;
    setError('');
    try {
      await api.stopThread(selectedId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void submit();
  }

  const modeHint = RUNTIME_MODES.find((item) => item.id === mode)?.hint;

  return <div className="thread-layout">
    <aside className="thread-list" aria-label="Threads">
      <Button variant="secondary" size="small" onClick={() => setSelectedId(null)} aria-pressed={selectedId === null}><Icon name="plus" />New thread</Button>
      {threads.length === 0
        ? <p className="thread-list-empty">No threads yet. Start one to run an agent in this worktree.</p>
        : <ul>
          {threads.map((item) => (
            <li key={item.id}>
              <button className={item.id === selectedId ? 'active' : ''} onClick={() => setSelectedId(item.id)} aria-current={item.id === selectedId ? 'true' : undefined}>
                <span className={`thread-dot status-${item.status === 'running' ? 'running' : item.lastTurnOutcome ?? 'idle'}`} aria-hidden="true" />
                <span className="thread-list-title">{item.title}</span>
                <span className="thread-list-meta">{providerLabel(item.provider)}{item.status === 'running' ? ' · running' : ''}</span>
              </button>
            </li>
          ))}
        </ul>}
    </aside>
    <section className="thread-main" aria-label={thread ? `Thread ${thread.title}` : 'New thread'}>
      <header className="thread-header">
        {thread ? <>
          <div>
            <h2>{thread.title}</h2>
            <p>{providerLabel(thread.provider)} · {modeLabel(thread.runtimeMode)}{thread.model ? ` · ${thread.model}` : ''}</p>
          </div>
          {running
            ? <Button variant="secondary" size="small" onClick={stop}><Icon name="close" />Stop</Button>
            : <span className="thread-idle">Idle</span>}
        </> : <div>
          <h2>New thread</h2>
          <p>Runs an agent in <code>{view.workUnit.worktreePath}</code> on branch {view.workUnit.branch}. Review its changes in Files and Diff; merge readiness still comes only from Git and trusted checks.</p>
        </div>}
      </header>
      <div className="thread-transcript" aria-live="polite">
        {!showAll && rows.length > VISIBLE_EVENTS && <button className="thread-earlier" onClick={() => setShowAll(true)}>Show {rows.length - VISIBLE_EVENTS} earlier entries</button>}
        {visibleRows.map((row) => <TranscriptRow key={row.key} row={row} />)}
        {running && <div className="thread-working" role="status">Agent is working…</div>}
        <div ref={transcriptEnd} />
      </div>
      {error && <div className="thread-error"><FieldError>{error}</FieldError></div>}
      <form className="thread-composer" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="thread-prompt">Message</label>
        <textarea
          id="thread-prompt"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={selectedId ? 'Send a follow-up…' : 'Describe the task for the agent…'}
          rows={3}
        />
        <div className="composer-controls">
          {!selectedId && <label>Agent
            <select value={provider} onChange={(event) => setProvider(event.target.value as ProviderKind)}>
              {PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>}
          <label>Permissions
            <select value={mode} onChange={(event) => setMode(event.target.value as RuntimeMode)}>
              {RUNTIME_MODES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <span className={`composer-hint${mode === 'full-access' ? ' warn' : ''}`}>{otherRunning ? 'Another thread is running in this worktree.' : modeHint}</span>
          <Button variant="primary" size="small" type="submit" disabled={busy || running || !prompt.trim()}>
            <Icon name="play" />{selectedId ? 'Send' : 'Start thread'}
          </Button>
        </div>
      </form>
    </section>
  </div>;
}
