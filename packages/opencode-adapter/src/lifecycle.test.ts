import { describe, expect, it } from 'vitest';
import { lifecycleSuite, PROVIDER_CONTRACT_POINTS } from '@review-workspace/conductor-core';
import { OpenCodeAdapter } from './adapter.js';
import { spawnScript } from './test-support/fake-cli.js';

const PROMPT = 'do the thing';
const QUESTION = 'ask me to confirm';
const ANSWER = 'yes, confirmed';
const CANCEL = 'run forever';

function opencodeDriver() {
  const script = {
    replies: {
      [PROMPT]: [
        JSON.stringify({ type: 'session.created', sessionID: 'ses_abc123', project: 'C:\\work', agent: 'build', model: { provider: 'opencode', model: 'gpt-5-codex' } }),
        JSON.stringify({ type: 'message.part.updated', sessionID: 'ses_abc123', messageID: 'm1', partID: 'p1', part: { type: 'text', text: 'work' } }),
        JSON.stringify({ type: 'done', sessionID: 'ses_abc123', cost: 0.001, tokens: 100 }),
      ],
      [QUESTION]: [
        JSON.stringify({ type: 'session.created', sessionID: 'ses_q1', project: 'C:\\work', agent: 'build', model: {} }),
        JSON.stringify({ type: 'done', sessionID: 'ses_q1', cost: 0 }),
      ],
      [ANSWER]: [
        JSON.stringify({ type: 'session.created', sessionID: 'ses_q1', project: 'C:\\work', agent: 'build', model: {} }),
        JSON.stringify({ type: 'done', sessionID: 'ses_q1', cost: 0 }),
      ],
    },
    fallback: [],
  };
  const adapter = new OpenCodeAdapter({ id: 'opencode', model: 'opencode/gpt-5-codex', spawn: spawnScript(script) });
  return {
    adapter,
    messages: { prompt: PROMPT, questionPrompt: QUESTION, answer: ANSWER, cancelPrompt: CANCEL },
    cleanup: async () => adapter.close(),
  };
}

describe('OpenCode adapter lifecycle contract (protocol simulation)', async () => {
  // The headless run surface applies configured permission rules instead of
  // emitting operator questions; the absence is declared and the suite skips
  // the question path with a visible reason.
  await lifecycleSuite(opencodeDriver, { supportsQuestions: false });
});

describe('OpenCode declared capabilities', () => {
  it('declares the full twelve-point contract with every absence explained', () => {
    const adapter = new OpenCodeAdapter({ id: 'opencode' });
    const declared = adapter.declaredCapabilities();
    expect(declared.map((entry) => entry.point).sort()).toEqual([...PROVIDER_CONTRACT_POINTS].sort());
    for (const entry of declared) {
      if (!entry.supported) expect(entry.reason).toBeTruthy();
    }
    expect(declared.find((entry) => entry.point === 'permission-input-requests')).toMatchObject({ supported: false });
    expect(declared.find((entry) => entry.point === 'dynamic-model-discovery')).toMatchObject({ supported: true });
    // The installed 1.15.3 regression makes resume and restart reconciliation
    // unprovable; they must never be advertised as supported on the strength of
    // an in-process simulation.
    expect(declared.find((entry) => entry.point === 'session-resume-inspection')).toMatchObject({ supported: false });
    expect(declared.find((entry) => entry.point === 'restart-reconciliation')).toMatchObject({ supported: false });
    expect(adapter.capabilities()).toMatchObject({ restartSafe: false, operatorQuestions: false });
  });

  it('resolves the vendor session id from session.created and streams parts', async () => {
    const adapter = new OpenCodeAdapter({
      id: 'opencode',
      spawn: spawnScript({
        replies: {
          'do work': [
            JSON.stringify({ type: 'session.created', sessionID: 'ses_zz', project: 'C:\\work', agent: 'build', model: {} }),
            JSON.stringify({ type: 'message.part.updated', sessionID: 'ses_zz', messageID: 'm', partID: 'p', part: { type: 'text', text: 'hello' } }),
            JSON.stringify({ type: 'done', sessionID: 'ses_zz', cost: 0 }),
          ],
        },
        fallback: [],
      }),
    });
    const { sessionId } = await adapter.createSession({ cwd: 'C:\\work' });
    const events: Array<{ kind: string; text: string | undefined }> = [];
    for await (const event of adapter.send(sessionId, 'do work')) events.push({ kind: event.kind, text: event.text });
    expect(events.at(-1)?.kind).toBe('finished');
    expect(events.some((event) => event.text === 'hello')).toBe(true);
    await adapter.close();
  });

  it('maps an error event to a failed event', async () => {
    const adapter = new OpenCodeAdapter({
      id: 'opencode',
      spawn: spawnScript({
        replies: {
          'break': [
            JSON.stringify({ type: 'session.created', sessionID: 's', project: 'C:\\work', agent: 'build', model: {} }),
            JSON.stringify({ type: 'error', sessionID: 's', error: { message: 'model unavailable' } }),
          ],
        },
        fallback: [],
      }),
    });
    const { sessionId } = await adapter.createSession({ cwd: 'C:\\work' });
    const events: string[] = [];
    for await (const event of adapter.send(sessionId, 'break')) events.push(event.kind);
    expect(events.at(-1)).toBe('failed');
    await adapter.close();
  });
});

