import { describe } from 'vitest';
import { lifecycleSuite, type LifecycleFixture, type LifecycleMessages } from '@review-workspace/conductor-core';
import { adapterFor } from '../test-support/harness.js';
import type { ProtocolScenario } from '../test-support/protocol-server.js';

const PROMPT = 'do the thing';
const QUESTION = 'ask me to confirm';
const ANSWER = 'yes, confirmed';
const CANCEL = 'run forever';

/**
 * The Codex driver: the protocol test server plays the app-server, so the same
 * lifecycle suite that runs against the FakeAdapter now runs against the real
 * JSON-RPC wire code, model selection, thread persistence, and interruption.
 */
async function codexDriver(): Promise<LifecycleFixture> {
  const scenario: ProtocolScenario = {
    models: [{ id: 'gpt-test', isDefault: true, supportedReasoningEfforts: ['low', 'medium', 'high'] }],
    turn: [
      { op: 'delta', itemId: 'a1', text: 'ok' },
      { op: 'item', itemId: 'a1', type: 'agentMessage', text: 'ok' },
      { op: 'complete', status: 'completed' },
    ],
    turnScripts: [
      {
        matches: QUESTION,
        steps: [
          { op: 'userInput', question: { id: 'q1', header: '', question: 'Do you want to proceed?' }, expectedAnswer: ANSWER },
          { op: 'delta', itemId: 'a2', text: 'proceeding' },
          { op: 'item', itemId: 'a2', type: 'agentMessage', text: 'proceeding' },
          { op: 'complete', status: 'completed' },
        ],
      },
      { matches: CANCEL, steps: [{ op: 'delay', ms: 20_000 }, { op: 'complete', status: 'completed' }] },
    ],
  };
  const harness = await adapterFor(scenario, { model: 'gpt-test' });
  const messages: LifecycleMessages = { prompt: PROMPT, questionPrompt: QUESTION, answer: ANSWER, cancelPrompt: CANCEL };
  return { adapter: harness.adapter, messages, cleanup: harness.stop };
}

describe('lifecycle contract via CodexAdapter over the protocol server', async () => {
  await lifecycleSuite(codexDriver);
});

