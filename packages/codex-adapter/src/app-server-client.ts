import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { ClientInfo } from './protocol/ClientInfo.js';
import type { InitializeCapabilities } from './protocol/InitializeCapabilities.js';

/** Protocol bindings were generated from this Codex CLI version. */
export const CODEX_PROTOCOL_SOURCE = 'codex-cli 0.125.0 (app-server generate-ts --experimental)';

/**
 * A JSON-RPC error the app-server returned for a request.
 */
export class CodexProtocolError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    message: string,
    readonly details: unknown,
  ) {
    super(message);
    this.name = 'CodexProtocolError';
  }
}

/**
 * The wire could not be read as protocol traffic (unreadable line, an abrupt
 * process exit, or a request that never answered). Distinct from a protocol
 * `error` result, which is a normal response.
 */
export class CodexDisconnectError extends Error {
  constructor(message: string, readonly reason: string) {
    super(message);
    this.name = 'CodexDisconnectError';
  }
}

/**
 * A malformed line was read from the app-server (not JSON, or not a message
 * shape the protocol defines). The client tolerates it and counts it, so one
 * bad event cannot take the connection down.
 */
export class MalformedProtocolEvent {
  constructor(
    readonly line: string,
    readonly reason: string,
  ) {}
}

export interface CodexSpawnOptions {
  /** The executable that speaks `app-server --listen stdio://`. Defaults to a discovered `codex`. */
  codexExecutable: string;
  /** `-c key=value` config overrides passed to the app-server, applied as launch args. */
  configOverrides?: ReadonlyArray<{ key: string; value: string }>;
  /** Request timeout in milliseconds; default 60_000. */
  requestTimeoutMs?: number;
  /** Sink for the app-server's own stderr (process logs, config warnings). */
  onStderr?: (text: string) => void;
  /** Spawn function used by tests to substitute the protocol test server. */
  spawn?: (command: string, args: readonly string[]) => ChildProcess;
}

interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
  method: string;
}

type Incoming =
  | { kind: 'response'; id: number | string; result?: unknown; error?: { code: number; message: string; data?: unknown } }
  | { kind: 'notification'; method: string; params?: unknown }
  | { kind: 'serverRequest'; id: number | string; method: string; params: unknown };

/**
 * The wire client for `codex app-server --listen stdio://`: newline-delimited
 * JSON-RPC 2.0 over a child process's stdio. No protocol detail leaks beyond
 * this module — callers see requests, notifications, and responses only.
 */
export class CodexAppServerClient {
  readonly #options: Required<CodexSpawnOptions>;
  readonly #emitter = new EventEmitter();
  #child: ChildProcess | null = null;
  #buffer = '';
  #nextId = 1;
  readonly   #pending = new Map<string, PendingRequest>();
  #malformedCount = 0;
  #disconnectReason: string | null = null;
  #requestHandler: ((request: { id: number | string; method: string; params: unknown }) => Promise<unknown>) | null = null;

  constructor(options: CodexSpawnOptions) {
    this.#options = {
      requestTimeoutMs: 60_000,
      configOverrides: [],
      onStderr: (text) => process.stderr.write(text),
      spawn: (command, args) => nodeSpawn(command, [...args], { stdio: ['pipe', 'pipe', 'pipe'] }),
      ...options,
    };
  }

  get malformedEvents(): number {
    return this.#malformedCount;
  }

  /** Whether the child process has already left the conversation. */
  get disconnected(): boolean {
    return this.#disconnectReason !== null;
  }

  async start(): Promise<void> {
    if (this.#child !== null) return;
    const args = this.#options.configOverrides.flatMap(({ key, value }) => ['-c', `${key}=${value}`]);
    args.push('app-server', '--listen', 'stdio://');
    const child = this.#options.spawn(this.#options.codexExecutable, args);
    this.#child = child;
    child.on('error', (error) => this.#fail(`could not start ${this.#options.codexExecutable}: ${error.message}`));
    child.stderr?.on('data', (chunk: Buffer) => this.#options.onStderr(chunk.toString('utf8')));
    child.stdout?.on('data', (chunk: Buffer) => this.#consume(chunk.toString('utf8')));
    child.on('exit', (code, signal) => {
      const reason = `app-server exited (${signal ?? 'code'} ${signal ?? String(code)})`;
      this.#disconnect(reason);
    });
    await this.initialize();
  }

  async initialize(): Promise<{ userAgent: string }> {
    const clientInfo: ClientInfo = { name: 'review-workspace', title: 'Review Workspace', version: '0.1.0' };
    const capabilities: InitializeCapabilities = { experimentalApi: true };
    const result = await this.request('initialize', { clientInfo, capabilities });
    this.notify('initialized');
    return result as { userAgent: string };
  }

  async request<T>(method: string, params: unknown, timeoutMs?: number): Promise<T> {
    if (this.#child === null) throw new CodexDisconnectError('app-server is not running.', 'not-started');
    if (this.#disconnectReason !== null) throw new CodexDisconnectError(`app-server is gone: ${this.#disconnectReason}`, this.#disconnectReason);
    const id = this.#nextId++;
    const timer = setTimeout(() => {
      const pending = this.#pending.get(String(id));
      if (pending !== undefined) {
        this.#pending.delete(String(id));
        pending.reject(new CodexDisconnectError(`Request ${method} timed out after ${this.#options.requestTimeoutMs}ms.`, 'timeout'));
      }
    }, timeoutMs ?? this.#options.requestTimeoutMs);
    timer.unref();
    const promise = new Promise<T>((resolve, reject) => {
      this.#pending.set(String(id), { resolve: resolve as (r: unknown) => void, reject, timer, method });
    });
    this.#write({ jsonrpc: '2.0', id, method, params: params as object });
    return promise;
  }

  notify(method: string, params?: unknown): void {
    if (this.#child === null) throw new CodexDisconnectError('app-server is not running.', 'not-started');
    if (params === undefined) this.#write({ jsonrpc: '2.0', method });
    else this.#write({ jsonrpc: '2.0', method, params: params as object });
  }

  /**
   * Answers a server request by id. `result` is the response payload; throw
   * inside the handler to answer with a JSON-RPC error instead.
   */
  respond(id: number | string, result: unknown): void {
    this.#write({ id, result });
  }

  respondError(id: number | string, code: number, message: string): void {
    this.#write({ id, error: { code, message } });
  }

  /**
   * Registers the resolver for server-initiated requests (approvals, user
   * input, tool calls). It returns the response payload for the request, or
   * throws to answer with a JSON-RPC error.
   */
  setRequestHandler(handler: ((request: { id: number | string; method: string; params: unknown }) => Promise<unknown>) | null): void {
    this.#requestHandler = handler;
  }

  /** Subscribes to a server notification method; returns an unsubscribe. */
  onNotification(method: string, handler: (params: unknown) => void): () => void {
    const listener = (params: unknown) => handler(params);
    this.#emitter.on(`notification:${method}`, listener);
    return () => this.#emitter.off(`notification:${method}`, listener);
  }

  onMalformed(handler: (event: MalformedProtocolEvent) => void): () => void {
    this.#emitter.on('malformed', (event: MalformedProtocolEvent) => handler(event));
    return () => this.#emitter.off('malformed', (event: MalformedProtocolEvent) => handler(event));
  }

  /** Fires once the child process is gone, with the reason. */
  onDisconnect(handler: (reason: string) => void): () => void {
    this.#emitter.on('disconnect', (reason: string) => handler(reason));
    return () => this.#emitter.off('disconnect', (reason: string) => handler(reason));
  }

  close(): void {
    const child = this.#child;
    this.#child = null;
    if (child !== null && child.exitCode === null && child.signalCode === null) child.kill();
    this.#disconnect('closed by host');
  }

  #write(message: object): void {
    const child = this.#child;
    if (child === null || child.stdin === null || !child.stdin.writable) {
      throw new CodexDisconnectError('app-server stdin is not writable.', 'not-started');
    }
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  #consume(chunk: string): void {
    this.#buffer += chunk;
    let index: number;
    while ((index = this.#buffer.indexOf('\n')) >= 0) {
      const line = this.#buffer.slice(0, index).trim();
      this.#buffer = this.#buffer.slice(index + 1);
      if (line === '') continue;
      const parsed = this.#parseLine(line);
      if (parsed === null) continue;
      if (parsed.kind === 'response') this.#settle(parsed.id, parsed.result, parsed.error);
      else if (parsed.kind === 'serverRequest') void this.#dispatch(parsed);
      else this.#emitter.emit(`notification:${parsed.method}`, parsed.params);
    }
  }

  #parseLine(line: string): Incoming | null {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      this.#malformed(line, `not JSON: ${line.length > 120 ? `${line.slice(0, 120)}…` : line}`);
      return null;
    }
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      this.#malformed(line, 'not an object');
      return null;
    }
    const record = message as Record<string, unknown>;
    if (record.method !== undefined && record.id !== undefined) {
      return { kind: 'serverRequest', id: record.id as number | string, method: String(record.method), params: record.params as unknown };
    }
    if (record.method !== undefined) {
      return { kind: 'notification', method: String(record.method), params: record.params };
    }
    if (record.id !== undefined) {
      const response: Incoming = { kind: 'response', id: record.id as number | string };
      if (record.result !== undefined) response.result = record.result;
      if (record.error !== undefined) response.error = record.error as { code: number; message: string; data?: unknown };
      return response;
    }
    this.#malformed(line, 'no method and no id');
    return null;
  }

  #malformed(line: string, reason: string): void {
    this.#malformedCount += 1;
    this.#emitter.emit('malformed', new MalformedProtocolEvent(line, reason));
  }

  #settle(id: number | string, result: unknown, error: { code: number; message: string; data?: unknown } | undefined): void {
    const pending = this.#pending.get(String(id));
    if (pending === undefined) return;
    this.#pending.delete(String(id));
    clearTimeout(pending.timer);
    if (error !== undefined) {
      pending.reject(new CodexProtocolError(pending.method, error.code, error.message, error.data));
    } else {
      pending.resolve(result);
    }
  }

  async #dispatch(request: { id: number | string; method: string; params: unknown }): Promise<void> {
    try {
      const handler = this.#requestHandler;
      if (handler === null) throw new Error('No approval handler is registered for this connection.');
      const result = await handler(request);
      this.respond(request.id, result);
    } catch (error) {
      this.respondError(request.id, -32000, error instanceof Error ? error.message : String(error));
    }
  }

  #disconnect(reason: string): void {
    if (this.#disconnectReason !== null) return;
    this.#disconnectReason = reason;
    for (const [, pending] of this.#pending) {
      clearTimeout(pending.timer);
      pending.reject(new CodexDisconnectError(`Request ${pending.method} was lost because ${reason}.`, reason));
    }
    this.#pending.clear();
    this.#emitter.emit('disconnect', reason);
  }

  #fail(reason: string): void {
    this.#disconnect(reason);
  }
}
