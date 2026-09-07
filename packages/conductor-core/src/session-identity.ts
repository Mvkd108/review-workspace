/**
 * The durable session identity model shared by the adapters.
 *
 * A provider session must survive a host-process restart. The conductor's run
 * store persists a step's `sessionId` as a string; for adapters whose vendor
 * session id is only known after the first prompt (OpenCode `run`, Claude
 * `-p`), that string is this serialized identity. The identity explicitly
 * distinguishes the local operation id (a handle meaningful only to this
 * adapter) from the vendor session id (meaningful only to the provider),
 * records the exact worktree, model, and configuration the session was created
 * with, and tracks dispatch state so a restart can decide what it may safely
 * do instead of guessing.
 */

export const SESSION_IDENTITY_VERSION = 1 as const;

export type DispatchState = 'pending' | 'sent' | 'delivered' | 'finished' | 'failed';

export interface SessionIdentity {
  version: typeof SESSION_IDENTITY_VERSION;
  /** Adapter family; a session of one kind must never reach another adapter. */
  kind: 'opencode' | 'claude';
  /** Local operation identifier; the durable handle the run store keeps. */
  opId: string;
  /** Vendor provider, e.g. `opencode` or `anthropic`. */
  provider: string;
  /** Exact vendor model id the session was created with. */
  model: string;
  /** Exact assigned project/worktree path. Never derived from `process.cwd()`. */
  cwd: string;
  /** Vendor session id, resolved from the first provider event; null until known. */
  vendorSessionId: string | null;
  /** Configuration the session was created with (reasoning effort, mode, ...). */
  config: Record<string, string | number | boolean | null>;
  createdAt: string;
  lastObservedAt: string;
  /**
   * How far the dispatch got, recorded by the adapter itself:
   * `pending` created but nothing sent · `sent` send begun · `delivered` the
   * provider acknowledged the session · `finished`/`failed` terminal.
   */
  dispatchState: DispatchState;
  /** Provider capability/version snapshot at creation, e.g. `opencode-1.15.3`. */
  capabilityVersion: string;
}

export interface SessionIdentityInput {
  kind: SessionIdentity['kind'];
  opId: string;
  provider: string;
  model: string;
  cwd: string;
  vendorSessionId?: string | null;
  config?: SessionIdentity['config'];
  capabilityVersion: string;
}

export function createSessionIdentity(input: SessionIdentityInput): SessionIdentity {
  const at = new Date().toISOString();
  return {
    version: SESSION_IDENTITY_VERSION,
    kind: input.kind,
    opId: input.opId,
    provider: input.provider,
    model: input.model,
    cwd: input.cwd,
    vendorSessionId: input.vendorSessionId ?? null,
    config: input.config ?? {},
    createdAt: at,
    lastObservedAt: at,
    dispatchState: 'pending',
    capabilityVersion: input.capabilityVersion,
  };
}

/** The identity serialized into the `sessionId` the run store persists. */
export function serializeSessionIdentity(identity: SessionIdentity): string {
  return JSON.stringify(identity);
}

/**
 * Parses a persisted identity string. `null` for anything malformed or from a
 * different identity version, so a caller fails safely instead of treating an
 * unknown handle as a resumable session.
 */
export function parseSessionIdentity(token: string): SessionIdentity | null {
  try {
    const parsed = JSON.parse(token) as Partial<SessionIdentity>;
    if (parsed.version !== SESSION_IDENTITY_VERSION) return null;
    if (parsed.kind !== 'opencode' && parsed.kind !== 'claude') return null;
    if (typeof parsed.opId !== 'string' || parsed.opId === '') return null;
    if (typeof parsed.cwd !== 'string') return null;
    if (parsed.vendorSessionId !== null && typeof parsed.vendorSessionId !== 'string') return null;
    if (typeof parsed.provider !== 'string') return null;
    if (typeof parsed.model !== 'string') return null;
    if (typeof parsed.dispatchState !== 'string') return null;
    return parsed as SessionIdentity;
  } catch {
    return null;
  }
}

/** Whether the token is an identity for the given adapter kind. */
export function isSessionIdentityOf(kind: SessionIdentity['kind'], token: string): boolean {
  return parseSessionIdentity(token)?.kind === kind;
}

/**
 * What a restart may safely do with one dispatched step, decided purely from
 * the durable identity (this is the local analogue of the Codex adapter's
 * `decideRestart`, which reads the provider thread). An ambiguous state is
 * never resent: duplicate execution is a launch-contract failure, so the
 * honest move is to ask.
 */
export type SessionRestartDecision =
  | { action: 'resend'; reason: string }
  | { action: 'ask-operator'; reason: string }
  | { action: 'record-completed'; reason: string }
  | { action: 'record-failed'; reason: string };

export function decideRestartFromIdentity(identity: SessionIdentity, message: string): SessionRestartDecision {
  switch (identity.dispatchState) {
    case 'pending':
      return { action: 'resend', reason: `The session ${identity.opId} never dispatched "${message}", so dispatching once is safe.` };
    case 'sent':
      return { action: 'ask-operator', reason: `The session ${identity.opId} was dispatched but the provider never acknowledged it; the outcome is unproven and must not be guessed.` };
    case 'delivered':
      return { action: 'ask-operator', reason: `The session ${identity.opId} reached the provider but no terminal outcome was recorded; it must not be resent.` };
    case 'finished':
      return { action: 'record-completed', reason: `The session ${identity.opId} recorded a finished turn; the outcome is proven, so nothing is resent.` };
    case 'failed':
      return { action: 'record-failed', reason: `The session ${identity.opId} recorded a failed turn; the outcome is proven, so nothing is resent.` };
  }
}
