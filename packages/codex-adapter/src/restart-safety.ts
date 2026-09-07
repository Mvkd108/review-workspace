import type { CodexAdapter } from './adapter.js';

/**
 * Restart-safe delivery over the Codex protocol.
 *
 * The provider's thread is the natural idempotency identity: a message
 * delivered once exists as a `userMessage` turn in the durable thread. The
 * conductor records dispatch intent before sending; after a restart it asks
 * this module whether the provider actually has the message, and only resends
 * when it can prove it does not.
 */
export interface DispatchProbe {
  /** True when the provider thread already contains the exact message. */
  delivered: boolean;
  /** Whether the probe itself could be answered (provider reachable). */
  provable: boolean;
  reason?: string;
}

/**
 * Whether a message provably reached the provider session. `provable` is false
 * when the provider cannot be asked (disconnected, unauthenticated), in which
 * case the caller must surface the step for an operator decision instead of
 * resending.
 */
export async function probeDispatch(adapter: CodexAdapter, sessionId: string, message: string): Promise<DispatchProbe> {
  try {
    const delivered = await adapter.hasDelivered(sessionId, message);
    return { delivered, provable: true };
  } catch (error) {
    return {
      delivered: false,
      provable: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * The decision a restart may make about one dispatched step.
 *
 * - delivered and provably finished: the message landed and the provider turn
 *   ended; record the terminal outcome, never resend.
 * - delivered but still in progress (or interrupted): the message landed but
 *   the outcome is unproven — ask the operator.
 * - not delivered and provable: safe to resend.
 * - not provable: ask the operator. The launch contract names duplicate
 *   execution a failure, so an unknown outcome must never be guessed.
 */
export type RestartDecision =
  | { action: 'record-completed'; turnId: string; evidence: string }
  | { action: 'record-failed'; turnId: string; evidence: string }
  | { action: 'resend'; reason: string }
  | { action: 'ask-operator'; reason: string };

export async function decideRestart(adapter: CodexAdapter, sessionId: string, message: string): Promise<RestartDecision> {
  const probe = await probeDispatch(adapter, sessionId, message);
  if (!probe.provable) {
    return { action: 'ask-operator', reason: `The provider session ${sessionId} could not be inspected after restart (${probe.reason ?? 'unknown'}). The dispatch outcome is unproven and will not be guessed.` };
  }
  if (probe.delivered) {
    const inspection = await adapter.inspectSession(sessionId);
    const turn = [...inspection.turns].reverse().find((candidate) => candidate.userMessages.includes(message));
    if (turn === undefined) {
      return { action: 'ask-operator', reason: 'The provider reports the message but inspection could not name the turn; the outcome is unproven.' };
    }
    if (turn.status === 'completed') {
      return { action: 'record-completed', turnId: turn.id, evidence: `turn ${turn.id} completed with ${turn.agentMessages.length} agent message(s).` };
    }
    if (turn.status === 'failed') {
      return { action: 'record-failed', turnId: turn.id, evidence: `turn ${turn.id} failed: ${turn.error ?? 'no error detail'}` };
    }
    return {
      action: 'ask-operator',
      reason: `turn ${turn.id} is ${turn.status}: the message landed but the outcome is not terminal, so it must not be resent or claimed finished.`,
    };
  }
  return { action: 'resend', reason: `The provider session ${sessionId} does not contain the message, so resending cannot duplicate it.` };
}
