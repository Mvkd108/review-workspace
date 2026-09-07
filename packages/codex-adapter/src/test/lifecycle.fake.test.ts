import { describe, it } from 'vitest';
import { FakeAdapter } from '@review-workspace/conductor-core';
import type { NormalizedEvent } from '@review-workspace/conductor-schema';
import { lifecycleSuite, type LifecycleFixture, type LifecycleMessages } from '@review-workspace/conductor-core';

const PROMPT = 'do the thing';
const QUESTION = 'ask me to confirm';
const ANSWER = 'yes, confirmed';
const CANCEL = 'run forever';

const iso = (): string => new Date().toISOString();

function output(text: string): NormalizedEvent {
  return { id: `${text}:out`, runId: '', stepId: '', at: iso(), kind: 'output', text };
}

/**
 * The deterministic driver: every message the lifecycle suite sends has a
 * scripted reply, and the answer path is exercised exactly the way the
 * executor uses it after a blocked run.
 */
function fakeDriver(): LifecycleFixture {
  const messages: LifecycleMessages = { prompt: PROMPT, questionPrompt: QUESTION, answer: ANSWER, cancelPrompt: CANCEL };
  const adapter = new FakeAdapter({
    id: 'fake',
    script: {
      replies: {
        [PROMPT]: { events: [output('working')] },
        [QUESTION]: { events: [output('before asking')], ending: 'question' },
        [ANSWER]: { events: [output('answered')] },
        [CANCEL]: { events: [], ending: 'never-finishes' },
      },
    },
  });
  return { adapter, messages, cleanup: async () => {} };
}

describe('lifecycle contract via FakeAdapter', async () => {
  await lifecycleSuite(fakeDriver);
});

