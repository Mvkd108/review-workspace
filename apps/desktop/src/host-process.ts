import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export const DEFAULT_PORT = 4317;

/** Whether a Review Workspace host already answers on this port (started from a terminal, say). */
export async function probeHost(port: number, timeoutMs = 1_500): Promise<{ url: string; version?: string } | undefined> {
  const url = `http://127.0.0.1:${port}`;
  try {
    const response = await fetch(`${url}/api/v1/workspace`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return undefined;
    const body = await response.json() as { schemaVersion?: unknown; workUnits?: unknown };
    if (typeof body.schemaVersion !== 'string' || !Array.isArray(body.workUnits)) return undefined;
    return { url, version: body.schemaVersion };
  } catch {
    return undefined;
  }
}

/** The port if it is free on loopback, otherwise one the system picks. */
export function choosePort(preferred: number): Promise<number> {
  const tryListen = (port: number) => new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const chosen = typeof address === 'object' && address ? address.port : port;
      server.close(() => resolve(chosen));
    });
  });
  return tryListen(preferred).catch(() => tryListen(0));
}

/** Find the "ready at <url>" line the host prints once it serves. */
export function readyUrl(line: string): string | undefined {
  return /Review Workspace is ready at (http:\/\/\S+)/.exec(line)?.[1];
}

export interface HostOptions {
  /** The runtime: Electron's own binary, run as Node. */
  execPath: string;
  /** The host's `cli.js`. */
  cli: string;
  port: number;
  env: NodeJS.ProcessEnv;
  logDirectory: string;
  dataDirectory?: string;
  startTimeoutMs?: number;
}

/**
 * The host as a child process of the app: Electron's binary in Node mode, so
 * nothing else needs installing. Its output goes to a log file and a short
 * in-memory tail shown if it fails to start.
 */
export class HostProcess {
  private child: ChildProcess | undefined;
  private log: WriteStream | undefined;
  private readonly tail: string[] = [];
  url: string | undefined;
  onExit: ((code: number | null) => void) | undefined;

  constructor(private readonly options: HostOptions) {}

  get logFile(): string {
    return path.join(this.options.logDirectory, 'host.log');
  }

  recentOutput(): string {
    return this.tail.join('\n');
  }

  private record(text: string): void {
    this.log?.write(text);
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      this.tail.push(line);
      if (this.tail.length > 60) this.tail.shift();
    }
  }

  start(): Promise<string> {
    mkdirSync(this.options.logDirectory, { recursive: true });
    this.log = createWriteStream(this.logFile, { flags: 'a' });
    this.log.write(`\n--- ${new Date().toISOString()} starting host on port ${this.options.port}\n`);
    const args = [this.options.cli, '--port', String(this.options.port), ...(this.options.dataDirectory ? ['--data-dir', this.options.dataDirectory] : [])];
    const child = spawn(this.options.execPath, args, {
      env: { ...this.options.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`The host did not start within ${(this.options.startTimeoutMs ?? 45_000) / 1000} seconds.`));
      }, this.options.startTimeoutMs ?? 45_000);
      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        this.record(chunk);
        const url = chunk.split('\n').map(readyUrl).find(Boolean);
        if (url && !settled) {
          settled = true;
          clearTimeout(timer);
          this.url = url;
          resolve(url);
        }
      });
      child.stderr?.on('data', (chunk: string) => this.record(chunk));
      child.once('error', (error) => {
        this.record(`${error.message}\n`);
        if (!settled) { settled = true; clearTimeout(timer); reject(error); }
      });
      child.once('exit', (code, signal) => {
        this.record(`--- host exited (${signal ?? code})\n`);
        this.child = undefined;
        if (!settled) { settled = true; clearTimeout(timer); reject(new Error(`The host stopped before it was ready (exit ${signal ?? code}).`)); }
        else this.onExit?.(code);
      });
    });
  }

  get running(): boolean {
    return Boolean(this.child && this.child.exitCode === null);
  }

  /** Ask the host to stop (it closes its server and agents), then force it after a grace period. */
  async stop(graceMs = 6_000): Promise<void> {
    const child = this.child;
    if (!child || child.exitCode !== null) { this.log?.end(); return; }
    this.onExit = undefined;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, graceMs);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      child.kill('SIGTERM');
    });
    this.log?.end();
  }
}
