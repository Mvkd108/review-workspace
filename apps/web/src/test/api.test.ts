import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ConductorUnavailableError } from '../api';

function stubFetch(status: number, body: string) {
  const contentType = body.trimStart().startsWith('{') || body.trimStart().startsWith('[')
    ? 'application/json'
    : 'text/html';
  return vi.fn(async () => new Response(body, { status, headers: { 'content-type': contentType } }));
}

describe('conductor availability detection', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('treats a host without --conductor as unavailable whether it answers 404 or serves the SPA shell', async () => {
    // The vitest-host answers a JSON 404 for an uncomposed conductor…
    vi.stubGlobal('fetch', stubFetch(404, '{"error":"Not found."}'));
    await expect(api.conductorAgents()).rejects.toBeInstanceOf(ConductorUnavailableError);

    // …but the built host serves the SPA shell (200 + HTML) for unknown routes.
    vi.stubGlobal('fetch', stubFetch(200, '<!doctype html><html><body><div id="root"></div></body></html>'));
    await expect(api.conductorAgents()).rejects.toBeInstanceOf(ConductorUnavailableError);
  });

  it('accepts a real JSON surface as available', async () => {
    vi.stubGlobal('fetch', stubFetch(200, '[]'));
    await expect(api.conductorAgents()).resolves.toEqual([]);
  });

  it('reads a 200 SPA-shell response for a run as absent, not as malformed data', async () => {
    vi.stubGlobal('fetch', stubFetch(200, '<!doctype html><html><body><div id="root"></div></body></html>'));
    await expect(api.conductorRun('run-1')).resolves.toBeUndefined();
  });

  it('surfaces a refused start body instead of a bare throw', async () => {
    vi.stubGlobal('fetch', stubFetch(422, JSON.stringify({ accepted: false, reason: 'Missing approval: write.' })));
    const plan = { id: 'p', command: 'go', createdAt: new Date().toISOString(), steps: [] };
    const result = await api.conductorStart(plan, ['planning']);
    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('Missing approval: write.');
  });
});
