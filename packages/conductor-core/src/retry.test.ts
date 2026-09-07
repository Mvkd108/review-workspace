import { describe, expect, it } from 'vitest';
import { retry } from './retry.js';

/** Collects delays without waiting, so backoff is asserted directly. */
function sleeper(record: number[]): (ms: number) => Promise<void> {
  return async (ms) => { record.push(ms); };
}

describe('retry with exponential backoff', () => {
  it('returns the first success without backing off', async () => {
    const delays: number[] = [];
    const result = await retry(() => Promise.resolve('ok'), { sleep: sleeper(delays) });
    expect(result).toBe('ok');
    expect(delays).toEqual([]);
  });

  it('retries a transient failure and then succeeds', async () => {
    let calls = 0;
    const delays: number[] = [];
    const result = await retry(
      () => {
        calls += 1;
        if (calls < 3) return Promise.reject(new Error('boom'));
        return Promise.resolve('recovered');
      },
      { sleep: sleeper(delays) },
    );
    expect(result).toBe('recovered');
    expect(calls).toBe(3);
    expect(delays).toEqual([100, 200]);
  });

  it('doubles the backoff and honours the cap', async () => {
    const delays: number[] = [];
    await retry(() => Promise.reject(new Error('nope')), {
      retries: 10,
      baseDelayMs: 100,
      maxDelayMs: 500,
      sleep: sleeper(delays),
    }).catch(() => undefined);
    // 100, 200, 400, 500 (capped), 500, ...
    expect(delays.slice(0, 5)).toEqual([100, 200, 400, 500, 500]);
  });

  it('gives up after the retry budget and rethrows the last error', async () => {
    const error = new Error('persistent');
    let calls = 0;
    let delayCount = 0;
    await expect(
      retry(
        () => {
          calls += 1;
          return Promise.reject(error);
        },
        { retries: 2, sleep: async () => { delayCount += 1; } },
      ),
    ).rejects.toBe(error);
    expect(calls).toBe(3);
    expect(delayCount).toBe(2);
  });

  it('never retries an error the predicate refuses', async () => {
    let calls = 0;
    const delays: number[] = [];
    await expect(
      retry(
        () => {
          calls += 1;
          return Promise.reject(new Error('unrecoverable'));
        },
        { shouldRetry: () => false, sleep: sleeper(delays) },
      ),
    ).rejects.toThrow('unrecoverable');
    expect(calls).toBe(1);
    expect(delays).toEqual([]);
  });

  it('reports each retry through onRetry with its attempt and delay', async () => {
    const seen: Array<{ attempt: number; delayMs: number }> = [];
    await retry(() => Promise.reject(new Error('x')), {
      retries: 2,
      sleep: async () => undefined,
      onRetry: (_error, attempt, delayMs) => { seen.push({ attempt, delayMs }); },
    }).catch(() => undefined);
    expect(seen).toEqual([
      { attempt: 1, delayMs: 100 },
      { attempt: 2, delayMs: 200 },
    ]);
  });
});
