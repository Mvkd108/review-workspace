#!/usr/bin/env node
/**
 * Stdio MCP bridge. An agent CLI starts this as an ordinary stdio MCP server;
 * it forwards each newline-delimited JSON-RPC message to the host's /mcp
 * endpoint with the turn's bearer token and writes the reply back. The token
 * lives in a 0600 run file named by the only argument, never in argv or env.
 *
 * Uses node:http rather than fetch so a long approval wait is not cut off by
 * fetch's default five-minute header timeout.
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import readline from 'node:readline';

const runFile = process.argv[2];
if (!runFile) {
  process.stderr.write('usage: mcp-bridge <run-file>\n');
  process.exit(2);
}
const { url, token } = JSON.parse(readFileSync(runFile, 'utf8')) as { url: string; token: string };
const target = new URL(url);
const agent = new http.Agent({ keepAlive: true });

function forward(body: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      method: 'POST',
      agent,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'content-length': Buffer.byteLength(body) },
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      response.on('error', reject);
    });
    request.on('error', reject);
    request.end(body);
  });
}

const lines = readline.createInterface({ input: process.stdin });
lines.on('line', (line) => {
  if (!line.trim()) return;
  let id: unknown = null;
  try {
    id = (JSON.parse(line) as { id?: unknown }).id ?? null;
  } catch {
    return;
  }
  forward(line)
    .then((reply) => { if (reply.trim()) process.stdout.write(`${reply.trim()}\n`); })
    .catch((error: unknown) => {
      if (id === null) return;
      const message = error instanceof Error ? error.message : String(error);
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: `Review Workspace host unreachable: ${message}` } })}\n`);
    });
});
lines.on('close', () => { agent.destroy(); });
