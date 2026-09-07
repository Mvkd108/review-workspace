import { describe, expect, it } from 'vitest';
import { createSessionIdentity, decideRestartFromIdentity, isSessionIdentityOf, parseSessionIdentity, serializeSessionIdentity } from './session-identity.js';

function identity() {
  return createSessionIdentity({
    kind: 'opencode',
    opId: 'opencode-op-abc',
    provider: 'opencode',
    model: 'opencode/gpt-5-codex',
    cwd: 'C:\\repo\\worktrees\\impl-1',
    capabilityVersion: 'opencode-1.15.3',
  });
}

describe('session identity serialization', () => {
  it('round-trips through the serialized sessionId string', () => {
    const original = identity();
    const token = serializeSessionIdentity(original);
    const parsed = parseSessionIdentity(token);
    expect(parsed).toEqual(original);
  });

  it('rejects malformed tokens instead of guessing', () => {
    expect(parseSessionIdentity('not json')).toBeNull();
    expect(parseSessionIdentity('{"version":2,"kind":"opencode"}')).toBeNull();
    expect(parseSessionIdentity('{"version":1,"kind":"other"}')).toBeNull();
    expect(parseSessionIdentity('{"version":1,"kind":"opencode","opId":"","cwd":"c"}')).toBeNull();
    expect(parseSessionIdentity('{"version":1,"kind":"opencode","opId":"x","cwd":42}')).toBeNull();
  });

  it('distinguishes an identity of one provider from another', () => {
    const token = serializeSessionIdentity(identity());
    expect(isSessionIdentityOf('opencode', token)).toBe(true);
    expect(isSessionIdentityOf('claude', token)).toBe(false);
  });
});

describe('restart decision from durable identity', () => {
  it('never sent: resend is a safe first dispatch', () => {
    const decision = decideRestartFromIdentity({ ...identity(), dispatchState: 'pending' }, 'do it');
    expect(decision.action).toBe('resend');
  });

  it('sent but unacknowledged: outcome is unproven, never resend', () => {
    const decision = decideRestartFromIdentity({ ...identity(), dispatchState: 'sent' }, 'do it');
    expect(decision.action).toBe('ask-operator');
  });

  it('delivered but no terminal outcome: never resend', () => {
    const decision = decideRestartFromIdentity({ ...identity(), dispatchState: 'delivered' }, 'do it');
    expect(decision.action).toBe('ask-operator');
  });

  it('finished: record the proven outcome without dispatch', () => {
    const decision = decideRestartFromIdentity({ ...identity(), dispatchState: 'finished' }, 'do it');
    expect(decision.action).toBe('record-completed');
  });

  it('failed: record the proven failure without dispatch', () => {
    const decision = decideRestartFromIdentity({ ...identity(), dispatchState: 'failed' }, 'do it');
    expect(decision.action).toBe('record-failed');
  });
});
