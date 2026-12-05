import type { ProviderKind, RuntimeMode, ThreadItem } from '@review-workspace/schema';

/** What the host needs to launch one turn of a provider. */
export interface TurnLaunch {
  program: string;
  args: string[];
  /** Written to the child's stdin, then stdin is closed. */
  stdin: string;
}

export interface TurnRequest {
  prompt: string;
  runtimeMode: RuntimeMode;
  model?: string;
  /** The provider session to create or resume. */
  sessionId?: string;
  /** True when `sessionId` already exists and the turn resumes it. */
  resume: boolean;
  /** The host's MCP server for this turn, launched through the stdio bridge. */
  mcp?: { command: string; args: string[]; configPath: string; env?: Record<string, string> };
}

/** The MCP server name agents see; tools appear as `mcp__workspace__<tool>` in Claude Code. */
export const MCP_SERVER_NAME = 'workspace';
/** The MCP tool Claude Code calls for a permission decision in supervised mode. */
export const APPROVAL_TOOL = 'approval_prompt';

/** What one line of provider output contributed. */
export interface ParsedLine {
  items: ThreadItem[];
  /** The provider's own session id, when the line reveals it. */
  sessionId?: string;
  /** Set when the line is the provider's own end-of-turn record. */
  finished?: { ok: boolean; detail?: string };
}

/**
 * The boundary translating a provider's native protocol into thread items.
 * An adapter: launch details and output parsing are
 * provider-specific; persistence, streaming, and lifecycle are not.
 */
export interface ProviderAdapter {
  readonly kind: ProviderKind;
  readonly displayName: string;
  /** Whether the host chooses the session id up front (Claude) or learns it from output (Codex). */
  readonly assignsSessionId: boolean;
  /** Whether the provider can route permission prompts to the host (supervised mode). */
  readonly supportsApprovals: boolean;
  launch(request: TurnRequest): TurnLaunch;
  parseLine(line: string): ParsedLine;
}

/** Tool output is capped before it is persisted so one noisy command cannot bloat the database. */
export const MAX_TOOL_OUTPUT = 16_000;

export function clip(text: string, limit = MAX_TOOL_OUTPUT): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}\n… ${text.length - limit} more characters not stored`;
}

export function oneLine(text: string, limit = 240): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1)}…`;
}

export function tryParse(line: string): Record<string, unknown> | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return undefined;
  try {
    const value: unknown = JSON.parse(trimmed);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
