import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CodexAdapter } from '../dist/index.js';
import { boundedIdentifier, classifyError } from '../dist/index.js';

/**
 * Real dogfood runs: a batch of genuine Codex prompt executions across two real
 * projects, recording the matrix cells that depend on a live provider. Every
 * prompt is harmless and the record below is real, never a simulation.
 */

interface DogfoodResult {
  project: string;
  cell: string;
  model: string;
  outcome: 'complete' | 'failed' | 'cancelled' | 'unavailable' | 'permission-accepted' | 'blocked';
  sessionId: string | null;
  notes: string[];
}

const PROJECTS = [
  'C:\\Users\\madha\\projects\\muesli',
  'C:\\Users\\madha\\projects\\review-workspace',
];

const CONFIG = [{ key: 'service_tier', value: '"fast"' }];

const results: DogfoodResult[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function record(entry: DogfoodResult): void {
  results.push(entry);
  console.log(`[${entry.outcome}] ${entry.cell} @ ${entry.model} (${entry.project.split('\\').at(-1)}) session=${entry.sessionId ?? '—'}${entry.notes.length ? ' · ' + entry.notes.join('; ') : ''}`);
}

async function runCell(project: string, cell: string, model: string, prompt: string, options: {
  approvalPolicy?: 'never' | 'on-request';
  cancelMs?: number;
  sandbox?: 'read-only' | 'workspace-write';
  reasoningEffort?: string;
} = {}): Promise<void> {
  const adapter = new CodexAdapter({
    id: `codex:${model}`,
    model,
    sandbox: options.sandbox ?? 'read-only',
    approvalPolicy: options.approvalPolicy ?? 'never',
    configOverrides: CONFIG,
    ...(options.reasoningEffort === undefined ? {} : { reasoningEffort: options.reasoningEffort }),
  });
  try {
    const verified = await adapter.verifyModel(model);
    if (!verified.available) {
      record({ project, cell, model, outcome: 'unavailable', sessionId: null, notes: [verified.reason ?? 'model unavailable'] });
      await adapter.close();
      return;
    }
    const { sessionId } = await adapter.createSession({ cwd: project });
    const events: string[] = [];
    let cancelled = false;
    const drain = (async () => {
      for await (const event of adapter.send(sessionId, prompt)) {
        events.push(event.kind);
        if (event.kind === 'permission-request') {
          // The operator accepts; the decision continues the same session.
          await adapter.send(sessionId, 'accept');
        }
      }
    })();
    if (options.cancelMs !== undefined) {
      await sleep(options.cancelMs);
      await adapter.cancel(sessionId);
      cancelled = true;
    }
    await drain;
    if (events.includes('failed')) {
      record({ project, cell, model, outcome: 'failed', sessionId: boundedIdentifier(sessionId), notes: [] });
    } else if (cancelled && !events.includes('finished')) {
      record({ project, cell, model, outcome: 'cancelled', sessionId: boundedIdentifier(sessionId), notes: [] });
    } else if (events.includes('permission-request')) {
      record({ project, cell, model, outcome: 'permission-accepted', sessionId: boundedIdentifier(sessionId), notes: ['permission request surfaced and accepted'] });
    } else {
      record({ project, cell, model, outcome: 'complete', sessionId: boundedIdentifier(sessionId), notes: [`${events.filter((k) => k === 'output').length} output events`] });
    }
  } catch (error) {
    const diagnostic = classifyError(error);
    record({ project, cell, model, outcome: 'blocked', sessionId: null, notes: [diagnostic.message] });
  } finally {
    await adapter.close();
  }
}

async function main(): Promise<void> {
  console.log('=== Real Codex dogfood runs ===');
  const [projA, projB] = PROJECTS;

  // Success + named-model routing across both projects.
  await runCell(projA, 'named-model routing', 'gpt-5.4-mini', 'Reply with exactly: ok', { reasoningEffort: 'low' });
  await runCell(projB, 'named-model routing', 'gpt-5.5', 'Reply with exactly: ok', { reasoningEffort: 'low' });
  await runCell(projA, 'planner/implementer separation (single prompt)', 'gpt-5.4-mini', 'Describe in one sentence how you would add a retry to an HTTP client.', { reasoningEffort: 'medium' });

  // Model unavailable.
  await runCell(projA, 'model unavailable', 'gpt-6-nonexistent', 'Reply with exactly: ok');

  // Permission request: a write prompt in workspace-write mode with on-request.
  await runCell(projB, 'permission request', 'gpt-5.4-mini', 'Create a file dogfood-permission.txt containing ok in this directory.', { sandbox: 'workspace-write', approvalPolicy: 'on-request' });

  // Cancellation.
  await runCell(projB, 'cancellation', 'gpt-5.4-mini', 'Write a long essay about retries, taking your time.', { cancelMs: 3000 });

  // Host restart reconciliation: send a prompt, then a fresh adapter resumes.
  const restartModel = 'gpt-5.4-mini';
  const adapter = new CodexAdapter({ id: 'codex-restart', model: restartModel, sandbox: 'read-only', approvalPolicy: 'never', configOverrides: CONFIG });
  const { sessionId } = await adapter.createSession({ cwd: projA });
  const events: string[] = [];
  for await (const event of adapter.send(sessionId, 'Reply with exactly: ok')) events.push(event.kind);
  await adapter.close();
  const restarted = new CodexAdapter({ id: 'codex-restart', model: restartModel, sandbox: 'read-only', approvalPolicy: 'never', configOverrides: CONFIG });
  await restarted.resumeSession(sessionId);
  const delivered = await restarted.hasDelivered(sessionId, 'Reply with exactly: ok');
  await restarted.close();
  record({
    project: projA, cell: 'host restart reconciliation', model: restartModel,
    outcome: delivered && events.includes('finished') ? 'complete' : 'failed',
    sessionId: boundedIdentifier(sessionId),
    notes: [`hasDelivered=${delivered}`],
  });

  console.log(`\n=== summary ===`);
  const byOutcome = new Map<string, number>();
  for (const entry of results) byOutcome.set(entry.outcome, (byOutcome.get(entry.outcome) ?? 0) + 1);
  console.log(JSON.stringify({ runs: results.length, byOutcome: Object.fromEntries(byOutcome) }, null, 2));
}

void main();
