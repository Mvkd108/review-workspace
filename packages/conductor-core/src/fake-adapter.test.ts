import { describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '@review-workspace/conductor-schema';
import { FakeAdapter } from './fake-adapter.js';

const event = (id: string, kind: NormalizedEvent['kind'], text: string): NormalizedEvent => ({
  id,
  runId: 'run-1',
  stepId: 'step-1',
  at: '2026-09-03T00:00:00.000Z',
  kind,
  text,
});

describe('FakeAdapter', () => {
  it('yields the scripted events and then a finished terminal event', async () => {
    const output = event('evt-1', 'output', 'progress line');
    const adapter = new FakeAdapter({
      id: 'fake',
      script: { replies: { build: { events: [output] } } },
    });
    const seen: NormalizedEvent[] = [];
    for await (const received of adapter.send('session-1', 'build')) {
      seen.push(received);
    }
    expect(seen.map((received) => received.kind)).toEqual(['output', 'finished']);
    expect(seen[0]).toBe(output);
  });

  it('applies the configured delay before each event and defaults it to zero elsewhere', async () => {
    const delayMs = 25;
    const slow = new FakeAdapter({
      id: 'slow',
      script: {
        replies: {
          work: { events: [event('evt-1', 'output', 'line')], delayMs },
        },
      },
    });
    const started = performance.now();
    const kinds: NormalizedEvent['kind'][] = [];
    for await (const received of slow.send('session-1', 'work')) {
      kinds.push(received.kind);
    }
    const elapsed = performance.now() - started;
    expect(kinds).toEqual(['output', 'finished']);
    // A lower bound only: the terminal event is delayed too, so a reply with
    // one scripted event must span at least two delays.
    expect(elapsed).toBeGreaterThanOrEqual(2 * delayMs);
  });

  it('can emit a question event instead of finishing', async () => {
    const adapter = new FakeAdapter({
      id: 'fake',
      script: {
        replies: {
          ask: { events: [event('evt-1', 'output', 'here is the diff')], ending: 'question' },
        },
      },
    });
    const kinds: NormalizedEvent['kind'][] = [];
    for await (const received of adapter.send('session-1', 'ask')) {
      kinds.push(received.kind);
    }
    expect(kinds).toEqual(['output', 'question']);
    expect(kinds).not.toContain('finished');
  });

  it('can emit a failed event', async () => {
    const adapter = new FakeAdapter({
      id: 'fake',
      script: {
        replies: {
          break: { events: [event('evt-1', 'output', 'attempting')], ending: 'failed' },
        },
      },
    });
    const kinds: NormalizedEvent['kind'][] = [];
    for await (const received of adapter.send('session-1', 'break')) {
      kinds.push(received.kind);
    }
    expect(kinds).toEqual(['output', 'failed']);
  });

  it('never finishes until cancelled, then returns without throwing', async () => {
    const adapter = new FakeAdapter({
      id: 'fake',
      script: {
        replies: {
          run: { events: [event('evt-1', 'started', 'go')], ending: 'never-finishes' },
        },
      },
    });
    const iterator = adapter.send('session-1', 'run');
    const first = await iterator.next();
    expect(first.value?.kind).toBe('started');
    await adapter.cancel('session-1');
    const second = await iterator.next();
    expect(second.done).toBe(true);
  });

  it('records every method invocation in order', async () => {
    const adapter = new FakeAdapter({
      id: 'fake',
      script: { replies: { hello: { events: [event('evt-1', 'output', 'hi')] } } },
    });
    adapter.capabilities();
    const created = await adapter.createSession({ cwd: '/tmp/project' });
    await adapter.resumeSession(created.sessionId);
    for await (const received of adapter.send(created.sessionId, 'hello')) {
      void received;
    }
    await adapter.cancel(created.sessionId);
    expect(adapter.calls).toEqual([
      { method: 'capabilities', args: [] },
      { method: 'createSession', args: [{ cwd: '/tmp/project' }] },
      { method: 'resumeSession', args: [created.sessionId] },
      { method: 'send', args: [created.sessionId, 'hello'] },
      { method: 'cancel', args: [created.sessionId] },
    ]);
  });
});
