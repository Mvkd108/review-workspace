import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Apps opened from the Dock, Finder, or a desktop launcher do not get the PATH
 * a terminal has, so `claude`, `codex`, `git`, and `node` installed by
 * Homebrew, nvm, pnpm, or Volta are not found. Ask the person's login shell
 * for its environment once at startup, the way a new terminal would get it,
 * and give that to the host. The approach follows T3 Code's desktop app.
 */

const START = '__REVIEW_WORKSPACE_ENV_START__';
const END = '__REVIEW_WORKSPACE_ENV_END__';

/** Shell bookkeeping that should describe the desktop app's process, not the probe's. */
const SKIP = new Set(['PWD', 'OLDPWD', 'SHLVL', '_', 'TERM', 'TERM_PROGRAM', 'TERM_PROGRAM_VERSION', 'TERM_SESSION_ID', 'COLORTERM', 'PS1', 'PS2', 'PROMPT', 'RPROMPT', 'ITERM_SESSION_ID', 'ITERM_PROFILE']);

export function loginShellCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  let user: string | undefined;
  try { user = os.userInfo().shell ?? undefined; } catch { user = undefined; }
  const fallback = platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
  return [...new Set([env.SHELL, user, fallback].map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}

/** The command a login shell runs: print the whole environment between markers, so profile noise is ignored. */
export function captureCommand(): string {
  return `printf '%s' '${START}'; env; printf '%s' '${END}'`;
}

/** Read `NAME=value` lines between the markers. Values that span lines are skipped rather than guessed. */
export function parseCapturedEnvironment(output: string): Record<string, string> {
  const start = output.lastIndexOf(START);
  const end = output.lastIndexOf(END);
  if (start < 0 || end < start) return {};
  const environment: Record<string, string> = {};
  for (const line of output.slice(start + START.length, end).split('\n')) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match) continue;
    const [, name, value] = match;
    if (SKIP.has(name!)) continue;
    environment[name!] = value!;
  }
  return environment;
}

function isDirectory(target: string): boolean {
  try { return statSync(target).isDirectory(); } catch { return false; }
}

/** Places CLIs are commonly installed, added after the shell's PATH in case the shell could not be asked. */
export function commonCliDirectories(platform: NodeJS.Platform, home = os.homedir()): string[] {
  if (platform === 'win32') return [];
  return [
    platform === 'darwin' ? '/opt/homebrew/bin' : '/home/linuxbrew/.linuxbrew/bin',
    '/usr/local/bin',
    path.join(home, '.local', 'bin'),
    path.join(home, '.claude', 'local'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.bun', 'bin'),
    path.join(home, '.volta', 'bin'),
    path.join(home, 'Library', 'pnpm'),
    path.join(home, '.local', 'share', 'pnpm'),
  ].filter(isDirectory);
}

/** Join PATH lists in order, dropping empty and repeated entries. */
export function mergePath(lists: (string | undefined)[], platform: NodeJS.Platform): string {
  const delimiter = platform === 'win32' ? ';' : ':';
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    for (const entry of (list ?? '').split(delimiter)) {
      const trimmed = entry.trim();
      const key = platform === 'win32' ? trimmed.toLowerCase() : trimmed;
      if (!trimmed || seen.has(key)) continue;
      seen.add(key);
      merged.push(trimmed);
    }
  }
  return merged.join(delimiter);
}

function run(shell: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(shell, ['-ilc', captureCommand()], { encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024, env: { ...process.env, DISABLE_AUTO_UPDATE: 'true' } }, (error, stdout) => {
      if (error && !stdout.includes(END)) reject(error);
      else resolve(stdout);
    });
  });
}

export interface ResolvedEnvironment {
  env: NodeJS.ProcessEnv;
  /** Which shell answered, or why none did. */
  source: string;
}

/** The environment the host should run with: the login shell's, over the app's own, with common CLI folders on PATH. */
export async function resolveEnvironment(base: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, timeoutMs = 8_000): Promise<ResolvedEnvironment> {
  if (platform === 'win32') {
    // Windows hands GUI apps the PATH from the registry, which is what a new terminal gets.
    return { env: { ...base }, source: 'inherited' };
  }
  let captured: Record<string, string> = {};
  let source = 'none: using the app environment';
  for (const shell of loginShellCandidates(platform, base)) {
    if (!existsSync(shell)) continue;
    try {
      captured = parseCapturedEnvironment(await run(shell, timeoutMs));
      if (captured.PATH) { source = shell; break; }
    } catch (error) {
      source = `none: ${shell} did not answer (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`;
    }
  }
  const env: NodeJS.ProcessEnv = { ...base, ...captured };
  env.PATH = mergePath([captured.PATH, base.PATH, commonCliDirectories(platform).join(':')], platform);
  if (!env.LANG && !env.LC_ALL) env.LANG = 'en_US.UTF-8';
  return { env, source };
}
