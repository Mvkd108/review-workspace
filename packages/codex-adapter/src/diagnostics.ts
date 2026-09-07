import { CodexDisconnectError, CodexProtocolError } from './app-server-client.js';

/**
 * Structured diagnostics the conductor can render. Provider-specific detail
 * stops here: the adapter classifies a failure and the host never sees the raw
 * transport internals.
 */
export type CodexDiagnosticKind =
  | 'disconnected'
  | 'unauthenticated'
  | 'unsupported-model'
  | 'timeout'
  | 'malformed-event'
  | 'configuration'
  | 'provider-error';

export interface CodexDiagnostic {
  kind: CodexDiagnosticKind;
  /** Operator-facing sentence, never containing secrets or full prompts. */
  message: string;
  /** True when a retry after operator action could reasonably succeed. */
  recoverable: boolean;
}

const UNAUTHENTICATED_HINTS = [
  /401/i,
  /unauthori[sz]ed/i,
  /authentication failed/i,
  /invalid api key/i,
  /api key.*(invalid|missing)/i,
  /login required/i,
];

const MODEL_HINTS = [
  /\bmodel\s+(not found|unsupported|invalid|unknown)\b/i,
  /\b(?:unknown|invalid|unsupported)\s+model\b/i,
  /\bno\s+model\b/i,
  /\bdoes not support\b/i,
];

const CONFIG_HINTS = [
  /failed to load configuration/i,
  /invalid configuration/i,
  /config\.toml/i,
];

/** Classifies an error thrown while driving the Codex app-server. */
export function classifyError(error: unknown): CodexDiagnostic {
  if (error instanceof CodexDisconnectError) {
    if (error.reason.includes('timeout')) {
      return { kind: 'timeout', message: 'The Codex app-server did not answer in time.', recoverable: true };
    }
    return {
      kind: 'disconnected',
      message: 'The Codex app-server connection was lost while the run was in flight. The provider session is untouched; inspect before continuing.',
      recoverable: true,
    };
  }
  if (error instanceof CodexProtocolError) {
    const text = `${error.method}: ${error.message}`;
    for (const hint of UNAUTHENTICATED_HINTS) {
      if (hint.test(text)) {
        return { kind: 'unauthenticated', message: 'Codex is not authenticated for this provider. Log in to Codex and retry.', recoverable: true };
      }
    }
    for (const hint of MODEL_HINTS) {
      if (hint.test(text)) {
        return { kind: 'unsupported-model', message: `The requested model is not available to this Codex account: ${error.message}`, recoverable: true };
      }
    }
    for (const hint of CONFIG_HINTS) {
      if (hint.test(text)) {
        return { kind: 'configuration', message: `Codex configuration failed to load: ${error.message}`, recoverable: true };
      }
    }
    if (error.code === -32601) {
      return { kind: 'provider-error', message: `This Codex app-server does not support the operation ${error.method}.`, recoverable: false };
    }
    return { kind: 'provider-error', message: `Codex refused ${error.method}: ${error.message}`, recoverable: true };
  }
  const message = error instanceof Error ? error.message : String(error);
  for (const hint of UNAUTHENTICATED_HINTS) {
    if (hint.test(message)) {
      return { kind: 'unauthenticated', message: 'Codex is not authenticated for this provider. Log in to Codex and retry.', recoverable: true };
    }
  }
  return { kind: 'provider-error', message: message.length > 0 ? message : 'The Codex adapter failed with no message.', recoverable: false };
}

export function malformedDiagnostic(count: number): CodexDiagnostic {
  return {
    kind: 'malformed-event',
    message: `The Codex app-server sent ${count} event${count === 1 ? '' : 's'} the adapter could not parse. The connection stayed up; the malformed events were ignored.`,
    recoverable: true,
  };
}

/**
 * Removes anything that looks like a credential from a string that may reach
 * logs or diagnostics. The adapter never logs full prompts or tool output, but
 * an error message quoting a command line could still carry a token.
 */
export function redact(text: string): string {
  return text
    .replace(/(sk-[A-Za-z0-9_-]{12,})/g, 'sk-…')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+/gi, '$1…')
    .replace(/(api[_-]?key["']?\s*[:=]\s*["']?)[A-Za-z0-9._~-]{8,}/gi, '$1…')
    .replace(/(password["']?\s*[:=]\s*["']?)[^\s"']+/gi, '$1…');
}

/** A bounded session/thread identifier for diagnostics, never a full id. */
export function boundedIdentifier(id: string): string {
  return id.length <= 16 ? id : `${id.slice(0, 16)}…`;
}
