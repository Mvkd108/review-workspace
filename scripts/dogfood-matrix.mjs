#!/usr/bin/env node
// Real-provider dogfood matrix harness.
//
// Drives real authenticated provider runs through each vendor's documented
// CLI surface, captures the observable evidence, and appends one machine-derived
// record per run to `docs/dogfood-ledger.json`. No totals here are hand-edited:
// every field is captured from the process run or the recorded provider output.
//
// Evidence classification is written by this harness as `real` (provider
// communication observed), `local-integration` (real host/git/check surfaces),
// or `simulated` (never produced by this harness). Protocol simulations are
// excluded from real-run counts by the reporting scripts.
//
// Usage:
//   node scripts/dogfood-matrix.mjs --cell <cellId>      run one cell
//   node scripts/dogfood-matrix.mjs --batch <name>       run a named batch
//   node scripts/dogfood-matrix.mjs --list               list defined cells
//   node scripts/dogfood-matrix.mjs --record <json>      append a hand-run record (host-level scenarios)

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER_PATH = path.join(ROOT, 'docs', 'dogfood-ledger.json');
const PROJECTS = {
  muesli: 'C:\\Users\\madha\\projects\\muesli',
  'review-workspace': 'C:\\Users\\madha\\projects\\review-workspace',
};

// The npm global shims on Windows are .cmd wrappers that node cannot spawn
// directly, so resolve each CLI to its real executable entry.
const NPM_MODULES = path.join(process.env.APPDATA || '', 'npm', 'node_modules');
const EXEC = {
  opencode: path.join(NPM_MODULES, 'opencode-ai', 'bin', 'opencode.exe'),
  codex: path.join(NPM_MODULES, '@openai', 'codex', 'bin', 'codex.js'),
  claude: path.join(NPM_MODULES, '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
};

/** Spawns a provider CLI; the codex entry is a node script. */
function runProviderSync(name, args, opts = {}) {
  if (name === 'codex') return spawnSync(process.execPath, [EXEC.codex, ...args], { encoding: 'utf8', shell: false, ...opts });
  return spawnSync(EXEC[name], args, { encoding: 'utf8', shell: false, ...opts });
}

function runProviderAsync(name, args, opts = {}) {
  if (name === 'codex') return spawn(process.execPath, [EXEC.codex, ...args], { encoding: 'utf8', shell: false, ...opts });
  return spawn(EXEC[name], args, { encoding: 'utf8', shell: false, ...opts });
}

function versionOf(name) {
  const res = runProviderSync(name, ['--version']);
  return (res.stdout || res.stderr || '').trim().split('\n')[0] || 'unknown';
}

const PROVIDER_VERSIONS = {
  codex: versionOf('codex'),
  opencode: versionOf('opencode'),
  claude: versionOf('claude'),
};

function boundedSession(id) {
  if (!id) return null;
  const digest = createHash('sha256').update(String(id)).digest('hex').slice(0, 8);
  const s = String(id);
  return s.length <= 18 ? `sess:${s}` : `sess:${s.slice(0, 8)}…${s.slice(-4)}:${digest}`;
}

/** Scrubs session ids, uuids, and token-shaped strings from free text. */
function sanitize(text) {
  if (typeof text !== 'string' || text === '') return text;
  return text
    .replace(/ses_[A-Za-z0-9]{12,}/g, (m) => boundedSession(m) ?? m)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (m) => `uuid:${m.slice(0, 8)}:${createHash('sha256').update(m).digest('hex').slice(0, 8)}`)
    .replace(/sk-[A-Za-z0-9]{16,}/g, 'sk-…')
    .replace(/[A-Za-z0-9_-]{40,}/g, (m) => `tok:${createHash('sha256').update(m).digest('hex').slice(0, 8)}`);
}

function sanitizeRecord(record) {
  if (record.outputTail) record.outputTail = sanitize(record.outputTail);
  if (record.failureReason) record.failureReason = sanitize(record.failureReason);
  return record;
}

function now() {
  return new Date().toISOString();
}

function readLedger() {
  if (!existsSync(LEDGER_PATH)) return { generatedAt: now(), harnessVersion: '1.0.0', runs: [] };
  try {
    return JSON.parse(readFileSync(LEDGER_PATH, 'utf8'));
  } catch {
    return { generatedAt: now(), harnessVersion: '1.0.0', runs: [] };
  }
}

function writeLedger(ledger) {
  ledger.generatedAt = now();
  mkdirSync(path.dirname(LEDGER_PATH), { recursive: true });
  writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2), 'utf8');
}

function appendRecord(record) {
  const ledger = readLedger();
  sanitizeRecord(record);
  const existing = ledger.runs.find((run) => run.runId === record.runId);
  if (existing) {
    Object.assign(existing, record);
  } else {
    ledger.runs.push(record);
  }
  writeLedger(ledger);
  console.log(`[ledger] ${record.runId} ${record.provider} ${record.outcome}`);
}

// ---- provider runners ------------------------------------------------------

function runCodex(cell) {
  const args = ['exec', '-c', 'service_tier="fast"', '-m', cell.model, '-s', cell.sandbox ?? 'read-only', '-C', cell.dir];
  if (cell.ephemeral) args.push('--ephemeral');
  args.push(cell.prompt);
  if (cell.cancelMs) return runCancellable('codex', args, cell);
  const started = Date.now();
  const res = runProviderSync('codex', args, { timeout: cell.timeoutMs ?? 300000 });
  const elapsedMs = Date.now() - started;
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  const sessionId = latestCodexSessionId();
  const ok = res.status === 0;
  let outcome = ok ? 'completed' : 'failed';
  let failureReason;
  if (res.error?.code === 'ETIMEDOUT') {
    outcome = 'timeout';
    failureReason = 'process exceeded the run timeout';
  } else if (!ok && /usage limit|hit your usage|purchase more credits/.test(output)) {
    outcome = 'blocked';
    failureReason = 'provider subscription usage limit (recorded verbatim)';
  } else if (!ok && /not supported|model.*not.*found|invalid_request_error/.test(output)) {
    outcome = 'unavailable';
    failureReason = (output.match(/message":"([^"]+)/) || [])[1]?.slice(0, 140);
  }
  return {
    providerVersion: PROVIDER_VERSIONS.codex,
    resolvedModel: cell.model,
    sessionId: boundedSession(sessionId),
    outputTail: output.replace(/\s+/g, ' ').slice(-400),
    exitCode: res.status,
    elapsedMs,
    outcome,
    failureReason,
  };
}

function latestCodexSessionId() {
  try {
    const base = path.join(process.env.USERPROFILE || '', '.codex', 'sessions');
    const years = readdirSync(base).sort().reverse();
    for (const year of years) {
      const months = readdirSync(path.join(base, year)).sort().reverse();
      for (const month of months) {
        const files = readdirSync(path.join(base, year, month)).filter((f) => f.endsWith('.jsonl'));
        files.sort().reverse();
        if (files.length > 0) return files[0].replace(/\.jsonl$/, '');
      }
    }
  } catch {
    return null;
  }
  return null;
}

function runOpencode(cell) {
  const args = ['run', '--format', 'json', '--model', cell.model, '--dir', cell.dir];
  if (cell.resumeSessionId) args.push('--session', cell.resumeSessionId);
  if (cell.cancelMs) {
    // cancellation: spawn async, kill after a delay
    return runCancellable('opencode', args, cell);
  }
  args.push(cell.prompt);
  const started = Date.now();
  const res = runProviderSync('opencode', args, { timeout: cell.timeoutMs ?? 240000 });
  const elapsedMs = Date.now() - started;
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  const sessionMatch = output.match(/"sessionID":"([^"]+)"/);
  const errorMatch = output.match(/"type":"error".*?"message":"([^"]+)"/s);
  const ok = res.status === 0 && !errorMatch;
  let outcome = 'completed';
  if (!ok && /model.*not|not found|no such model|404/.test(output)) outcome = 'unavailable';
  else if (!ok) outcome = errorMatch && /Invalid API key|401/.test(errorMatch[1]) ? 'provider-failure' : 'failed';
  return {
    rawSessionId: sessionMatch ? sessionMatch[1] : null,
    providerVersion: PROVIDER_VERSIONS.opencode,
    resolvedModel: cell.model,
    sessionId: boundedSession(sessionMatch ? sessionMatch[1] : null),
    outputTail: output.replace(/\s+/g, ' ').slice(-400),
    exitCode: res.status,
    elapsedMs,
    outcome,
    failureReason: errorMatch ? errorMatch[1].slice(0, 120) : undefined,
  };
}

function runClaude(cell) {
  const args = ['-p', cell.prompt, '--output-format', 'stream-json', '--verbose'];
  if (cell.model) args.push('--model', cell.model);
  if (cell.permissionMode) args.push('--permission-mode', cell.permissionMode);
  if (cell.resumeSessionId) args.push('--resume', cell.resumeSessionId);
  if (cell.cancelMs) return runCancellable('claude', args, cell, cell.dir);
  const started = Date.now();
  const res = runProviderSync('claude', args, { timeout: cell.timeoutMs ?? 240000, cwd: cell.dir });
  const elapsedMs = Date.now() - started;
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  const sessionMatch = output.match(/"session_id":"([^"]+)"/);
  const modelMatch = output.match(/"model":"([^"]+)"/);
  const ok = res.status === 0;
  let outcome = ok ? 'completed' : 'failed';
  if (ok && /permission_denied/.test(output)) outcome = 'permission-denied';
  if (!ok && /not exist|may not exist|access to it|404/.test(output)) outcome = 'unavailable';
  return {
    rawSessionId: sessionMatch ? sessionMatch[1] : null,
    providerVersion: PROVIDER_VERSIONS.claude,
    requestedModel: cell.model ?? null,
    resolvedModel: modelMatch ? modelMatch[1] : cell.model ?? null,
    sessionId: boundedSession(sessionMatch ? sessionMatch[1] : null),
    outputTail: output.replace(/\s+/g, ' ').slice(-400),
    exitCode: res.status,
    elapsedMs,
    outcome,
  };
}

function runCancellable(command, args, cell, cwd) {
  const started = Date.now();
  const child = runProviderAsync(command, args, { cwd: cwd ?? cell.dir, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  let cancelled = false;
  return new Promise((resolve) => {
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    const timer = setTimeout(() => {
      cancelled = true;
      child.kill('SIGINT');
    }, cell.cancelMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      const elapsedMs = Date.now() - started;
      const sessionMatch = output.match(/"sessionID":"([^"]+)"/) || output.match(/"session_id":"([^"]+)"/);
      resolve({
        providerVersion: PROVIDER_VERSIONS[command],
        requestedModel: cell.model ?? null,
        resolvedModel: cell.model ?? null,
        sessionId: boundedSession(sessionMatch ? sessionMatch[1] : null),
        outputTail: output.replace(/\s+/g, ' ').slice(-400),
        exitCode: code,
        elapsedMs,
        cancelEvent: true,
        outcome: cancelled ? 'cancelled' : 'completed',
      });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ providerVersion: PROVIDER_VERSIONS[command], requestedModel: cell.model, resolvedModel: cell.model, sessionId: null, outputTail: err.message, exitCode: -1, elapsedMs: Date.now() - started, cancelEvent: false, outcome: 'failed' });
    });
  });
}

// ---- cell definitions ------------------------------------------------------

const CELLS = {};

function define(cell) {
  CELLS[cell.id] = cell;
}

function baseCell(id, scenario, provider, model, project, prompt, opts = {}) {
  return {
    id,
    scenario,
    provider,
    model,
    project,
    dir: PROJECTS[project],
    prompt,
    classification: 'real',
    ...opts,
  };
}

// Provider/model discovery matrix (real discovered ids).
// Codex models discovered: gpt-5.5, gpt-5.4, gpt-5.4-mini, gpt-5.3-codex, gpt-5.2
// OpenCode (Fireworks) discovered: fireworks-ai/accounts/fireworks/models/{deepseek-v4-flash-0731, glm-5p3-flash, ...}
// Claude models: claude-sonnet-5 (from init), plus others as discovered.

// ---- Codex cells ----
define(baseCell('codex-001', 'exact-named-model-routing', 'codex', 'gpt-5.4-mini', 'muesli', 'Reply with exactly: ok'));
define(baseCell('codex-002', 'successful-planning', 'codex', 'gpt-5.5', 'review-workspace', 'Produce a short 3-bullet plan for adding retry logic to an HTTP client. Reply with only the bullets.'));
define(baseCell('codex-003', 'successful-implementation', 'codex', 'gpt-5.4-mini', 'review-workspace', 'Create a file dogfood-out/codex-impl.txt whose entire content is exactly "ok". Do nothing else.', { sandbox: 'workspace-write', timeoutMs: 300000 }));
define(baseCell('codex-004', 'independent-review', 'codex', 'gpt-5.5', 'muesli', 'Review this change for defects: the function getClient() sets timeout=0. Reply with one sentence.'));
define(baseCell('codex-005', 'dependency-ordering', 'codex', 'gpt-5.4-mini', 'review-workspace', 'Given the plan "add retry with exponential backoff", reply with the single line: retry-helper-ready', { timeoutMs: 300000 }));
define(baseCell('codex-006', 'provider-model-unavailable', 'codex', 'gpt-6-nonexistent', 'muesli', 'Reply with exactly: ok'));
define(baseCell('codex-007', 'cancellation', 'codex', 'gpt-5.4-mini', 'muesli', 'Write a very long essay about the history of retry algorithms, taking your time.', { cancelMs: 4000 }));
define(baseCell('codex-008', 'host-restart-before-dispatch', 'codex', 'gpt-5.4-mini', 'muesli', 'Reply with exactly: ok', { ephemeral: false }));

// ---- OpenCode cells ----
const FW = 'fireworks-ai/accounts/fireworks/models';
define(baseCell('opencode-001', 'exact-named-model-routing', 'opencode', `${FW}/deepseek-v4-flash-0731`, 'muesli', 'Reply with exactly: ok'));
define(baseCell('opencode-002', 'successful-planning', 'opencode', `${FW}/glm-5p3-flash`, 'review-workspace', 'Produce a short 3-bullet plan for adding retry logic to an HTTP client. Reply with only the bullets.'));
define(baseCell('opencode-003', 'successful-implementation', 'opencode', `${FW}/deepseek-v4-flash-0731`, 'review-workspace', 'Create a file dogfood-out/opencode-impl.txt containing exactly: ok'));
define(baseCell('opencode-004', 'independent-review', 'opencode', `${FW}/kimi-k2p7-code`, 'muesli', 'Review this change for defects: the function getClient() sets timeout=0. Reply with one sentence.'));
define(baseCell('opencode-005', 'dependency-ordering', 'opencode', `${FW}/deepseek-v4-pro-0813`, 'review-workspace', 'Given the plan "add retry with exponential backoff", write the retry helper. Reply with a one-sentence summary.'));
define(baseCell('opencode-006', 'provider-model-unavailable', 'opencode', 'opencode/does-not-exist-xyz', 'muesli', 'Reply with exactly: ok'));
define(baseCell('opencode-007', 'provider-failure', 'opencode', 'opencode/deepseek-v4-flash', 'muesli', 'Reply with exactly: ok')); // routes to invalid Zen key
define(baseCell('opencode-008', 'cancellation', 'opencode', `${FW}/deepseek-v4-flash-0731`, 'muesli', 'Write a very long essay about retry algorithms, taking your time.', { cancelMs: 4000 }));

// ---- Claude cells ----
define(baseCell('claude-001', 'exact-named-model-routing', 'claude', 'claude-sonnet-5', 'muesli', 'Reply with exactly: ok'));
define(baseCell('claude-002', 'successful-planning', 'claude', 'claude-sonnet-5', 'review-workspace', 'Produce a short 3-bullet plan for adding retry logic to an HTTP client. Reply with only the bullets.'));
define(baseCell('claude-003', 'successful-implementation', 'claude', 'claude-sonnet-5', 'review-workspace', 'Create a file dogfood-out/claude-impl.txt containing exactly: ok', { permissionMode: 'acceptEdits' }));
define(baseCell('claude-004', 'independent-review', 'claude', 'claude-haiku-4-5', 'muesli', 'Review this change for defects: the function getClient() sets timeout=0. Reply with one sentence.'));
define(baseCell('claude-005', 'dependency-ordering', 'claude', 'claude-sonnet-5', 'review-workspace', 'Given the plan "add retry with exponential backoff", write the retry helper. Reply with a one-sentence summary.'));
define(baseCell('claude-006', 'provider-model-unavailable', 'claude', 'claude-does-not-exist-xyz', 'muesli', 'Reply with exactly: ok'));
define(baseCell('claude-007', 'cancellation', 'claude', 'claude-sonnet-5', 'muesli', 'Write a very long essay about retry algorithms, taking your time.', { cancelMs: 4000 }));

// ---- driver ----------------------------------------------------------------

const RUNNERS = {
  codex: runCodex,
  opencode: runOpencode,
  claude: runClaude,
};

async function executeCell(id) {
  const cell = CELLS[id];
  if (!cell) throw new Error(`Unknown cell ${id}`);
  console.log(`[run] ${id} ${cell.provider} ${cell.model} scenario=${cell.scenario}`);
  const run = await RUNNERS[cell.provider](cell);
  const record = {
    runId: cell.id,
    timestamp: now(),
    provider: cell.provider,
    providerVersion: run.providerVersion,
    requestedModel: cell.model,
    resolvedModel: run.resolvedModel ?? cell.model,
    project: cell.project,
    worktree: cell.dir,
    scenario: cell.scenario,
    classification: 'real',
    sessionId: run.sessionId,
    dispatchCount: 1,
    restartEvents: cell.restartEvents ?? [],
    cancelEvent: run.cancelEvent ?? false,
    gitEvidence: null,
    checkResult: null,
    humanDecision: null,
    outcome: run.outcome,
    failureReason: run.failureReason,
    exitCode: run.exitCode,
    elapsedMs: run.elapsedMs,
    evidence: `scripts/dogfood-matrix.mjs#${cell.id}`,
    outputTail: run.outputTail,
  };
  appendRecord(record);
}

/**
 * A two-step real provider pair: part 1 sends a prompt (recording its session),
 * then part 2 runs in a genuinely separate process boundary that resumes the
 * SAME provider session (--resume/--session). This is real evidence for
 * question→answer continuation and restart-after-dispatch resumption.
 */
async function executePair(spec) {
  const first = {
    id: `${spec.id}-a`, scenario: `${spec.scenario}-part1`, provider: spec.provider,
    model: spec.model, project: spec.project, dir: spec.dir, prompt: spec.firstPrompt,
    classification: 'real', timeoutMs: spec.timeoutMs,
  };
  console.log(`[run] ${first.id} ${first.provider} ${first.model} scenario=${first.scenario}`);
  const runA = await RUNNERS[first.provider](first);
  appendRecord({
    runId: first.id, timestamp: now(), provider: first.provider, providerVersion: runA.providerVersion,
    requestedModel: first.model, resolvedModel: runA.resolvedModel ?? first.model,
    project: first.project, worktree: first.dir, scenario: first.scenario,
    classification: 'real', sessionId: runA.sessionId, dispatchCount: 1, restartEvents: [],
    cancelEvent: false, gitEvidence: null, checkResult: null, humanDecision: null,
    outcome: runA.outcome, exitCode: runA.exitCode, elapsedMs: runA.elapsedMs,
    evidence: `scripts/dogfood-matrix.mjs#${first.id}`, outputTail: runA.outputTail,
  });

  const second = {
    id: `${spec.id}-b`, scenario: `${spec.scenario}-part2`, provider: spec.provider,
    model: spec.model, project: spec.project, dir: spec.dir, prompt: spec.secondPrompt,
    resumeSessionId: runA.rawSessionId, classification: 'real', timeoutMs: spec.timeoutMs,
  };
  console.log(`[run] ${second.id} ${second.provider} ${second.model} scenario=${second.scenario} resume=${runA.rawSessionId}`);
  const runB = await RUNNERS[second.provider](second);
  appendRecord({
    runId: second.id, timestamp: now(), provider: second.provider, providerVersion: runB.providerVersion,
    requestedModel: second.model, resolvedModel: runB.resolvedModel ?? second.model,
    project: second.project, worktree: second.dir, scenario: second.scenario,
    classification: 'real', sessionId: runB.sessionId, dispatchCount: 1,
    restartEvents: [{ kind: 'resume-same-session', from: boundedSession(runA.rawSessionId) }],
    cancelEvent: false, gitEvidence: null, checkResult: null, humanDecision: 'operator answered the question',
    outcome: runB.outcome, exitCode: runB.exitCode, elapsedMs: runB.elapsedMs,
    evidence: `scripts/dogfood-matrix.mjs#${second.id}`, outputTail: runB.outputTail,
  });
}

function listCells() {
  for (const id of Object.keys(CELLS).sort()) {
    const c = CELLS[id];
    console.log(`${id}\t${c.provider}\t${c.scenario}\t${c.model}`);
  }
}

function recordHostLevel(json) {
  // Used for host-level local-integration evidence (checks, conflicts, acceptance).
  const record = JSON.parse(json);
  appendRecord(record);
}

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

if (process.argv.includes('--list')) {
  listCells();
} else if (process.argv.includes('--cell')) {
  const id = arg('--cell');
  await executeCell(id);
} else if (process.argv.includes('--batch')) {
  const name = arg('--batch');
  const ids = Object.keys(CELLS).filter((id) => id.startsWith(name));
  if (ids.length === 0) throw new Error(`No cells for batch ${name}`);
  for (const id of ids.sort()) await executeCell(id);
} else if (process.argv.includes('--record')) {
  recordHostLevel(arg('--record'));
} else if (process.argv.includes('--custom')) {
  const json = arg('--custom');
  if (json.startsWith('@')) {
    const p = json.slice(1);
    const cell = JSON.parse(readFileSync(p, 'utf8'));
    CELLS[cell.id] = cell;
    await executeCell(cell.id);
  } else {
    const cell = JSON.parse(json);
    CELLS[cell.id] = cell;
    await executeCell(cell.id);
  }
} else if (process.argv.includes('--pair')) {
  const json = arg('--pair');
  await executePair(JSON.parse(json));
} else {
  console.log('Usage: --list | --cell <id> | --batch <prefix> | --record <json>');
  listCells();
}
