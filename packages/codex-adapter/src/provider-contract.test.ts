import { describe, expect, it } from 'vitest';
import { FakeAdapter, PROVIDER_CONTRACT_POINTS } from '@review-workspace/conductor-core';
import { CodexAdapter } from './adapter.js';

/**
 * The provider contract checklist, asserted for the adapters that live in this
 * package. Every adapter — Fake, Codex, OpenCode, and Claude — imports the same
 * `lifecycleSuite` and `PROVIDER_CONTRACT_POINTS` from conductor-core, and each
 * adapter package asserts its own declared capabilities. An absence is a real
 * capability difference surfaced with a reason, never a skipped test.
 */

describe('provider contract coverage', () => {
  const adapters = [
    ['FakeAdapter', () => new FakeAdapter({ id: 'fake', script: { replies: {} } })],
    ['CodexAdapter', () => new CodexAdapter({ id: 'codex', model: 'gpt-x' })],
  ] as const;

  it('every adapter declares all twelve contract points', () => {
    for (const [name, make] of adapters) {
      const declared = make().declaredCapabilities();
      expect(declared.map((entry) => entry.point).sort(), name).toEqual([...PROVIDER_CONTRACT_POINTS].sort());
    }
  });

  it('every declared absence carries a reason the operator can read', () => {
    for (const [name, make] of adapters) {
      for (const entry of make().declaredCapabilities()) {
        if (!entry.supported) expect(entry.reason, `${name}:${entry.point}`).toBeTruthy();
      }
    }
  });

  it('the Codex adapter supports everything the app-server protocol exposes', () => {
    const declared = new CodexAdapter({ id: 'codex', model: 'gpt-x' }).declaredCapabilities();
    expect(declared.filter((entry) => entry.point !== 'capability-reporting' && !entry.supported)).toEqual([]);
  });

  it('the fake declares its dev-tool absences instead of pretending', () => {
    const declared = new FakeAdapter({ id: 'fake', script: { replies: {} } }).declaredCapabilities();
    const absent = declared.filter((entry) => !entry.supported).map((entry) => entry.point);
    expect(absent).toEqual(['dynamic-model-discovery', 'health-diagnostics', 'restart-reconciliation']);
  });
});
