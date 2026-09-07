import { describe, expect, it } from 'vitest';
import { CodexDisconnectError, CodexProtocolError } from '../app-server-client.js';
import { classifyError, malformedDiagnostic, redact } from '../diagnostics.js';

describe('classifyError', () => {
  it('classifies a connection loss as disconnected and recoverable', () => {
    const diagnostic = classifyError(new CodexDisconnectError('app-server exited (SIGKILL)', 'app-server exited (SIGKILL)'));
    expect(diagnostic).toMatchObject({ kind: 'disconnected', recoverable: true });
    expect(diagnostic.message).toMatch(/provider session is untouched/);
  });

  it('classifies an unanswered request as a timeout', () => {
    const diagnostic = classifyError(new CodexDisconnectError('Request x timed out after 300ms.', 'timeout'));
    expect(diagnostic.kind).toBe('timeout');
    expect(diagnostic.recoverable).toBe(true);
  });

  it('classifies authentication failures as unauthenticated', () => {
    const error = new CodexProtocolError('thread/start', -32000, 'unauthorized: invalid api key', null);
    expect(classifyError(error).kind).toBe('unauthenticated');
    const plain = new Error('HTTP 401 Unauthorized from api.openai.com');
    expect(classifyError(plain).kind).toBe('unauthenticated');
  });

  it('classifies unknown models as unsupported-model', () => {
    const error = new CodexProtocolError('thread/start', -32000, 'model not found: gpt-5.6-sol', null);
    expect(classifyError(error).kind).toBe('unsupported-model');
  });

  it('classifies a missing method as a provider error that is not recoverable', () => {
    const error = new CodexProtocolError('model/list', -32601, 'method not found', null);
    expect(classifyError(error)).toMatchObject({ kind: 'provider-error', recoverable: false });
  });

  it('classifies a config failure as configuration', () => {
    const error = new CodexProtocolError('thread/start', -32600, 'failed to load configuration: C:\\Users\\madha\\.codex\\config.toml:8:16', null);
    expect(classifyError(error).kind).toBe('configuration');
  });
});

describe('redact', () => {
  it('removes API keys and bearer tokens', () => {
    expect(redact('key sk-abcdef1234567890abcdef')).toContain('sk-…');
    expect(redact('Authorization: Bearer abcdefghijklmnop')).toContain('Bearer …');
    expect(redact('api_key=abcdef1234567890xyz')).toMatch(/api_key=…/);
  });

  it('leaves ordinary text untouched', () => {
    expect(redact('run pnpm test')).toBe('run pnpm test');
  });
});

describe('malformedDiagnostic', () => {
  it('counts and reports malformed events without blaming the operator', () => {
    const diagnostic = malformedDiagnostic(3);
    expect(diagnostic.kind).toBe('malformed-event');
    expect(diagnostic.message).toMatch(/3 event/);
    expect(diagnostic.recoverable).toBe(true);
  });
});
