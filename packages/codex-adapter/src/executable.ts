import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Resolves the Codex CLI executable that speaks `app-server --listen stdio://`.
 *
 * The npm shims (`codex.ps1`/`codex.cmd`) cannot be spawned directly, so the
 * resolver walks from the shim back to the platform binary the shim would have
 * launched. An explicit `codexExecutable` option or the `CODEX_BINARY`
 * environment variable always wins.
 */
export function resolveCodexExecutable(explicit?: string): string {
  if (explicit !== undefined && explicit !== '') return explicit;
  const fromEnv = process.env.CODEX_BINARY;
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;

  const platform = process.platform === 'win32' ? 'win32' : 'unix';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const platformPackage = `@openai/codex-${platform}-${arch}`;

  const candidates = [
    path.join('node_modules', '@openai', 'codex', 'node_modules', platformPackage, 'vendor', platform === 'win32' ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-musl', 'codex', platform === 'win32' ? 'codex.exe' : 'codex'),
    path.join('node_modules', platformPackage, 'vendor', platform === 'win32' ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-musl', 'codex', platform === 'win32' ? 'codex.exe' : 'codex'),
  ];

  const roots = [process.cwd(), ...npmGlobalRoots()];
  for (const root of roots) {
    for (const candidate of candidates) {
      const full = path.resolve(root, candidate);
      if (existsSync(full)) return full;
    }
  }

  const onPath = findOnPath();
  if (onPath !== undefined) return onPath;

  throw new Error(
    'Could not find the Codex CLI. Install Codex, or point the adapter at it with the codexExecutable option or the CODEX_BINARY environment variable.',
  );
}

function npmGlobalRoots(): string[] {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const out = spawnSync(npm, ['root', '-g'], { encoding: 'utf8' });
  if (out.status !== 0 || out.stdout.trim() === '') return [];
  return [out.stdout.trim()];
}

function findOnPath(): string | undefined {
  const shimName = process.platform === 'win32' ? 'where.exe' : 'which';
  const out = spawnSync(shimName, ['codex'], { encoding: 'utf8' });
  if (out.status !== 0) return undefined;
  const line = out.stdout.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '');
  if (line === undefined) return undefined;
  const lower = line.toLowerCase();
  if (lower.endsWith('.exe')) return line;
  // A shim: resolve back to the platform binary in the same npm prefix.
  const prefix = process.platform === 'win32' ? path.dirname(line) : path.dirname(path.dirname(line));
  const platformPackage = `@openai/codex-${process.platform === 'win32' ? 'win32' : 'unix'}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
  const archDir = process.platform === 'win32' ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-musl';
  const binary = path.join(
    prefix, 'node_modules', '@openai', 'codex', 'node_modules', platformPackage,
    'vendor', archDir, 'codex', process.platform === 'win32' ? 'codex.exe' : 'codex',
  );
  return existsSync(binary) ? binary : undefined;
}
