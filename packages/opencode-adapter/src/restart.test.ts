import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OpenCodeAdapter } from './adapter.js';
import { spawnScript, type SpawnScript } from './test-support/fake-cli.js';
import { createSessionIdentity, FileSessionStore, InMemorySessionStore, serializeSessionIdentity } from '@review-workspace/conductor-core';

/**
 * Restart and recovery behaviour for the OpenCode adapter.
 *
 * The durable boundary is the `FileSessionStore`: "process 1" writes the
 * session identity to disk, the adapter instance is destroyed, and a genuinely
 * fresh instance (or, in one test, a genuinely separate Node process) reloads
 * the identity and resumes the SAME provider session — never process.cwd(),
 * never a new session for an unknown handle, never a duplicate prompt.
 */

const CHILD = fileURLToPath(new URL('./test/restart-child.mts', import.meta.url));

const sessionCreated = (id: string): string => JSON.stringify({ type: 'session.created', sessionID: id, project: 'C:\\work', agent: 'build', model: {} });
const part = (text: string): string => JSON.stringify({ type: 'message.part.updated', sessionID: 'ses_v1', messageID: 'm1', partID: 'p1', part: { type: 'text', text } });
const done = (): string => JSON.stringify({ type: 'done', sessionID: 'ses_v1', cost: 0 });

const COMPLETE_TURN: string[] = [sessionCreated('ses_v1'), part('work'), done()];

async function drain(adapter: OpenCodeAdapter, sessionId: string, message: string): Promise<string[]> {
  const kinds: string[] = [];
  for await (const event of adapter.send(sessionId, message)) kinds.push(event.kind);
  return kinds;
}

async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for a condition.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function recordingSpawn(script: SpawnScript): { spawn: (command: string, args: readonly string[]) => ChildProcess; spawns: Array<{ command: string; args: string[] }> } {
  const spawns: Array<{ command: string; args: string[] }> = [];
  const inner = spawnScript(script);
  const spawn = (command: string, args: readonly string[]) => {
    spawns.push({ command, args: [...args] });
    return inner(command, args);
  };
  return { spawn, spawns };
}

function killRecordingSpawn(linesByMessage: Record<string, string[]>) {
  const records: Array<{ args: string[]; kills: number }> = [];
  const spawn = (command: string, args: readonly string[]): ChildProcess => {
    const scripted = spawnScript({ replies: linesByMessage, fallback: [] })(command, args);
    const record = { args: [...args], kills: 0 };
    records.push(record);
    const child = scripted as { kill: (signal?: string) => boolean };
    const baseKill = child.kill.bind(child);
    child.kill = (signal?: string): boolean => {
      record.kills += 1;
      return baseKill(signal);
    };
    return scripted;
  };
  return { spawn, records };
}

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function tempStoreDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opencode-restart-'));
  cleanups.push(async () => { await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined); });
  return dir;
}

describe('OpenCode durable session identity', () => {
  it('persists provider, worktree, model, timestamps, dispatch state, and capability version', async () => {
    const storeDir = await tempStoreDir();
    const adapter = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, capabilityVersion: 'opencode-1.15.3', spawn: spawnScript({ replies: { 'first prompt': COMPLETE_TURN }, fallback: [] }) });
    const { sessionId } = await adapter.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    await drain(adapter, sessionId, 'first prompt');
    await adapter.close();

    // Find the identity by re-loading through a fresh adapter inspection.
    const fresh = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir });
    const inspected = fresh.inspectSession(sessionId);
    expect(inspected).toMatchObject({
      version: 1,
      kind: 'opencode',
      provider: 'opencode',
      model: 'opencode/gpt-5-codex',
      cwd: 'C:\\repo\\worktrees\\impl-1',
      vendorSessionId: 'ses_v1',
      capabilityVersion: 'opencode-1.15.3',
    });
    expect(inspected.opId).toMatch(/^opencode-op-/);
    expect(inspected.dispatchState).toBe('finished');
    expect(inspected.createdAt).toBeTruthy();
    expect(inspected.lastObservedAt).toBeTruthy();
    await fresh.close();
  });

  it('resumes the same session from a fresh adapter instance over the same durable store', async () => {
    const storeDir = await tempStoreDir();
    const { spawn: spawnA, spawns: spawnsA } = recordingSpawn({ replies: { 'first prompt': COMPLETE_TURN }, fallback: [] });
    const a = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn: spawnA });
    const { sessionId } = await a.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    await drain(a, sessionId, 'first prompt');
    await a.close();

    // A brand-new adapter instance: its in-memory maps are empty; the only
    // shared state is the on-disk store.
    const { spawn: spawnB, spawns: spawnsB } = recordingSpawn({ replies: { 'follow-up': [sessionCreated('ses_v1'), done()] }, fallback: [] });
    const b = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn: spawnB });
    await b.resumeSession(sessionId);
    const events = await drain(b, sessionId, 'follow-up');
    await b.close();

    expect(events.at(-1)).toBe('finished');
    expect(spawnsA).toHaveLength(1);
    expect(spawnsA[0]!.args).not.toContain('--session');
    expect(spawnsB).toHaveLength(1);
    const args = spawnsB[0]!.args;
    expect(args[args.indexOf('--session') + 1]).toBe('ses_v1');
    expect(args[args.indexOf('--dir') + 1]).toBe('C:\\repo\\worktrees\\impl-1');
    expect(args[args.indexOf('--model') + 1]).toBe('opencode/gpt-5-codex');
    // No duplicate prompt reaches the provider child.
    expect(args).not.toContain('first prompt');
    expect(args).toContain('follow-up');
  });

  it('resumes the same session across a real process boundary', async () => {
    const storeDir = await tempStoreDir();
    const a = new OpenCodeAdapter({
      id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir,
      spawn: spawnScript({ replies: { 'first prompt': COMPLETE_TURN }, fallback: [] }),
    });
    const { sessionId } = await a.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    await drain(a, sessionId, 'first prompt');
    await a.close();

    const scenarioFile = path.join(storeDir, 'scenario.json');
    await writeFile(scenarioFile, JSON.stringify({ replies: { 'follow-up': [sessionCreated('ses_v1'), done()] }, fallback: [] }), 'utf8');
    const outFile = path.join(storeDir, 'child-out.json');
    const result = spawnSync(process.execPath, [CHILD, '--storeDir', storeDir, '--sessionId', sessionId, '--scenario', scenarioFile, '--message', 'follow-up', '--outFile', outFile], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stderr).not.toMatch(/Error/);

    const out = JSON.parse(await readFile(outFile, 'utf8')) as { spawnArgs: string[]; events: string[] };
    expect(out.events.at(-1)).toBe('finished');
    expect(out.spawnArgs).toContain('--session');
    expect(out.spawnArgs[out.spawnArgs.indexOf('--session') + 1]).toBe('ses_v1');
    expect(out.spawnArgs[out.spawnArgs.indexOf('--dir') + 1]).toBe('C:\\repo\\worktrees\\impl-1');
    expect(out.spawnArgs[out.spawnArgs.indexOf('--model') + 1]).toBe('opencode/gpt-5-codex');
    expect(out.spawnArgs).not.toContain('first prompt');
  });

  it('fails safely on an unknown or malformed local handle without starting a new session', async () => {
    const { spawn, spawns } = recordingSpawn({ replies: {}, fallback: [] });
    const adapter = new OpenCodeAdapter({ id: 'opencode', sessionStoreDir: await tempStoreDir(), spawn });
    await expect(async () => { await drain(adapter, 'opencode-handle-abc123', 'do work'); }).rejects.toThrow(/not an opencode session identity/);
    await expect(async () => { await drain(adapter, 'opencode-op-doesnotexist', 'do work'); }).rejects.toThrow(/not an opencode session identity/);
    expect(spawns).toHaveLength(0);
    await adapter.close();
  });

  it('fails safely when the durable store has no record for the session id', async () => {
    const store = new InMemorySessionStore();
    const identity = createSessionIdentity({ kind: 'opencode', opId: 'opencode-op-missing', provider: 'opencode', model: 'opencode/gpt-5-codex', cwd: 'C:\\repo\\worktrees\\impl-1', capabilityVersion: 'test' });
    const { spawn, spawns } = recordingSpawn({ replies: {}, fallback: [] });
    const adapter = new OpenCodeAdapter({ id: 'opencode', sessionStore: store, spawn });
    // The token is well-formed but was never persisted.
    await expect(async () => { await drain(adapter, serializeSessionIdentity(identity), 'do work'); }).rejects.toThrow(/no durable session/);
    expect(spawns).toHaveLength(0);
    await adapter.close();
  });

  it('fails safely when the worktree is missing, never using process.cwd()', async () => {
    const store = new InMemorySessionStore();
    const identity = createSessionIdentity({ kind: 'opencode', opId: 'opencode-op-nocwd', provider: 'opencode', model: 'opencode/gpt-5-codex', cwd: '', capabilityVersion: 'test' });
    store.save(identity);
    const { spawn, spawns } = recordingSpawn({ replies: {}, fallback: [] });
    const adapter = new OpenCodeAdapter({ id: 'opencode', sessionStore: store, spawn });
    await expect(async () => { await drain(adapter, serializeSessionIdentity(identity), 'do work'); }).rejects.toThrow(/no recorded worktree/);
    expect(spawns).toHaveLength(0);
    await adapter.close();
  });

  it('rejects a session identity from another provider as a mismatch', async () => {
    const claude = createSessionIdentity({ kind: 'claude', opId: 'claude-op-1', provider: 'anthropic', model: 'claude-sonnet-4-5', cwd: 'C:\\work', capabilityVersion: 'test' });
    const { spawn, spawns } = recordingSpawn({ replies: {}, fallback: [] });
    const adapter = new OpenCodeAdapter({ id: 'opencode', sessionStoreDir: await tempStoreDir(), spawn });
    await expect(async () => { await drain(adapter, serializeSessionIdentity(claude), 'do work'); }).rejects.toThrow(/provider\/session mismatch/);
    expect(spawns).toHaveLength(0);
    await adapter.close();
  });
});

describe('OpenCode restart decisions', () => {
  it('pre-dispatch: safely dispatches once (never sent, so resuming is a first send)', async () => {
    const storeDir = await tempStoreDir();
    const a = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn: spawnScript({ replies: {}, fallback: [] }) });
    const { sessionId } = await a.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    await a.close();

    const b = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir });
    const decision = await b.decideRestart(sessionId, 'do the work');
    expect(decision.action).toBe('resend');

    // Dispatching once is safe and does NOT pass a vendor --session (none yet).
    const { spawn, spawns } = recordingSpawn({ replies: { 'do the work': COMPLETE_TURN }, fallback: [] });
    const c = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn });
    await drain(c, sessionId, 'do the work');
    await c.close();
    expect(spawns).toHaveLength(1);
    expect(spawns[0]!.args).not.toContain('--session');
    expect(spawns[0]!.args[spawns[0]!.args.indexOf('--dir') + 1]).toBe('C:\\repo\\worktrees\\impl-1');
    await b.close();
  });

  it('ambiguous post-dispatch restart never resends', async () => {
    const storeDir = await tempStoreDir();
    // The child acknowledges the session (session.created) and then hangs: the
    // dispatch landed but no outcome was recorded.
    const a = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn: spawnScript({ replies: { 'ambiguous work': [sessionCreated('ses_v1')] }, fallback: [] }) });
    const { sessionId } = await a.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    const store = new FileSessionStore(storeDir);
    const parsed = JSON.parse(sessionId) as { opId: string };
    const loop = (async () => { for await (const _ of a.send(sessionId, 'ambiguous work')) { /* drain */ } })();
    await waitFor(() => store.load(parsed.opId)?.dispatchState === 'delivered');
    await a.close();
    await loop.catch(() => undefined);

    const b = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir });
    expect(await b.hasDelivered(sessionId)).toBe(true);
    const decision = await b.decideRestart(sessionId, 'ambiguous work');
    expect(decision.action).toBe('ask-operator');
    expect(decision.action).not.toBe('resend');
    await b.close();
  });

  it('confirmed completed session reconciles without dispatching again', async () => {
    const storeDir = await tempStoreDir();
    const a = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn: spawnScript({ replies: { 'finish fully': COMPLETE_TURN }, fallback: [] }) });
    const { sessionId } = await a.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    await drain(a, sessionId, 'finish fully');
    await a.close();

    const { spawn, spawns } = recordingSpawn({ replies: {}, fallback: [] });
    const b = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn });
    const decision = await b.decideRestart(sessionId, 'finish fully');
    expect(decision.action).toBe('record-completed');
    expect(spawns).toHaveLength(0);
    await b.close();
  });

  it('cancellation after restart targets the original provider session', async () => {
    const storeDir = await tempStoreDir();
    const { spawn, records } = killRecordingSpawn({ 'hang one': [sessionCreated('ses_1')], 'hang two': [sessionCreated('ses_2')] });
    const adapter = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', sessionStoreDir: storeDir, spawn });
    const one = await adapter.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    const two = await adapter.createSession({ cwd: 'C:\\repo\\worktrees\\impl-1' });
    const loopOne = (async () => { for await (const _ of adapter.send(one.sessionId, 'hang one')) { /* drain */ } })();
    const loopTwo = (async () => { for await (const _ of adapter.send(two.sessionId, 'hang two')) { /* drain */ } })();
    // Both children must be spawned and running (they acknowledge the session
    // and then hang) before cancellation.
    await waitFor(() => records.length === 2);

    await adapter.cancel(one.sessionId);
    await loopOne;
    expect(records[0]!.kills).toBe(1);
    expect(records[1]!.kills).toBe(0);

    await adapter.cancel(two.sessionId);
    await loopTwo;
    expect(records[1]!.kills).toBe(1);
    await adapter.close();
  });

  it('declares session resume and restart reconciliation unsupported for the installed version', async () => {
    const adapter = new OpenCodeAdapter({ id: 'opencode' });
    const declared = adapter.declaredCapabilities();
    expect(declared.find((entry) => entry.point === 'session-resume-inspection')).toMatchObject({ supported: false });
    expect(declared.find((entry) => entry.point === 'restart-reconciliation')).toMatchObject({ supported: false });
    expect(adapter.capabilities()).toMatchObject({ restartSafe: false, operatorQuestions: false });
  });
});
