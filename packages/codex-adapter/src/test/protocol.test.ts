import { afterEach, describe, expect, it } from 'vitest';
import { CodexAdapter } from '../adapter.js';
import { classifyError, CodexDisconnectError } from '../index.js';
import { decideRestart } from '../restart-safety.js';
import { adapterFor, drainSend, launchProtocolServer, sleep, waitForEvent, type DrawnEvent } from '../test-support/harness.js';
import type { ProtocolScenario } from '../test-support/protocol-server.js';

const BASIC_TURN: ProtocolScenario['turn'] = [
  { op: 'delta', itemId: 'a1', text: 'hello' },
  { op: 'item', itemId: 'a1', type: 'agentMessage', text: 'hello' },
  { op: 'complete', status: 'completed' },
];

const MODELS: ProtocolScenario['models'] = [
  { id: 'gpt-5-test', isDefault: true, supportedReasoningEfforts: ['low', 'medium', 'high'] },
  { id: 'gpt-5-test-mini', supportedReasoningEfforts: ['low', 'medium'] },
];

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function adapterForCleanup(scenario: ProtocolScenario, overrides: Parameters<typeof adapterFor>[1] = {}) {
  const harness = await adapterFor(scenario, overrides);
  cleanups.push(harness.stop);
  return harness;
}

describe('model discovery and exact selection', () => {
  it('discovers models and preserves the exact provider ids and aliases', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: [] });
    const { models, entries } = await harness.adapter.discover();
    expect(models.map((model) => model.id)).toEqual(['gpt-5-test', 'gpt-5-test-mini']);
    expect(entries.map((entry) => entry.model)).toEqual(['gpt-5-test', 'gpt-5-test-mini']);
    expect(entries.map((entry) => entry.id)).toEqual(['codex:gpt-5-test', 'codex:gpt-5-test-mini']);
    expect(entries[0]!.displayName).toMatch(/Codex/);
  });

  it('verifies an exact model id and refuses an unavailable one', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: [] });
    expect((await harness.adapter.verifyModel('gpt-5-test-mini')).available).toBe(true);
    const missing = await harness.adapter.verifyModel('gpt-6-nonexistent');
    expect(missing.available).toBe(false);
    expect(missing.reason).toMatch(/not in the provider's model list/);
  });

  it('starts a session with exactly the model that was verified', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: [] });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const inspection = await harness.adapter.inspectSession(sessionId);
    // The server records the requested model on the thread; the adapter records
    // what the provider resolved.
    expect(harness.adapter.resolvedModel).toBe('gpt-5-test');
    expect(inspection.threadId).toBe(sessionId);
  });
});

describe('session start, resume, and inspection', () => {
  it('resumes an existing thread and reports what it contains', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: BASIC_TURN });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    await drainSend(harness.adapter, sessionId, 'make a change');

    await harness.adapter.resumeSession(sessionId);
    const inspection = await harness.adapter.inspectSession(sessionId);
    expect(inspection.turns.length).toBe(1);
    expect(inspection.turns[0]!.status).toBe('completed');
    expect(inspection.turns[0]!.userMessages).toEqual(['make a change']);
    expect(inspection.lastAgentMessage).toBe('hello');
  });
});

describe('event streaming', () => {
  it('streams output events and finishes with a terminal finished event', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: BASIC_TURN });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const events = await drainSend(harness.adapter, sessionId, 'reply hello');
    expect(events.map((event) => event.kind)).toEqual(['output', 'finished']);
    expect(events[0]!.text).toBe('hello');
  });

  it('surfaces a model reroute as an event so the selected model is never silently wrong', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [
        { op: 'reroute', from: 'gpt-5-test', to: 'gpt-5-test-mini', reason: 'load' },
        { op: 'complete', status: 'completed' },
      ],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const events = await drainSend(harness.adapter, sessionId, 'reroute me');
    expect(events.some((event) => event.text?.includes('rerouted the model from gpt-5-test to gpt-5-test-mini'))).toBe(true);
  });

  it('handles duplicate deltas and duplicate completions without double-applying', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [
        { op: 'delta', itemId: 'd1', text: 'hello' },
        { op: 'delta', itemId: 'd1', text: 'hello' },
        { op: 'item', itemId: 'd1', type: 'agentMessage', text: 'hello' },
        { op: 'item', itemId: 'd1', type: 'agentMessage', text: 'hello' },
        { op: 'complete', status: 'completed' },
      ],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const events = await drainSend(harness.adapter, sessionId, 'duplicate me');
    const outputs = events.filter((event) => event.kind === 'output');
    expect(outputs).toHaveLength(1);
    expect(outputs[0]!.text).toBe('hello');
    expect(events.filter((event) => event.kind === 'finished')).toHaveLength(1);
  });
});

describe('permission and user-input requests', () => {
  it('turns a command approval request into a permission-request event and accepts it', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [
        { op: 'permission', params: { command: 'git push', cwd: 'C:\\work', reason: 'publish' }, expectedDecision: 'accept' },
        { op: 'item', itemId: 'p1', type: 'commandExecution', command: 'git push', exitCode: 0 },
        { op: 'complete', status: 'completed' },
      ],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const request = await waitForEvent(harness.adapter, sessionId, 'run a command', (event) => event.kind === 'permission-request');
    expect(request.text).toMatch(/git push/);

    await drainSend(harness.adapter, sessionId, 'accept');
  });

  it('declines a permission request unless the operator explicitly accepts', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [
        { op: 'permission', params: { command: 'rm -rf /', cwd: 'C:\\work' }, expectedDecision: 'decline' },
        { op: 'complete', status: 'completed' },
      ],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const request = await waitForEvent(harness.adapter, sessionId, 'destructive command', (event) => event.kind === 'permission-request');
    expect(request.text).toMatch(/rm -rf/);

    await drainSend(harness.adapter, sessionId, 'decline');
  });

  it('surfaces a user-input question and answers it in the same session', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [
        { op: 'userInput', question: { id: 'q1', header: 'Scope', question: 'Which module?' }, expectedAnswer: 'auth' },
        { op: 'complete', status: 'completed' },
      ],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const question = await waitForEvent(harness.adapter, sessionId, 'which module', (event) => event.kind === 'question');
    expect(question.text).toMatch(/Which module\?/);

    const events = await drainSend(harness.adapter, sessionId, 'auth');
    expect(events.at(-1)?.kind).toBe('finished');
  });
});

describe('cancellation', () => {
  it('interrupts a running turn and ends the stream', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [{ op: 'delay', ms: 60_000 }, { op: 'complete', status: 'completed' }],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    let ended = false;
    const loop = (async () => {
      for await (const _ of harness.adapter.send(sessionId, 'long task')) { /* drain */ }
      ended = true;
    })();
    await sleep(150);
    await harness.adapter.cancel(sessionId);
    await loop;
    expect(ended).toBe(true);
    const inspection = await harness.adapter.inspectSession(sessionId);
    expect(inspection.turns[0]!.status).toBe('interrupted');
  });
});

describe('disconnect and reconnect', () => {
  it('fails the in-flight turn when the connection dies, then reconciles from the provider thread', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [
        { op: 'delta', itemId: 'd1', text: 'finished before exit' },
        { op: 'item', itemId: 'd1', type: 'agentMessage', text: 'finished before exit' },
        { op: 'complete', status: 'completed' },
        { op: 'exit' },
      ],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    let events: DrawnEvent[] = [];
    try {
      events = await drainSend(harness.adapter, sessionId, 'work then vanish');
    } catch {
      // The connection died; the run surfaces as failed or ends — either way
      // the provider thread is the authority now.
    }

    // A fresh adapter over the same durable state reconciles what happened.
    const second = await adapterForCleanup({ models: MODELS, turn: [] }, { statePath: harness.handle.statePath as string });
    const inspection = await second.adapter.inspectSession(sessionId);
    expect(inspection.turns[0]!.status).toBe('completed');
    expect(await second.adapter.hasDelivered(sessionId, 'work then vanish')).toBe(true);
    const decision = await decideRestart(second.adapter, sessionId, 'work then vanish');
    expect(decision.action).toBe('record-completed');
    if (decision.action === 'record-completed') expect(decision.evidence).toMatch(/completed/);
  });
});

describe('malformed events', () => {
  it('tolerates malformed lines and reports them as a diagnostic without dropping the session', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      malformedLines: ['this is not json', '{"unclosed": "yes'],
      turn: BASIC_TURN,
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const events = await drainSend(harness.adapter, sessionId, 'still works');
    expect(events.at(-1)?.kind).toBe('finished');
    expect(harness.adapter.malformedEventDiagnostic()?.kind).toBe('malformed-event');
  });
});

describe('unsupported capabilities and provider errors', () => {
  it('explains an unsupported model/list as a provider error', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      onRequest: [{ method: 'model/list', respond: 'error', error: { code: -32601, message: 'method not found: model/list' } }],
    });
    await expect(harness.adapter.discover()).rejects.toThrow();
    await expect(harness.adapter.diagnostics()).resolves.toMatchObject({ ok: false });
  });

  it('classifies an unauthenticated provider as unauthenticated', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      onRequest: [{ method: 'thread/start', respond: 'error', error: { code: -32000, message: 'unauthorized: invalid api key' } }],
      turn: [],
    });
    await expect(harness.adapter.createSession({ cwd: 'C:\\work' })).rejects.toThrow();
    try {
      await harness.adapter.createSession({ cwd: 'C:\\work' });
    } catch (error) {
      expect(classifyError(error).kind).toBe('unauthenticated');
    }
  });

  it('classifies an unsupported model as unsupported-model', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      onRequest: [{ method: 'thread/start', respond: 'error', error: { code: -32000, message: 'model not found: gpt-5.6-sol' } }],
      turn: [],
    });
    try {
      await harness.adapter.createSession({ cwd: 'C:\\work' });
      expect.unreachable();
    } catch (error) {
      expect(classifyError(error).kind).toBe('unsupported-model');
    }
  });

  it('surfaces an unsupported server request as declined and keeps the turn moving', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [
        { op: 'permission', method: 'item/tool/call', params: { tool: 'spawn-agent' }, expectedDecision: 'decline' },
        { op: 'complete', status: 'completed' },
      ],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const events = await drainSend(harness.adapter, sessionId, 'spawn an agent');
    expect(events.some((event) => event.text?.includes('declined'))).toBe(true);
    expect(events.at(-1)?.kind).toBe('finished');
  });
});

describe('restart windows', () => {
  it('before dispatch: nothing was sent, so resuming is safe', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: [] });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    await harness.adapter.close();

    const second = await adapterForCleanup({ models: MODELS, turn: []   }, { statePath: harness.handle.statePath as string });
    const decision = await decideRestart(second.adapter, sessionId, 'dispatch me');
    expect(decision.action).toBe('resend');
  });

  it('after dispatch before acknowledgement: the message landed but the outcome is unproven', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: BASIC_TURN,
      delayTurnStartResponseMs: 10_000,
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const loop = (async () => {
      for await (const _ of harness.adapter.send(sessionId, 'uncertain dispatch')) { /* drain */ }
    })();
    await sleep(200);
    await harness.adapter.close();
    await loop.catch(() => undefined);

    const second = await adapterForCleanup({ models: MODELS, turn: []   }, { statePath: harness.handle.statePath as string });
    expect(await second.adapter.hasDelivered(sessionId, 'uncertain dispatch')).toBe(true);
    const decision = await decideRestart(second.adapter, sessionId, 'uncertain dispatch');
    expect(decision.action).toBe('ask-operator');
  });

  it('after acknowledgement before completion: never resent, surfaced for a decision', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [{ op: 'delay', ms: 60_000 }, { op: 'complete', status: 'completed' }],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const loop = (async () => {
      for await (const _ of harness.adapter.send(sessionId, 'long running dispatch')) { /* drain */ }
    })();
    await sleep(250);
    await harness.adapter.close();
    await loop.catch(() => undefined);

    const second = await adapterForCleanup({ models: MODELS, turn: []   }, { statePath: harness.handle.statePath as string });
    const decision = await decideRestart(second.adapter, sessionId, 'long running dispatch');
    expect(decision.action).toBe('ask-operator');
    if (decision.action === 'ask-operator') expect(decision.reason).toMatch(/in progress|inProgress/);
  });

  it('after completion: the outcome is provable, so it records rather than resends', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: BASIC_TURN });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    await drainSend(harness.adapter, sessionId, 'finish fully');
    await harness.adapter.close();

    const second = await adapterForCleanup({ models: MODELS, turn: []   }, { statePath: harness.handle.statePath as string });
    const decision = await decideRestart(second.adapter, sessionId, 'finish fully');
    expect(decision.action).toBe('record-completed');
  });

  it('never resends a dispatched step whose outcome is unknown', async () => {
    // The guarantee the launch contract makes: duplicate execution is a
    // failure, so an unprovable dispatch must not be retried automatically.
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [{ op: 'delay', ms: 60_000 }, { op: 'complete', status: 'completed' }],
    });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const loop = (async () => {
      for await (const _ of harness.adapter.send(sessionId, 'ambiguous work')) { /* drain */ }
    })();
    await sleep(200);
    await harness.adapter.close();
    await loop.catch(() => undefined);

    const second = await adapterForCleanup({ models: MODELS, turn: []   }, { statePath: harness.handle.statePath as string });
    const decision = await decideRestart(second.adapter, sessionId, 'ambiguous work');
    expect(['ask-operator', 'record-completed']).toContain(decision.action);
    expect(decision.action).not.toBe('resend');
  });
});

describe('timeouts', () => {
  it('interrupts a turn that exceeds the configured deadline and reports a timeout', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      turn: [{ op: 'delay', ms: 60_000 }, { op: 'complete', status: 'completed' }],
    }, { turnTimeoutMs: 400 });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    const events = await drainSend(harness.adapter, sessionId, 'take forever');
    expect(events.at(-1)?.kind).toBe('failed');
    expect(events.at(-1)?.text).toMatch(/timeout/);
    const inspection = await harness.adapter.inspectSession(sessionId);
    expect(inspection.turns[0]!.status).toBe('interrupted');
  });

  it('classifies an unanswered request as a timeout diagnostic', async () => {
    const harness = await adapterForCleanup({
      models: MODELS,
      onRequest: [{ method: 'model/list', respond: 'delay-forever' }],
    }, { requestTimeoutMs: 300 });
    await expect(harness.adapter.discover()).rejects.toBeInstanceOf(CodexDisconnectError);
    try {
      await harness.adapter.discover();
    } catch (error) {
      const diagnostic = classifyError(error);
      expect(diagnostic.kind).toBe('timeout');
      expect(diagnostic.recoverable).toBe(true);
    }
  });
});

describe('adapter diagnostics', () => {
  it('reports a healthy adapter with the resolved model and no malformed events', async () => {
    const harness = await adapterForCleanup({ models: MODELS, turn: BASIC_TURN });
    const { sessionId } = await harness.adapter.createSession({ cwd: 'C:\\work' });
    await drainSend(harness.adapter, sessionId, 'healthy');
    const diagnostics = await harness.adapter.diagnostics();
    expect(diagnostics).toMatchObject({ ok: true, malformedEvents: 0 });
    expect(harness.adapter.resolvedModel).toBe('gpt-5-test');
  });
});
