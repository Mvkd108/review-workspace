/**
 * A small, dependency-free retry helper with exponential backoff.
 *
 * The conductor talks to child processes and vendor providers where transient
 * failures (a mid-start disconnect, a rate limit, a brief socket error) are
 * expected rather than exceptional. Retrying those hides noise without masking
 * a genuine failure: backoff grows geometrically and is capped, so a broken
 * dependency is given up on quickly rather than spun on forever.
 *
 * Everything about the loop — the delay, the retry predicate, the attempt
 * callback — is injectable so it can be tested without real timers or a real
 * network, which is what keeps a retry policy reviewable after the fact.
 */

export interface RetryOptions {
  /** Total attempts *after* the first, i.e. the number of retries. Default 3. */
  retries?: number;
  /** Delay before the first retry, in milliseconds. Default 100. */
  baseDelayMs?: number;
  /** Upper bound on any single delay, in milliseconds. Default 30_000. */
  maxDelayMs?: number;
  /** Backoff growth factor; a delay is `baseDelayMs * factor ** attempt`. Default 2. */
  factor?: number;
  /** Decide whether an error is worth retrying. Defaults to retrying everything. */
  shouldRetry?: (error: unknown) => boolean;
  /** Delay implementation; injected so tests drive the clock instead of waiting. */
  sleep?: (ms: number) => Promise<void>;
  /** Observes each retry (error, one-based retry count, delay actually used). */
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
}

/**
 * Runs `operation`, retrying a failure (up to `options.retries` times) after a
 * delay that doubles every attempt and never exceeds `options.maxDelayMs`.
 *
 * The final failure is rethrown, so a caller that gives up can still surface
 * the concrete reason. Jitter is deliberately omitted: this loop retries
 * process-local calls, not a shared hot path, and determinism is worth more
 * here than thundering-herd protection.
 */
export async function retry<T>(operation: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const retries = options.retries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 100;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const factor = options.factor ?? 2;
  const shouldRetry = options.shouldRetry ?? (() => true);
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const onRetry = options.onRetry ?? (() => undefined);

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === retries || !shouldRetry(error)) throw error;
      const delayMs = Math.min(Math.floor(baseDelayMs * factor ** attempt), maxDelayMs);
      onRetry(error, attempt + 1, delayMs);
      await sleep(delayMs);
    }
  }
  throw lastError;
}
