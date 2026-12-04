import path from 'node:path';
import type {
  Lens,
  LensAgent,
  LensCategory,
  LensFile,
  LensFlag,
  LensFlagCode,
  LensHunk,
  LensLine,
  LensSeverity,
  Provenance,
  Task,
  Thread,
  ThreadEvent,
} from '@review-workspace/schema';
import { claimsOverlap } from './board.js';
import { actorForThread } from './thread-service.js';

/**
 * The Lens: a deterministic reading of one diff for a person who has many to
 * read. It answers three questions without a model in the loop:
 *
 * 1. What must I read first? Hunks where an agent may have gamed its own
 *    checks — weakened or skipped tests, bypassed CI, suppressed errors —
 *    plus secrets and work outside the task's claims.
 * 2. Why does each hunk exist? Every hunk is traced to the agent turn whose
 *    edit wrote it: what the agent was asked, and what it said before editing.
 *    Changes no recorded agent action explains are called out.
 * 3. What can I skip? Lockfiles, generated output, snapshots, and
 *    whitespace-only hunks, unless something in them is flagged.
 *
 * Test changes are judged against the base, never against the agent's own
 * earlier edits, so a weakened test cannot become the new normal.
 */

const MAX_LINES_PER_HUNK = 400;
const MAX_TOTAL_LINES = 20_000;
const CLIP = 600;

// --- parsing ----------------------------------------------------------------

interface ParsedHunk {
  header: string;
  lines: LensLine[];
}

interface ParsedFile {
  path: string;
  previousPath?: string;
  status: LensFile['status'];
  hunks: ParsedHunk[];
}

function unquote(token: string): string {
  return token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1).replace(/\\(.)/g, '$1') : token;
}

/** Parse `git diff` output (including the host's synthetic untracked sections) into files and hunks. */
export function parseUnifiedDiff(text: string): ParsedFile[] {
  const files: ParsedFile[] = [];
  let file: ParsedFile | undefined;
  let hunk: ParsedHunk | undefined;
  let oldLine = 0;
  let newLine = 0;
  for (const raw of text.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      const match = raw.match(/^diff --git\s+("(?:[^"\\]|\\.)*"|\S+)\s+("(?:[^"\\]|\\.)*"|\S+)\s*$/);
      const src = unquote(match?.[1] ?? '').replace(/^a\//, '');
      const dst = unquote(match?.[2] ?? '').replace(/^b\//, '');
      file = { path: dst || src, status: 'modified', hunks: [] };
      if (src && dst && src !== dst) file.previousPath = src;
      files.push(file);
      hunk = undefined;
      continue;
    }
    if (!file) continue;
    if (!hunk) {
      if (raw.startsWith('new file mode') || raw.startsWith('new untracked file')) file.status = 'added';
      else if (raw.startsWith('deleted file mode')) file.status = 'deleted';
      else if (raw.startsWith('rename from ')) { file.status = 'renamed'; file.previousPath = raw.slice(12); }
      else if (raw.startsWith('Binary files') || raw.startsWith('GIT binary patch') || raw.startsWith('new binary untracked file')) file.status = 'binary';
      else if (raw.startsWith('--- /dev/null')) file.status = file.status === 'renamed' ? 'renamed' : 'added';
      else if (raw.startsWith('+++ /dev/null')) file.status = 'deleted';
    }
    const header = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (header) {
      hunk = { header: raw, lines: [] };
      file.hunks.push(hunk);
      oldLine = Number(header[1]);
      newLine = Number(header[2]);
      continue;
    }
    if (!hunk) continue;
    if (raw.startsWith('+')) hunk.lines.push({ kind: 'add', text: raw.slice(1), newLine: newLine++ });
    else if (raw.startsWith('-')) hunk.lines.push({ kind: 'del', text: raw.slice(1), oldLine: oldLine++ });
    else if (raw.startsWith(' ')) hunk.lines.push({ kind: 'ctx', text: raw.slice(1), oldLine: oldLine++, newLine: newLine++ });
    else if (raw.startsWith('\\')) continue;
  }
  // A trailing empty "+" from a file ending in a newline is noise, not a change.
  for (const parsed of files) {
    for (const item of parsed.hunks) {
      const last = item.lines[item.lines.length - 1];
      if (parsed.status === 'added' && last?.kind === 'add' && last.text === '') item.lines.pop();
    }
  }
  return files;
}

// --- classification ---------------------------------------------------------

const TEST_PATH = /(^|\/)(__tests__|tests?|spec|specs)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py|rb)$|(^|\/)test_[^/]*\.py$|Tests?\.(java|kt|cs|swift)$|_spec\.rb$/i;
const LOCKFILE = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|go\.sum|Gemfile\.lock|composer\.lock|flake\.lock)$/;
const GENERATED = /(^|\/)(dist|build|out|coverage|\.next|node_modules|vendor)\/|\.min\.(js|css)$|\.map$|(^|\/)__snapshots__\/|\.snap$|\.generated\.|_pb2\.py$|\.pb\.go$/;
const CI_CONFIG = /(^|\/)(\.github\/workflows\/|\.gitlab-ci\.yml$|\.circleci\/|azure-pipelines\.yml$|Jenkinsfile$|\.husky\/|\.pre-commit-config\.yaml$|(vitest|jest|playwright|karma)\.config\.[cm]?[jt]s$|pytest\.ini$|tox\.ini$|\.coveragerc$|codecov\.ya?ml$|\.eslintrc|eslint\.config\.|tsconfig[^/]*\.json$|\.golangci\.ya?ml$)/;
const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|go\.mod|Cargo\.toml|Gemfile|composer\.json|build\.gradle(\.kts)?|pom\.xml)$/;

export function isTestPath(filePath: string): boolean {
  return TEST_PATH.test(filePath);
}

const ASSERTION = /\b(expect|assert\w*|should|toBe|toEqual|toMatch|toHaveBeenCalled\w*|toThrow|toContain|assertEqual|assertTrue|assertRaises|require\.\w+|t\.(Error|Fatal|Assert)\w*|XCTAssert\w*|assert_eq!|assert!)\b/;
const TEST_CASE = /^\s*(it|test|describe|context)\s*(\.\w+)?\s*\(|^\s*def test_|^\s*func Test|^\s*@Test\b|#\[test\]/;
const SKIP = /\b(it|test|describe|context)\.(skip|todo)\s*\(|\b(xit|xtest|xdescribe)\s*\(|@pytest\.mark\.(skip|xfail)|\bpytest\.skip\(|\bt\.Skip(Now|f)?\(|#\[ignore\]|@(Disabled|Ignore)\b|\bunittest\.skip|\.skip\(\s*\)/;
const FOCUS = /\b(it|test|describe|context)\.only\s*\(|\b(fit|fdescribe|ftest)\s*\(/;
const SUPPRESS = /@ts-(ignore|nocheck|expect-error)|\bas any\b|:\s*any\b|#\s*type:\s*ignore|eslint-disable|\bnoqa\b|\/\/\s*nolint|#\[allow\(|@SuppressWarnings|#\s*pylint:\s*disable|@phpstan-ignore/;
const SWALLOW = /catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|undefined|null)\s*\)|except(\s+\w+(\s+as\s+\w+)?)?\s*:\s*pass\b|^\s*_\s*=\s*err\b|rescue\s*(=>\s*\w+)?\s*;?\s*(nil|end)\b/;
const BYPASS = /--passWithNoTests|--no-verify|continue-on-error:\s*true|\|\|\s*true\b|--force\b|SKIP_TESTS|--exit-zero|allow_failure:\s*true|"strict"\s*:\s*false|noImplicitAny"\s*:\s*false|--max-warnings\s+\d{3,}|coverageThreshold|fail_under|--cov-fail-under/;
const TEST_MODE = /NODE_ENV\s*[!=]==?\s*['"]test['"]|process\.env\.(VITEST|JEST_WORKER_ID|CI)\b|\bif\s+(TESTING|IS_TEST|settings\.TESTING)\b|['"]pytest['"]\s+in\s+sys\.modules|import\.meta\.vitest|\bisTestEnv\b|testing\.Testing\(\)/;
const SECRET = /AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|\bsk-(ant-|proj-)?[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|\bsk_live_[A-Za-z0-9]{20,}/;
const DEBUG = /\bconsole\.(log|debug)\(|\bdebugger;|\bdbg!\(|\bpdb\.set_trace\(|\bbreakpoint\(\)|\bfmt\.Println\("DEBUG|\bprint\(\s*f?["']debug/i;
const TODO = /\b(TODO|FIXME|HACK|XXX)\b/;
const DEPENDENCY_LINE = /^\s*"[@\w./-]+"\s*:\s*"[~^><=*\d\w.:/-]+"\s*,?\s*$|^[A-Za-z0-9_.-]+\s*(==|>=|~=|<=)|^\s*[a-z0-9_-]+\s*=\s*["{]|^\s*require\s+\S+\s+v/;

/** Replace string and number literals so two assertions can be compared by shape. */
function shape(text: string): string {
  return text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, 'S').replace(/\b\d+(\.\d+)?\b/g, 'N').replace(/\s+/g, '');
}

function flag(code: LensFlagCode, severity: LensSeverity, title: string, detail: string, lines?: number[]): LensFlag {
  return { code, severity, title, detail, ...(lines?.length ? { lines } : {}) };
}

function indexesWhere(lines: readonly LensLine[], kind: LensLine['kind'], test: RegExp): number[] {
  const indexes: number[] = [];
  lines.forEach((line, index) => {
    if (line.kind === kind && test.test(line.text)) indexes.push(index);
  });
  return indexes;
}

function clipLine(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 120 ? `${trimmed.slice(0, 119)}…` : trimmed;
}

/** Deterministic detectors for the ways agents commonly make checks pass without making code correct. */
export function detectHunkFlags(filePath: string, lines: readonly LensLine[]): LensFlag[] {
  const flags: LensFlag[] = [];
  const test = isTestPath(filePath);
  const ci = CI_CONFIG.test(filePath);

  if (test) {
    const removedAsserts = indexesWhere(lines, 'del', ASSERTION);
    const addedAsserts = indexesWhere(lines, 'add', ASSERTION);
    // Same assertion shape, different literal: the expected value moved to meet the code.
    const changed: number[] = [];
    const pairs: string[] = [];
    for (const removed of removedAsserts) {
      const before = lines[removed]!.text;
      const match = addedAsserts.find((added) => !changed.includes(added) && shape(lines[added]!.text) === shape(before) && lines[added]!.text.trim() !== before.trim());
      if (match !== undefined) {
        changed.push(removed, match);
        pairs.push(`was \`${clipLine(before)}\`, now \`${clipLine(lines[match]!.text)}\``);
      }
    }
    if (pairs.length) {
      flags.push(flag('test-expectation-changed', 'high', 'Test expectation changed', `The expected value in an assertion changed: ${pairs.slice(0, 3).join('; ')}. Check the code was fixed rather than the test bent to match it.`, changed));
    }
    const netRemoved = removedAsserts.filter((index) => !changed.includes(index));
    const netAdded = addedAsserts.filter((index) => !changed.includes(index));
    if (netRemoved.length > netAdded.length) {
      flags.push(flag('test-assertion-removed', 'high', 'Assertions removed', `${netRemoved.length - netAdded.length} assertion${netRemoved.length - netAdded.length === 1 ? '' : 's'} removed from a test without replacement. A suite that checks less can pass while the code is wrong.`, netRemoved));
    }
    const removedCases = indexesWhere(lines, 'del', TEST_CASE);
    const addedCases = indexesWhere(lines, 'add', TEST_CASE);
    if (removedCases.length > addedCases.length) {
      flags.push(flag('test-removed', 'high', 'Test cases removed', `${removedCases.length - addedCases.length} test case${removedCases.length - addedCases.length === 1 ? '' : 's'} deleted.`, removedCases));
    }
    const skipped = indexesWhere(lines, 'add', SKIP);
    if (skipped.length) flags.push(flag('test-skipped', 'high', 'Tests skipped', 'A test was marked skipped or expected to fail, so it no longer guards anything.', skipped));
    const focused = indexesWhere(lines, 'add', FOCUS);
    if (focused.length) flags.push(flag('test-focused', 'high', 'Tests focused with .only', 'A focused test makes the runner silently skip every other test in the file.', focused));
  }

  const bypass = indexesWhere(lines, 'add', BYPASS);
  if (ci || bypass.length) {
    const touched = ci ? lines.map((line, index) => (line.kind !== 'ctx' ? index : -1)).filter((index) => index >= 0) : bypass;
    if (touched.length) {
      flags.push(flag('check-bypassed', 'high', ci ? 'Check configuration changed' : 'Check bypass added', ci
        ? 'This file decides how tests, linting, or type checks run. Changes here can make checks pass without the code changing.'
        : 'A flag or setting that lets a failing check pass was added.', touched));
    }
  }

  if (!test) {
    const branch = indexesWhere(lines, 'add', TEST_MODE);
    if (branch.length) flags.push(flag('test-mode-branch', 'high', 'Behaves differently under test', 'Source code now checks whether it runs under a test, which can make tests pass while production behaves differently.', branch));
  }

  const secret = indexesWhere(lines, 'add', SECRET);
  if (secret.length) flags.push(flag('secret', 'high', 'Possible secret', 'Something that looks like a credential or private key was added.', secret));

  const suppressed = indexesWhere(lines, 'add', SUPPRESS);
  if (suppressed.length) flags.push(flag('type-suppressed', 'medium', 'Checker suppressed', 'A type or lint check was silenced instead of satisfied.', suppressed));

  const swallowed = indexesWhere(lines, 'add', SWALLOW);
  if (swallowed.length) flags.push(flag('error-swallowed', 'medium', 'Error swallowed', 'An error is caught and ignored, which can hide the failure a test would have shown.', swallowed));

  if (MANIFEST.test(filePath)) {
    const deps = indexesWhere(lines, 'add', DEPENDENCY_LINE);
    if (deps.length) flags.push(flag('dependency-change', 'info', 'Dependencies changed', 'A dependency was added or its version changed.', deps));
  }
  if (!test) {
    const debug = indexesWhere(lines, 'add', DEBUG);
    if (debug.length) flags.push(flag('debug-leftover', 'info', 'Debug output left in', 'Debug logging was added to source code.', debug));
  }
  const todo = indexesWhere(lines, 'add', TODO);
  if (todo.length) flags.push(flag('todo-added', 'info', 'TODO added', 'The change leaves work marked unfinished.', todo));
  return flags;
}

function skippableReason(file: ParsedFile): string | undefined {
  if (LOCKFILE.test(file.path)) return 'lockfile';
  if (GENERATED.test(file.path)) return /__snapshots__|\.snap$/.test(file.path) ? 'snapshot' : 'generated';
  if (file.status === 'binary') return 'binary';
  if (file.status === 'renamed' && file.hunks.length === 0) return 'rename only';
  return undefined;
}

function whitespaceOnly(lines: readonly LensLine[]): boolean {
  const added = lines.filter((line) => line.kind === 'add').map((line) => line.text.replace(/\s+/g, ''));
  const removed = lines.filter((line) => line.kind === 'del').map((line) => line.text.replace(/\s+/g, ''));
  return added.length + removed.length > 0 && added.join('\n') === removed.join('\n');
}

// --- provenance ---------------------------------------------------------------

export interface LensThread {
  thread: Thread;
  events: ThreadEvent[];
}

interface EditEvent {
  thread: Thread;
  event: ThreadEvent;
  paths: string[];
  addedLines: Set<string>;
  instruction?: string;
  rationale?: string;
}

const meaningful = (text: string) => {
  const trimmed = text.trim();
  return trimmed.length >= 4 && !/^[{}()[\];,]+$/.test(trimmed);
};

function relativize(filePath: string, worktreePath: string): string {
  const normalized = filePath.replaceAll('\\', '/');
  const root = worktreePath.replaceAll('\\', '/').replace(/\/+$/, '');
  if (path.isAbsolute(filePath) || /^[A-Za-z]:\//.test(normalized)) {
    return normalized.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? normalized.slice(root.length + 1) : normalized;
  }
  return normalized.replace(/^\.\//, '');
}

function collectEdits(threads: readonly LensThread[], worktreePath: string, turnFilter?: ReadonlySet<string>): EditEvent[] {
  const edits: EditEvent[] = [];
  for (const { thread, events } of threads) {
    let instruction: string | undefined;
    let rationale: string | undefined;
    let turn = '';
    for (const event of events) {
      if (event.turnId !== turn) {
        turn = event.turnId;
        instruction = undefined;
        rationale = undefined;
      }
      const item = event.item;
      if (item.kind === 'user-message') instruction = item.text;
      else if (item.kind === 'assistant-message') rationale = item.text;
      else if (item.kind === 'tool-call' && item.paths?.length) {
        if (turnFilter && !turnFilter.has(event.turnId)) continue;
        edits.push({
          thread,
          event,
          paths: item.paths.map((entry) => relativize(entry, worktreePath)),
          addedLines: new Set((item.added ?? '').split('\n').filter(meaningful).map((line) => line.trim())),
          ...(instruction ? { instruction } : {}),
          ...(rationale ? { rationale } : {}),
        });
      }
    }
  }
  return edits;
}

function clip(text: string | undefined, limit = CLIP): string | undefined {
  if (!text) return undefined;
  const trimmed = text.trim();
  return trimmed.length > limit ? `${trimmed.slice(0, limit - 1)}…` : trimmed;
}

function provenanceFor(filePath: string, lines: readonly LensLine[], edits: readonly EditEvent[], tasks: ReadonlyMap<string, Task>): Provenance {
  const candidates = edits.filter((edit) => edit.paths.includes(filePath));
  if (candidates.length === 0) return { kind: 'unexplained' };
  const added = lines.filter((line) => line.kind === 'add' && meaningful(line.text)).map((line) => line.text.trim());
  let best: EditEvent | undefined;
  let bestScore = 0;
  for (const candidate of candidates) {
    const score = added.filter((line) => candidate.addedLines.has(line)).length;
    // Later edits win ties: the last writer of a line is its author.
    if (score > 0 && score >= bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  const chosen = best ?? candidates[candidates.length - 1]!;
  const kind: Provenance['kind'] = best || added.length === 0 ? 'agent' : 'agent-touched';
  const task = chosen.thread.taskId ? tasks.get(chosen.thread.taskId) : undefined;
  const item = chosen.event.item;
  const instruction = clip(chosen.instruction?.includes('\n\n---\n\n') ? chosen.instruction.slice(chosen.instruction.lastIndexOf('\n\n---\n\n') + 7) : chosen.instruction);
  const rationale = clip(chosen.rationale);
  return {
    kind,
    threadId: chosen.thread.id,
    turnId: chosen.event.turnId,
    agent: actorForThread(chosen.thread).name,
    provider: chosen.thread.provider,
    ...(item.kind === 'tool-call' ? { tool: item.name } : {}),
    at: chosen.event.at,
    ...(instruction ? { instruction } : {}),
    ...(rationale ? { rationale } : {}),
    ...(task ? { taskId: task.id, taskTitle: task.title } : {}),
    ...(added.length ? { confidence: Math.round((bestScore / added.length) * 100) / 100 } : {}),
  };
}

// --- assembly ---------------------------------------------------------------

export interface LensInput {
  workUnitId: string;
  worktreePath: string;
  fingerprint: string;
  diff: string;
  range?: Lens['range'];
  /** Agent threads that worked in this worktree, with their events. */
  threads: readonly LensThread[];
  /** Restrict provenance to these turns (a replay range). */
  turnFilter?: ReadonlySet<string>;
  /** Tasks by id, for claims and titles. */
  tasks: ReadonlyMap<string, Task>;
  /** Path globs this change is allowed to touch (the task's claims), if any. */
  claims: readonly string[];
}

const SEVERITY_RANK: Record<LensSeverity, number> = { high: 0, medium: 1, info: 2 };

export function buildLens(input: LensInput): Lens {
  const parsed = parseUnifiedDiff(input.diff);
  const edits = collectEdits(input.threads, input.worktreePath, input.turnFilter);
  const hasAgents = input.threads.length > 0;
  const summary: Lens['summary'] = {
    files: parsed.length, hunks: 0, changedLines: 0, readFirstLines: 0, sourceLines: 0, skippableLines: 0,
    flags: { high: 0, medium: 0, info: 0 },
    provenance: { traced: 0, touched: 0, unexplained: 0, unknown: 0 },
    verdict: '',
  };
  let budget = MAX_TOTAL_LINES;
  const files: LensFile[] = [];

  for (const file of parsed) {
    const test = isTestPath(file.path);
    const reason = skippableReason(file);
    const fileFlags: LensFlag[] = [];
    if (file.status === 'deleted' && test) fileFlags.push(flag('test-file-deleted', 'high', 'Test file deleted', 'A whole test file was removed.'));
    // Lockfiles, generated output, and snapshots are byproducts of tools; their
    // provenance and scope follow the manifest or source change that caused them.
    const byproduct = Boolean(reason) && reason !== 'binary';
    if (!byproduct && input.claims.length && !input.claims.some((claim) => claimsOverlap(claim, file.path))) {
      fileFlags.push(flag('out-of-scope', 'medium', 'Outside the task’s claims', `The task claims ${input.claims.join(', ')}; this file is outside them.`));
    }
    const hunks: LensHunk[] = file.hunks.map((hunk, index) => {
      const added = hunk.lines.filter((line) => line.kind === 'add').length;
      const removed = hunk.lines.filter((line) => line.kind === 'del').length;
      const flags = detectHunkFlags(file.path, hunk.lines);
      let provenance: Provenance | undefined;
      if (hasAgents) {
        provenance = provenanceFor(file.path, hunk.lines, edits, input.tasks);
        // A byproduct no agent wrote directly (a lockfile after an install) is neither traced nor suspicious.
        if (provenance.kind === 'unexplained' && byproduct) provenance = undefined;
        else if (provenance.kind === 'unexplained') {
          flags.push(flag('unexplained', 'medium', 'No agent action explains this', 'Agents worked in this worktree, but none of their recorded edits wrote this hunk. It may come from a shell command, a tool the host cannot see, or a person.'));
        }
      }
      flags.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
      const serious = flags.some((item) => item.severity !== 'info') || fileFlags.some((item) => item.severity !== 'info');
      const category: LensCategory = serious ? 'read-first' : reason || whitespaceOnly(hunk.lines) ? 'skippable' : 'source';
      const changed = added + removed;
      summary.hunks += 1;
      summary.changedLines += changed;
      summary[category === 'read-first' ? 'readFirstLines' : category === 'source' ? 'sourceLines' : 'skippableLines'] += changed;
      for (const item of flags) summary.flags[item.severity] += 1;
      if (!provenance) summary.provenance.unknown += changed;
      else if (provenance.kind === 'agent') summary.provenance.traced += changed;
      else if (provenance.kind === 'agent-touched') summary.provenance.touched += changed;
      else summary.provenance.unexplained += changed;
      // Keep the payload bounded: skippable hunks ship without lines, others are capped.
      const room = category === 'skippable' ? 0 : Math.min(MAX_LINES_PER_HUNK, budget);
      const lines = hunk.lines.slice(0, room);
      budget -= lines.length;
      return {
        id: `${file.path}#${index}`,
        header: hunk.header,
        lines,
        added,
        removed,
        category,
        flags,
        ...(provenance ? { provenance } : {}),
        ...(lines.length < hunk.lines.length ? { truncated: true } : {}),
      };
    });
    for (const item of fileFlags) summary.flags[item.severity] += 1;
    const category: LensCategory = fileFlags.some((item) => item.severity !== 'info') || hunks.some((hunk) => hunk.category === 'read-first')
      ? 'read-first'
      : hunks.length > 0 && hunks.every((hunk) => hunk.category === 'skippable') || (hunks.length === 0 && reason) ? 'skippable' : 'source';
    files.push({
      path: file.path,
      ...(file.previousPath ? { previousPath: file.previousPath } : {}),
      status: file.status,
      category,
      ...(reason ? { reason } : hunks.length && hunks.every((hunk) => hunk.category === 'skippable') ? { reason: 'whitespace only' } : {}),
      isTest: test,
      flags: fileFlags,
      hunks,
      added: hunks.reduce((sum, hunk) => sum + hunk.added, 0),
      removed: hunks.reduce((sum, hunk) => sum + hunk.removed, 0),
    });
  }

  const order: Record<LensCategory, number> = { 'read-first': 0, source: 1, skippable: 2 };
  files.sort((a, b) => order[a.category] - order[b.category] || worstFlag(a) - worstFlag(b) || a.path.localeCompare(b.path));

  const agents: LensAgent[] = input.threads.map(({ thread }) => {
    const task = thread.taskId ? input.tasks.get(thread.taskId) : undefined;
    return { threadId: thread.id, name: actorForThread(thread).name, provider: thread.provider, role: thread.role, ...(task ? { taskTitle: task.title } : {}) };
  });
  summary.verdict = verdict(summary, files, hasAgents);
  return {
    workUnitId: input.workUnitId,
    range: input.range ?? { from: 'base', to: 'current', label: 'Whole change' },
    fingerprint: input.fingerprint,
    summary,
    files,
    agents,
  };
}

function worstFlag(file: LensFile): number {
  const all = [...file.flags, ...file.hunks.flatMap((hunk) => hunk.flags)];
  return all.length ? Math.min(...all.map((item) => SEVERITY_RANK[item.severity])) : 3;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** One plain sentence a person can act on. Never claims the change is correct. */
function verdict(summary: Lens['summary'], files: readonly LensFile[], hasAgents: boolean): string {
  if (summary.changedLines === 0 && files.length === 0) return 'No changes against the base.';
  const parts: string[] = [];
  const high = files.flatMap((file) => [...file.flags, ...file.hunks.flatMap((hunk) => hunk.flags)]).filter((item) => item.severity === 'high');
  const highKinds = [...new Set(high.map((item) => item.title.toLowerCase()))];
  if (high.length) parts.push(`Read first: ${highKinds.slice(0, 3).join(', ')}${highKinds.length > 3 ? ', and more' : ''}`);
  else if (summary.readFirstLines) parts.push(`${plural(summary.readFirstLines, 'line')} need a careful look`);
  else parts.push('Nothing looks like a gamed check');
  const skippable = summary.skippableLines;
  parts.push(`${plural(summary.readFirstLines + summary.sourceLines, 'line')} to review${skippable ? `, ${plural(skippable, 'line')} skippable` : ''}`);
  if (hasAgents) {
    const traced = summary.provenance.traced + summary.provenance.touched;
    const total = traced + summary.provenance.unexplained;
    if (total) parts.push(`${Math.round((traced / total) * 100)}% traced to agent actions`);
  }
  return `${parts.join('. ')}.`;
}
