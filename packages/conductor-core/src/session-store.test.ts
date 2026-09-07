import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessionIdentity } from './session-identity.js';
import { FileSessionStore, InMemorySessionStore } from './session-store.js';

function identity(opId: string) {
  return createSessionIdentity({
    kind: 'claude',
    opId,
    provider: 'anthropic',
    model: 'claude-sonnet-4-5',
    cwd: 'C:\\repo\\worktrees\\impl-1',
    capabilityVersion: 'claude-cli-0.0',
  });
}

describe('FileSessionStore durable boundary', () => {
  it('persists an identity that a fresh store instance can reload', () => {
    const dir = mkdtempSync(join(tmpdir(), 'session-store-'));
    try {
      const saved = identity('claude-op-1');
      const first = new FileSessionStore(dir);
      first.save(saved);
      // A brand-new store over the same directory is a fresh process boundary.
      const second = new FileSessionStore(dir);
      expect(second.load('claude-op-1')).toEqual(saved);
      expect(second.load('claude-op-2')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('overwrites on save and removes on remove', () => {
    const dir = mkdtempSync(join(tmpdir(), 'session-store-'));
    try {
      const store = new FileSessionStore(dir);
      const withVendor = { ...identity('claude-op-1'), vendorSessionId: 'ses_v1', dispatchState: 'delivered' as const };
      store.save(withVendor);
      expect(store.load('claude-op-1')?.vendorSessionId).toBe('ses_v1');
      store.remove('claude-op-1');
      expect(store.load('claude-op-1')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('InMemorySessionStore', () => {
  it('is simulation-only: fresh instances share nothing', () => {
    const store = new InMemorySessionStore();
    const saved = identity('claude-op-1');
    store.save(saved);
    expect(store.load('claude-op-1')).toEqual(saved);
    // A fresh in-memory store cannot see it — durable restarts must use a file store.
    expect(new InMemorySessionStore().load('claude-op-1')).toBeNull();
  });
});
