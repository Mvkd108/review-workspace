import { describe, expect, it } from 'vitest';
import { lifecycleSuite, PROVIDER_CONTRACT_POINTS } from '@review-workspace/conductor-core';
import { ClaudeAdapter } from './adapter.js';
import { spawnScript } from './test-support/fake-cli.js';

const PROMPT = 'do the thing';
const QUESTION = 'ask me to confirm';
const ANSWER = 'yes, confirmed';
const CANCEL = 'run forever';

function streamJson(lines: string[]): string[] {
  return lines;
}

function claudeDriver(supportsQuestions: boolean) {
  const script = {
    replies: {
      [PROMPT]: streamJson([
        JSON.stringify({ type: 'system', subtype: 'init', session_id: 'claude-ses-1', tools: [] }),
        JSON.stringify({ type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'working' }] } }),
        JSON.stringify({ type: 'result', subtype: 'success', result: 'done', session_id: 'claude-ses-1', total_cost_usd: 0.001 }),
      ]),
      [QUESTION]: streamJson([
        JSON.stringify({ type: 'system', subtype: 'init', session_id: 'claude-ses-2', tools: [] }),
        JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', session_id: 'claude-ses-2' }),
      ]),
      [ANSWER]: streamJson([
        JSON.stringify({ type: 'system', subtype: 'init', session_id: 'claude-ses-2', tools: [] }),
        JSON.stringify({ type: 'result', subtype: 'success', result: 'answered', session_id: 'claude-ses-2' }),
      ]),
    },
    fallback: [],
  };
  const adapter = new ClaudeAdapter({ id: 'claude', model: 'claude-sonnet-4-5', spawn: spawnScript(script) });
  return {
    adapter,
    messages: { prompt: PROMPT, questionPrompt: QUESTION, answer: ANSWER, cancelPrompt: CANCEL },
    cleanup: async () => adapter.close(),
    supportsQuestions,
  };
}

describe('Claude Code adapter lifecycle contract (protocol simulation)', async () => {
  // The headless -p surface never emits operator questions; that absence is a
  // declared capability difference and the suite records it as a skip.
  await lifecycleSuite(() => claudeDriver(false), { supportsQuestions: false });
});

describe('Claude Code declared capabilities', () => {
  it('declares the full twelve-point contract with every absence explained', () => {
    const adapter = new ClaudeAdapter({ id: 'claude' });
    const declared = adapter.declaredCapabilities();
    expect(declared.map((entry) => entry.point).sort()).toEqual([...PROVIDER_CONTRACT_POINTS].sort());
    for (const entry of declared) {
      if (!entry.supported) expect(entry.reason).toBeTruthy();
    }
    expect(declared.find((entry) => entry.point === 'permission-input-requests')).toMatchObject({ supported: false });
    expect(declared.find((entry) => entry.point === 'dynamic-model-discovery')).toMatchObject({ supported: false });
    // The absent CLI leaves resume and restart reconciliation with no proven
    // executable path; they must never be advertised as supported on the
    // strength of an in-process simulation.
    expect(declared.find((entry) => entry.point === 'session-resume-inspection')).toMatchObject({ supported: false });
    expect(declared.find((entry) => entry.point === 'restart-reconciliation')).toMatchObject({ supported: false });
    expect(adapter.capabilities()).toMatchObject({ restartSafe: false, operatorQuestions: false });
  });

  it('resolves the vendor session id from the init event', async () => {
    const script = {
      replies: {
        'do work': [
          JSON.stringify({ type: 'system', subtype: 'init', session_id: 'claude-ses-7', tools: [] }),
          JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', session_id: 'claude-ses-7' }),
        ],
      },
      fallback: [],
    };
    const adapter = new ClaudeAdapter({ id: 'claude', spawn: spawnScript(script) });
    const { sessionId } = await adapter.createSession({ cwd: 'C:\\work' });
    const kinds: string[] = [];
    for await (const event of adapter.send(sessionId, 'do work')) kinds.push(event.kind);
    expect(kinds.at(-1)).toBe('finished');
    await adapter.close();
  });

  it('maps a result error to a failed event', async () => {
    const script = {
      replies: {
        'break': [
          JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', tools: [] }),
          JSON.stringify({ type: 'result', subtype: 'error_max_tokens', result: 'hit the limit', is_error: true }),
        ],
      },
      fallback: [],
    };
    const adapter = new ClaudeAdapter({ id: 'claude', spawn: spawnScript(script) });
    const { sessionId } = await adapter.createSession({ cwd: 'C:\\work' });
    const events: string[] = [];
    for await (const event of adapter.send(sessionId, 'break')) events.push(event.kind);
    expect(events.at(-1)).toBe('failed');
    await adapter.close();
  });
});

