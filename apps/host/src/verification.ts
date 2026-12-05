import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BehaviourReport, ContractCheck, Lens, Mutant, MutationReport, WorkUnit } from '@review-workspace/schema';
import type { CheckResult } from './contracts.js';
import { isTestPath } from './lens.js';
import { runGit, runProcess } from './process.js';

/** Environment passed to checks, mutants, and probes: enough to run toolchains, nothing secret by default. */
const ENV_ALLOW = ['PATH', 'HOME', 'USERPROFILE', 'SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'APPDATA', 'LOCALAPPDATA', 'NODE_OPTIONS', 'PNPM_HOME', 'npm_config_cache'];
const OUTPUT_LIMIT = 64_000;
const MAX_MUTANTS = 10;
const MUTATION_BUDGET_MS = 10 * 60_000;

function checkEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { CI: '1', FORCE_COLOR: '0' };
  for (const key of ENV_ALLOW) if (process.env[key] !== undefined) env[key] = process.env[key];
  return env;
}

export async function runCheck(cwd: string, check: Pick<ContractCheck, 'name' | 'program' | 'args' | 'timeoutMs'>): Promise<CheckResult> {
  const started = Date.now();
  try {
    const result = await runProcess(check.program, check.args, { cwd, env: checkEnv(), timeoutMs: check.timeoutMs ?? 5 * 60_000, maxOutputBytes: OUTPUT_LIMIT });
    return { name: check.name, status: result.exitCode === 0 ? 'passed' : 'failed', exitCode: result.exitCode, output: `${result.stdout}\n${result.stderr}`.slice(-OUTPUT_LIMIT), durationMs: result.durationMs };
  } catch (error) {
    return { name: check.name, status: 'failed', exitCode: 127, output: error instanceof Error ? error.message : String(error), durationMs: Date.now() - started };
  }
}

/**
 * Host-owned scratch checkouts: detached worktrees under the worktrees
 * directory's `.scratch` folder, reset to a given snapshot before each use.
 * Mutants, probes, and adversaries run here so the agent's worktree — which
 * the workspace must never modify — is never touched. Dependency folders such
 * as `node_modules` are linked from the agent's worktree so toolchains run.
 */
export class ScratchSpace {
  constructor(private readonly root: string) {}

  directory(unit: WorkUnit, key: string): string {
    return path.join(this.root, unit.id, key);
  }

  async checkout(unit: WorkUnit, key: string, commit: string): Promise<string> {
    const dir = this.directory(unit, key);
    if (!existsSync(dir)) {
      mkdirSync(path.dirname(dir), { recursive: true });
      const added = await runGit(unit.worktreePath, ['worktree', 'add', '--detach', '--force', dir, commit], 120_000);
      if (added.exitCode !== 0) throw new Error(`Could not create a scratch checkout: ${added.stderr.trim()}`);
    } else {
      const reset = await runGit(dir, ['checkout', '--detach', '--force', commit], 120_000);
      if (reset.exitCode !== 0) throw new Error(`Could not reset the scratch checkout: ${reset.stderr.trim()}`);
      // Only this host-owned scratch directory is cleaned; ignored dependency links survive.
      await runGit(dir, ['clean', '-fdq']);
    }
    await this.linkDependencies(unit.worktreePath, dir);
    return dir;
  }

  private async linkDependencies(from: string, to: string): Promise<void> {
    const listing = await runGit(from, ['ls-files', '--', 'package.json', '*/package.json', '*/*/package.json']);
    const packageDirs = new Set(['', ...listing.stdout.split('\n').filter(Boolean).map((file) => path.dirname(file)).filter((dir) => dir !== '.')]);
    for (const dir of packageDirs) {
      for (const name of ['node_modules', '.venv', 'vendor']) {
        const source = path.join(from, dir, name);
        const target = path.join(to, dir, name);
        if (!existsSync(source) || existsSync(target)) continue;
        try {
          if (lstatSync(source).isDirectory() || lstatSync(source).isSymbolicLink()) symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
        } catch {
          // A missing dependency link only means a check may fail to start; the report says so.
        }
      }
    }
  }
}

interface MutationOperator {
  name: string;
  pattern: RegExp;
  replace: string;
}

/** Small, type-preserving mutations a real test suite should notice. */
const OPERATORS: readonly MutationOperator[] = [
  { name: 'equality flipped', pattern: / === /, replace: ' !== ' },
  { name: 'equality flipped', pattern: / !== /, replace: ' === ' },
  { name: 'equality flipped', pattern: / == /, replace: ' != ' },
  { name: 'equality flipped', pattern: / != /, replace: ' == ' },
  { name: 'boundary moved', pattern: / <= /, replace: ' < ' },
  { name: 'boundary moved', pattern: / >= /, replace: ' > ' },
  { name: 'comparison flipped', pattern: / < /, replace: ' >= ' },
  { name: 'comparison flipped', pattern: / > /, replace: ' <= ' },
  { name: 'logic flipped', pattern: / && /, replace: ' || ' },
  { name: 'logic flipped', pattern: / \|\| /, replace: ' && ' },
  { name: 'boolean flipped', pattern: /\btrue\b/, replace: 'false' },
  { name: 'boolean flipped', pattern: /\bfalse\b/, replace: 'true' },
  { name: 'arithmetic flipped', pattern: / \+ /, replace: ' - ' },
  { name: 'arithmetic flipped', pattern: / - /, replace: ' + ' },
  { name: 'arithmetic flipped', pattern: / \* /, replace: ' / ' },
  { name: 'constant changed', pattern: /\b0\b/, replace: '1' },
  { name: 'constant changed', pattern: /\b1\b/, replace: '0' },
];

const SKIP_LINE = /^\s*(\/\/|#|\*|\/\*|import\b|export\s+\*|from\b|require\(|use\s|package\s|using\s)/;
const SOURCE = /\.(m|c)?[jt]sx?$|\.py$|\.go$|\.rb$|\.rs$|\.java$|\.kt$|\.cs$|\.php$|\.swift$/;

/** Choose up to MAX_MUTANTS changed source lines and one mutation each, spread across files. */
export function planMutants(lens: Lens): Mutant[] {
  const candidates: Mutant[] = [];
  for (const file of lens.files) {
    if (file.isTest || file.reason || !SOURCE.test(file.path) || isTestPath(file.path)) continue;
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (line.kind !== 'add' || !line.newLine || SKIP_LINE.test(line.text) || line.text.trim().length < 4) continue;
        const code = line.text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (match) => ' '.repeat(match.length));
        // Up to three distinct mutations per line: a boundary and an operator on the same line test different things.
        const seen = new Set<string>();
        for (const operator of OPERATORS) {
          if (seen.size >= 3 || !operator.pattern.test(code)) continue;
          const index = code.search(operator.pattern);
          if (seen.has(`${index}`)) continue;
          seen.add(`${index}`);
          const match = code.match(operator.pattern)![0];
          const mutated = `${line.text.slice(0, index)}${match.replace(operator.pattern, operator.replace)}${line.text.slice(index + match.length)}`;
          candidates.push({ id: `${file.path}:${line.newLine}:${seen.size}`, path: file.path, line: line.newLine, original: line.text, mutated, operator: operator.name, status: 'error' });
        }
      }
    }
  }
  // Round-robin across files so one big file cannot use the whole budget.
  const byFile = new Map<string, Mutant[]>();
  for (const mutant of candidates) byFile.set(mutant.path, [...(byFile.get(mutant.path) ?? []), mutant]);
  const chosen: Mutant[] = [];
  while (chosen.length < MAX_MUTANTS && [...byFile.values()].some((list) => list.length)) {
    for (const list of byFile.values()) {
      const next = list.shift();
      if (next && chosen.length < MAX_MUTANTS) chosen.push(next);
    }
  }
  return chosen;
}

/**
 * Mutation testing on the changed lines: plant each deliberate bug in a
 * scratch checkout of the exact snapshot and run the check. A bug the check
 * does not notice is a survivor — proof that "tests pass" says little about
 * that line.
 */
export async function runMutation(dir: string, workUnitId: string, fingerprint: string, lens: Lens, check: Pick<ContractCheck, 'name' | 'program' | 'args' | 'timeoutMs'>): Promise<MutationReport> {
  const started = Date.now();
  const command = [check.program, ...check.args].join(' ');
  const base: MutationReport = { workUnitId, fingerprint, command, total: 0, killed: 0, mutants: [], durationMs: 0, at: new Date().toISOString() };
  const mutants = planMutants(lens);
  if (mutants.length === 0) return { ...base, durationMs: Date.now() - started, skipped: 'No changed source lines that a mutation can safely alter.' };
  const baseline = await runCheck(dir, check);
  if (baseline.status !== 'passed') return { ...base, durationMs: Date.now() - started, skipped: `The check fails without any mutation (exit ${baseline.exitCode}), so mutants prove nothing. Fix the check first.` };
  for (const mutant of mutants) {
    if (Date.now() - started > MUTATION_BUDGET_MS) break;
    const file = path.join(dir, mutant.path);
    let original: string;
    try {
      original = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const lines = original.split('\n');
    // Checkouts on Windows may use CRLF; match the line without its \r and keep it.
    const current = lines[mutant.line - 1] ?? '';
    const ending = current.endsWith('\r') ? '\r' : '';
    if (current.slice(0, current.length - ending.length) !== mutant.original.replace(/\r$/, '')) continue;
    lines[mutant.line - 1] = mutant.mutated.replace(/\r$/, '') + ending;
    writeFileSync(file, lines.join('\n'));
    try {
      const result = await runCheck(dir, check);
      mutant.status = result.status === 'passed' ? 'survived' : 'killed';
    } finally {
      writeFileSync(file, original);
    }
  }
  const tested = mutants.filter((mutant) => mutant.status !== 'error');
  return { ...base, total: tested.length, killed: tested.filter((mutant) => mutant.status === 'killed').length, mutants: tested, durationMs: Date.now() - started };
}

/** Run the probe on base and on the change; each output line is one recorded input's result. */
export async function runBehaviour(baseDir: string, changeDir: string, workUnitId: string, fingerprint: string, probe: { program: string; args: string[] }): Promise<BehaviourReport> {
  const command = [probe.program, ...probe.args].join(' ');
  const run = (cwd: string) => runCheck(cwd, { name: 'probe', ...probe, timeoutMs: 5 * 60_000 });
  const [before, after] = await Promise.all([run(baseDir), run(changeDir)]);
  const at = new Date().toISOString();
  if (before.exitCode !== 0 || after.exitCode !== 0) {
    return { workUnitId, fingerprint, command, total: 0, changed: 0, samples: [], at, error: `The probe failed on ${before.exitCode !== 0 ? 'the base' : 'the change'} (exit ${before.exitCode !== 0 ? before.exitCode : after.exitCode}).` };
  }
  const stdout = (result: typeof before) => result.output.split('\n').filter((line) => line.trim().length > 0);
  const a = stdout(before);
  const b = stdout(after);
  const total = Math.max(a.length, b.length);
  const samples = [];
  let changed = 0;
  for (let index = 0; index < total; index += 1) {
    if (a[index] !== b[index]) {
      changed += 1;
      if (samples.length < 20) samples.push({ index, before: a[index] ?? '(no output)', after: b[index] ?? '(no output)' });
    }
  }
  return { workUnitId, fingerprint, command, total, changed, samples, at };
}
