import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CodexAdapter } from '../adapter.js';
import type { ProtocolScenario } from './protocol-server.js';

const LAUNCHER = fileURLToPath(new URL('./launcher.ts', import.meta.url));

export interface ProtocolServerHandle {
  codexExecutable: string;
  /** Passed to the adapter so a spawned client talks to this scripted server. */
  spawn: (command: string, args: readonly string[]) => ChildProcess;
  scenarioPath: string;
  /** Shared across handles to simulate host restarts against the same store. */
  statePath: string | null;
  cleanup: () => Promise<void>;
}

/**
 * Writes the scenario to a temp file and returns a spawn the adapter can use.
 * Pass the same `statePath` to a second handle to simulate a restart against
 * the same durable provider store.
 */
export async function launchProtocolServer(
  scenario: ProtocolScenario,
  options: { statePath?: string; sharedTempDir?: string } = {},
): Promise<ProtocolServerHandle> {
  const tempDir = options.sharedTempDir ?? await mkdtemp(path.join(os.tmpdir(), 'codex-protocol-'));
  const scenarioPath = path.join(tempDir, 'scenario.json');
  await writeFile(scenarioPath, JSON.stringify(scenario), 'utf8');
  const statePath = options.statePath === undefined
    ? path.join(tempDir, 'state.json')
    : options.statePath;
  const spawnServer: ProtocolServerHandle['spawn'] = () => spawn(
    process.execPath,
    [LAUNCHER, '--scenario', scenarioPath, '--state', statePath],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  return {
    codexExecutable: process.execPath,
    spawn: spawnServer,
    scenarioPath,
    statePath,
    cleanup: async () => {
      if (options.sharedTempDir === undefined) {
        await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
      }
    },
  };
}

export interface AdapterHarness {
  adapter: CodexAdapter;
  handle: ProtocolServerHandle;
  stop: () => Promise<void>;
}

/** Builds a CodexAdapter pointed at the scripted protocol server. */
export async function adapterFor(
  scenario: ProtocolScenario,
  overrides: { model?: string; statePath?: string; reasoningEffort?: string; turnTimeoutMs?: number; requestTimeoutMs?: number; sandbox?: string } = {},
): Promise<AdapterHarness> {
  const handle = await launchProtocolServer(scenario, overrides.statePath === undefined ? {} : { statePath: overrides.statePath });
  const adapter = new CodexAdapter({
    id: `codex:${overrides.model ?? scenario.models[0]?.id ?? 'default'}`,
    model: overrides.model ?? scenario.models[0]?.id ?? 'default',
    codexExecutable: handle.codexExecutable,
    spawn: handle.spawn,
    ...(overrides.reasoningEffort === undefined ? {} : { reasoningEffort: overrides.reasoningEffort as never }),
    ...(overrides.sandbox === undefined ? {} : { sandbox: overrides.sandbox as never }),
    ...(overrides.turnTimeoutMs === undefined ? {} : { turnTimeoutMs: overrides.turnTimeoutMs }),
    ...(overrides.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: overrides.requestTimeoutMs }),
  });
  return {
    adapter,
    handle,
    stop: async () => {
      await adapter.close();
      await handle.cleanup();
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface DrawnEvent {
  kind: string;
  text: string | undefined;
}

/** Drains an adapter send() until it ends, returning the events. */
export async function drainSend(adapter: CodexAdapter, sessionId: string, message: string): Promise<DrawnEvent[]> {
  const events: DrawnEvent[] = [];
  for await (const event of adapter.send(sessionId, message)) {
    events.push({ kind: event.kind, text: event.text });
  }
  return events;
}

/** Waits until the send() stream yields an event matching a predicate. */
export async function waitForEvent(
  adapter: CodexAdapter,
  sessionId: string,
  message: string,
  predicate: (event: DrawnEvent) => boolean,
  timeoutMs = 5_000,
): Promise<DrawnEvent> {
  const deadline = Date.now() + timeoutMs;
  for await (const event of adapter.send(sessionId, message)) {
    const drawn: DrawnEvent = { kind: event.kind, text: event.text };
    if (predicate(drawn)) return drawn;
    if (Date.now() > deadline) throw new Error('Timed out waiting for a matching event.');
  }
  throw new Error('The send stream ended before a matching event appeared.');
}

export { sleep };
