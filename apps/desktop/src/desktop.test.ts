import { createServer } from 'node:http';
import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { countsById, notificationText, summarize, type ProjectCounts } from './attention.js';
import { choosePort, probeHost, readyUrl } from './host-process.js';
import { captureCommand, mergePath, parseCapturedEnvironment, resolveEnvironment } from './shell-env.js';

describe('login shell environment', () => {
  it('reads only what is between the markers and skips shell bookkeeping', () => {
    const output = `Welcome to zsh!\n${captureCommand().match(/'(__[A-Z_]+START__)'/)![1]}PATH=/opt/homebrew/bin:/usr/bin\nHOME=/Users/me\nSHLVL=2\nPWD=/tmp\nweird line\nANTHROPIC_API_KEY=sk-test\n__REVIEW_WORKSPACE_ENV_END__trailing`;
    expect(parseCapturedEnvironment(output)).toEqual({ PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/me', ANTHROPIC_API_KEY: 'sk-test' });
    expect(parseCapturedEnvironment('no markers here')).toEqual({});
  });

  it('merges PATH lists in order without repeats', () => {
    expect(mergePath(['/a:/b', '/b:/c', undefined, ':/a:/d'], 'darwin')).toBe('/a:/b:/c:/d');
    expect(mergePath(['C:\\Tools;c:\\tools', 'D:\\x'], 'win32')).toBe('C:\\Tools;D:\\x');
  });

  it.skipIf(process.platform === 'win32')('asks a real login shell and keeps the app environment underneath', async () => {
    const resolved = await resolveEnvironment({ ...process.env, SHELL: '/bin/sh', REVIEW_WORKSPACE_TEST_MARK: 'kept' }, 'linux');
    expect(resolved.env.PATH).toContain('/usr/bin');
    expect(resolved.env.REVIEW_WORKSPACE_TEST_MARK).toBe('kept');
    expect(resolved.source).not.toBe('');
  });

  it('leaves Windows to the registry PATH it already has', async () => {
    expect((await resolveEnvironment({ PATH: 'C:\\x' }, 'win32')).env.PATH).toBe('C:\\x');
  });
});

describe('host process', () => {
  it('finds the ready line', () => {
    expect(readyUrl('Review Workspace is ready at http://127.0.0.1:4317')).toBe('http://127.0.0.1:4317');
    expect(readyUrl('Host-owned data: /x')).toBeUndefined();
  });

  it('takes the preferred port when free and another when not', async () => {
    const blocker = net.createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const taken = (blocker.address() as net.AddressInfo).port;
    const chosen = await choosePort(taken);
    expect(chosen).not.toBe(taken);
    blocker.close();
  });

  it('recognises a running Review Workspace host and nothing else', async () => {
    let body: unknown = { schemaVersion: '0.10.0', workUnits: [] };
    const server = createServer((_request, response) => { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(body)); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;
    expect(await probeHost(port)).toEqual({ url: `http://127.0.0.1:${port}`, version: '0.10.0' });
    body = { hello: 'world' };
    expect(await probeHost(port)).toBeUndefined();
    server.close();
    expect(await probeHost(port, 300)).toBeUndefined();
  });
});

describe('attention', () => {
  const projects = (billing: number, shop: number): ProjectCounts[] => [
    { project: { id: 'b', name: 'Billing' }, counts: { needsYou: billing, runningAgents: 1 }, topNeedsYou: { title: 'Approve Bash: rm -rf dist' } },
    { project: { id: 's', name: 'Shop' }, counts: { needsYou: shop, runningAgents: 2 } },
  ];

  it('totals for the badge and notifies only on increases after the first reading', () => {
    const first = summarize(projects(1, 0), undefined);
    expect(first).toEqual({ needsYou: 1, runningAgents: 3, rose: [] });
    const second = summarize(projects(2, 0), countsById(projects(1, 0)));
    expect(second.rose).toEqual([{ name: 'Billing', added: 1, top: 'Approve Bash: rm -rf dist' }]);
    expect(notificationText(second.rose)).toEqual({ title: '1 new thing needs you', body: 'Billing: Approve Bash: rm -rf dist' });
    expect(summarize(projects(0, 0), countsById(projects(2, 0))).rose).toEqual([]);
    const both = summarize(projects(3, 2), countsById(projects(1, 0)));
    expect(notificationText(both.rose)).toEqual({ title: '4 new things need you', body: 'Billing (2), Shop (2)' });
  });
});
