/** A stable, distinguishable color per agent thread, used for provenance, replay, and the map. */
const PALETTE = ['#3d6fa6', '#b35a2e', '#4f8a3c', '#8a52a8', '#a87a12', '#2e8585', '#a8455f', '#5b6a7d'];

export function agentColor(threadId: string | undefined): string {
  if (!threadId) return '#9a9488';
  let hash = 0;
  for (const char of threadId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length]!;
}

/** "Agent 7c1e2a (claude-code)" → "7c1e2a". */
export function shortAgent(name: string | undefined): string {
  return name?.match(/Agent ([0-9a-f]{4,})/)?.[1] ?? name ?? 'agent';
}

export function providerName(provider: string | undefined): string {
  return provider === 'codex' ? 'Codex' : provider === 'claude-code' ? 'Claude Code' : provider ?? 'Agent';
}
