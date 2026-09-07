import type { AgentAdapter } from '@review-workspace/conductor-core';

/**
 * The reusable adapter lifecycle contract. It runs unchanged against the
 * scripted FakeAdapter and against the Codex adapter backed by the protocol
 * test server, so the mechanism and the vendor adapter prove the same surface.
 *
 * Vitest is imported lazily, inside the function: this suite is re-exported
 * from conductor-core's public index, and a static top-level `import` from
 * 'vitest' would force plain-Node consumers of the package to load vitest at
 * module evaluation (which crashes outside a vitest worker). The suite only
 * ever runs under vitest, so the lazy import is exactly when it is needed.
 */

export interface LifecycleMessages {
  /** Completes normally. */
  prompt: string;
  /** Yields a question and then waits for an answer in the same session. */
  questionPrompt: string;
  /** Continues the questioned turn. */
  answer: string;
  /** Stays running until cancelled. */
  cancelPrompt: string;
}

export interface LifecycleFixture {
  adapter: AgentAdapter;
  messages: LifecycleMessages;
  cleanup: () => Promise<void>;
}

export interface LifecycleSuiteOptions {
  /** False when the backend's headless surface never emits operator questions:
   *  a declared capability difference, surfaced as a skipped test with a reason
   *  rather than hidden as success. */
  supportsQuestions?: boolean;
}

export type LifecycleFactory = () => LifecycleFixture | Promise<LifecycleFixture>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function lifecycleSuite(factory: LifecycleFactory, options: LifecycleSuiteOptions = {}): Promise<void> {
  const { describe, expect, it } = await import('vitest');
  const supportsQuestions = options.supportsQuestions ?? true;
  describe('adapter lifecycle contract', () => {
    it('creates a session with an id', async () => {
      const fixture = await factory();
      const { sessionId } = await fixture.adapter.createSession({ cwd: 'C:\\work' });
      expect(sessionId).toBeTruthy();
      await fixture.cleanup();
    });

    it('streams a completed turn with a terminal finished event', async () => {
      const fixture = await factory();
      const { sessionId } = await fixture.adapter.createSession({ cwd: 'C:\\work' });
      const kinds: string[] = [];
      for await (const event of fixture.adapter.send(sessionId, fixture.messages.prompt)) {
        kinds.push(event.kind);
      }
      expect(kinds.filter((kind) => kind === 'output').length).toBeGreaterThan(0);
      expect(kinds.at(-1)).toBe('finished');
      await fixture.cleanup();
    });

    if (!supportsQuestions) {
      it.skip('surfaces a question and continues after the answer (capability difference: this backend headless surface does not emit operator questions)', () => undefined);
    } else {
      it('surfaces a question and continues in the same session after the answer', async () => {
        const fixture = await factory();
        const { sessionId } = await fixture.adapter.createSession({ cwd: 'C:\\work' });
        const first = fixture.adapter.send(sessionId, fixture.messages.questionPrompt)[Symbol.asyncIterator]();
        let sawQuestion = false;
        for (;;) {
          const next = await first.next();
          if (next.done) break;
          if (next.value.kind === 'question') {
            sawQuestion = true;
            break;
          }
        }
        expect(sawQuestion).toBe(true);

        // The answer continues the same provider session; nothing is resent.
        const resumed: string[] = [];
        for await (const event of fixture.adapter.send(sessionId, fixture.messages.answer)) {
          resumed.push(event.kind);
        }
        expect(resumed.at(-1)).toBe('finished');
        await fixture.cleanup();
      });
    }

    it('cancels a running turn', async () => {
      const fixture = await factory();
      const { sessionId } = await fixture.adapter.createSession({ cwd: 'C:\\work' });
      let ended = false;
      const loop = (async () => {
        for await (const _ of fixture.adapter.send(sessionId, fixture.messages.cancelPrompt)) {
          // draining
        }
        ended = true;
      })();
      await sleep(150);
      await fixture.adapter.cancel(sessionId);
      await loop;
      expect(ended).toBe(true);
      await fixture.cleanup();
    });

    it('resumes an existing session and keeps it usable', async () => {
      const fixture = await factory();
      const { sessionId } = await fixture.adapter.createSession({ cwd: 'C:\\work' });
      await fixture.adapter.resumeSession(sessionId);
      const kinds: string[] = [];
      for await (const event of fixture.adapter.send(sessionId, fixture.messages.prompt)) {
        kinds.push(event.kind);
      }
      expect(kinds.at(-1)).toBe('finished');
      await fixture.cleanup();
    });
  });
}
