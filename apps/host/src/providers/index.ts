import type { ProviderKind } from '@review-workspace/schema';
import { ClaudeCodeAdapter } from './claude-code.js';
import { CodexAdapter } from './codex.js';
import type { ProviderAdapter } from './types.js';

export type ProviderRegistry = ReadonlyMap<ProviderKind, ProviderAdapter>;

export function defaultProviders(): ProviderRegistry {
  return new Map<ProviderKind, ProviderAdapter>([
    ['claude-code', new ClaudeCodeAdapter()],
    ['codex', new CodexAdapter()],
  ]);
}

export type { ProviderAdapter } from './types.js';
export { ClaudeCodeAdapter, CodexAdapter };
