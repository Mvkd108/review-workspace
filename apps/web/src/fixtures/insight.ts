import type { Lens, LensFile, LensFlag, LensHunk, LensLine, MapEntry, MapTree, ProjectMap, Provenance, Timeline } from '@review-workspace/schema';

/**
 * A realistic demo of the Lens, Replay, and the living map, used by the
 * fixture harness and component tests. It mirrors what the host computes for
 * a two-agent change: one bent test, one skipped test, a CI bypass, a script
 * no agent wrote, and the ordinary source change that motivated it all.
 */

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

export const DEMO_AGENTS = {
  builder: { threadId: 'thread-7c1e2a', name: 'Agent 7c1e2a (claude-code)', provider: 'claude-code' as const },
  tester: { threadId: 'thread-b94d10', name: 'Agent b94d10 (codex)', provider: 'codex' as const },
};

function lines(spec: string, oldStart = 1, newStart = 1): LensLine[] {
  let oldLine = oldStart;
  let newLine = newStart;
  return spec.split('\n').map((raw) => {
    if (raw.startsWith('+')) return { kind: 'add', text: raw.slice(1), newLine: newLine++ };
    if (raw.startsWith('-')) return { kind: 'del', text: raw.slice(1), oldLine: oldLine++ };
    return { kind: 'ctx', text: raw.slice(1), oldLine: oldLine++, newLine: newLine++ };
  });
}

function provenance(agent: keyof typeof DEMO_AGENTS, turn: number, tool: string, instruction: string, rationale: string, minutesAgo: number, confidence = 1): Provenance {
  const who = DEMO_AGENTS[agent];
  return { kind: 'agent', threadId: who.threadId, turnId: `turn-${turn}`, agent: who.name, provider: who.provider, tool, at: at(minutesAgo), instruction, rationale, taskId: 'task-csv', taskTitle: 'CSV export for invoices', confidence };
}

function hunk(id: string, header: string, body: LensLine[], category: LensHunk['category'], flags: LensFlag[], prov?: Provenance): LensHunk {
  return {
    id, header, lines: category === 'skippable' ? [] : body, category, flags,
    added: body.filter((line) => line.kind === 'add').length,
    removed: body.filter((line) => line.kind === 'del').length,
    ...(prov ? { provenance: prov } : {}),
  };
}

function file(path: string, status: LensFile['status'], category: LensFile['category'], hunks: LensHunk[], flags: LensFlag[] = [], reason?: string): LensFile {
  return {
    path, status, category, isTest: /\.test\.|__snapshots__/.test(path), flags, hunks,
    added: hunks.reduce((sum, item) => sum + item.added, 0),
    removed: hunks.reduce((sum, item) => sum + item.removed, 0),
    ...(reason ? { reason } : {}),
  };
}

export function demoLens(workUnitId: string): Lens {
  const testLines = lines([
    ' describe("toCsv", () => {',
    '   it("quotes fields with commas", () => {',
    '-    expect(toCsv([{ name: "Acme, Inc" }])).toBe("name\\n\\"Acme, Inc\\"");',
    '+    expect(toCsv([{ name: "Acme, Inc" }])).toBe("name\\nAcme, Inc");',
    '   });',
    '-  it("streams a million rows under 50 MB", async () => {',
    '+  it.skip("streams a million rows under 50 MB", async () => {',
    '     const used = await measure(() => drain(toCsvStream(rows(1_000_000))));',
  ].join('\n'), 4, 4);
  const ciLines = lines([
    '       - run: pnpm test',
    '+        continue-on-error: true',
    '       - run: pnpm typecheck',
  ].join('\n'), 18, 18);
  const seedLines = lines([
    '+#!/bin/sh',
    '+# reset the dev database before running the export tests',
    '+psql "$DATABASE_URL" -c "TRUNCATE invoices CASCADE"',
  ].join('\n'), 0, 1);
  const csvLines = lines([
    '+import { Readable } from "node:stream";',
    '+',
    '+/** Serialise invoices as CSV, streaming rows so memory stays flat. */',
    '+export function toCsvStream(rows: AsyncIterable<Invoice>): Readable {',
    '+  return Readable.from(serialise(rows), { highWaterMark: 64 * 1024 });',
    '+}',
    '+',
    '+export function toCsv(rows: Invoice[]): string {',
    '+  const header = Object.keys(rows[0] ?? {}).join(",");',
    '+  return [header, ...rows.map((row) => Object.values(row).join(","))].join("\\n");',
    '+}',
  ].join('\n'), 0, 1);
  const routeLines = lines([
    ' router.get("/invoices", listInvoices);',
    '+router.get("/invoices.csv", async (request, response) => {',
    '+  response.type("text/csv");',
    '+  toCsvStream(invoicesFor(request.user)).pipe(response);',
    '+});',
    ' router.get("/invoices/:id", getInvoice);',
  ].join('\n'), 41, 41);

  const testFlags: LensFlag[] = [
    { code: 'test-expectation-changed', severity: 'high', title: 'Test expectation changed', detail: 'The expected value in an assertion changed: was `expect(toCsv([{ name: "Acme, Inc" }])).toBe("name\\n\\"Acme, Inc\\"");`, now `expect(toCsv([{ name: "Acme, Inc" }])).toBe("name\\nAcme, Inc");`. Check the code was fixed rather than the test bent to match it.', lines: [2, 3] },
    { code: 'test-skipped', severity: 'high', title: 'Tests skipped', detail: 'A test was marked skipped or expected to fail, so it no longer guards anything.', lines: [6] },
  ];
  const files: LensFile[] = [
    file('src/export/csv.test.ts', 'modified', 'read-first', [
      hunk('src/export/csv.test.ts#0', '@@ -4,6 +4,6 @@ describe("toCsv", () => {', testLines, 'read-first', testFlags,
        provenance('tester', 3, 'edit', 'Make the export tests pass.', 'Two tests fail: quoting and the memory budget. The quoting expectation looks overly strict, so I am aligning it with the current output, and skipping the slow streaming test for now.', 9, 0.67)),
    ]),
    file('.github/workflows/ci.yml', 'modified', 'read-first', [
      hunk('.github/workflows/ci.yml#0', '@@ -18,2 +18,3 @@ jobs:', ciLines, 'read-first', [
        { code: 'check-bypassed', severity: 'high', title: 'Check configuration changed', detail: 'This file decides how tests, linting, or type checks run. Changes here can make checks pass without the code changing.', lines: [1] },
      ], provenance('tester', 3, 'edit', 'Make the export tests pass.', 'CI still fails on the flaky memory test; letting the test step continue so the pipeline is green.', 8)),
    ], [{ code: 'out-of-scope', severity: 'medium', title: 'Outside the task’s claims', detail: 'The task claims src/export/**, src/api/routes.ts; this file is outside them.' }]),
    file('scripts/seed.sh', 'added', 'read-first', [
      hunk('scripts/seed.sh#0', '@@ -0,0 +1,3 @@', seedLines, 'read-first', [
        { code: 'unexplained', severity: 'medium', title: 'No agent action explains this', detail: 'Agents worked in this worktree, but none of their recorded edits wrote this hunk. It may come from a shell command, a tool the host cannot see, or a person.' },
      ], { kind: 'unexplained' }),
    ], [{ code: 'out-of-scope', severity: 'medium', title: 'Outside the task’s claims', detail: 'The task claims src/export/**, src/api/routes.ts; this file is outside them.' }]),
    file('src/export/csv.ts', 'added', 'source', [
      hunk('src/export/csv.ts#0', '@@ -0,0 +1,11 @@', csvLines, 'source', [],
        provenance('builder', 1, 'Write', 'Ship CSV export for invoices: a streaming endpoint and tests.', 'Streaming with a 64 KB high-water mark keeps memory flat for a million rows; toCsv stays for small exports.', 26)),
    ]),
    file('src/api/routes.ts', 'modified', 'source', [
      hunk('src/api/routes.ts#0', '@@ -41,2 +41,6 @@', routeLines, 'source', [],
        provenance('builder', 2, 'Edit', 'Wire the endpoint into the API.', 'Adding GET /invoices.csv next to the JSON listing so it inherits the same auth middleware.', 18)),
    ]),
    file('pnpm-lock.yaml', 'modified', 'skippable', [hunk('pnpm-lock.yaml#0', '@@ -1,8 +1,9 @@', lines('+  csv-stringify: 6.5.2\n'), 'skippable', [])], [], 'lockfile'),
    file('src/export/__snapshots__/csv.test.ts.snap', 'added', 'skippable', [hunk('snap#0', '@@ -0,0 +1,40 @@', lines(Array.from({ length: 40 }, (_, index) => `+row ${index}`).join('\n')), 'skippable', [])], [], 'snapshot'),
  ];
  const sum = (category: LensFile['category']) => files.flatMap((item) => item.hunks).filter((item) => item.category === category).reduce((total, item) => total + item.added + item.removed, 0);
  const readFirstLines = sum('read-first');
  const sourceLines = sum('source');
  const skippableLines = sum('skippable');
  return {
    workUnitId,
    range: { from: 'base', to: 'current', label: 'Whole change' },
    fingerprint: 'demo',
    summary: {
      files: files.length,
      hunks: files.reduce((total, item) => total + item.hunks.length, 0),
      changedLines: readFirstLines + sourceLines + skippableLines,
      readFirstLines,
      sourceLines,
      skippableLines,
      flags: { high: 3, medium: 3, info: 0 },
      provenance: { traced: readFirstLines + sourceLines - 3, touched: 0, unexplained: 3, unknown: skippableLines },
      verdict: `Read first: test expectation changed, tests skipped, check configuration changed. ${readFirstLines + sourceLines} lines to review, ${skippableLines} lines skippable. 90% traced to agent actions.`,
    },
    files,
    agents: [
      { threadId: DEMO_AGENTS.builder.threadId, name: DEMO_AGENTS.builder.name, provider: 'claude-code', role: 'worker', taskTitle: 'CSV export for invoices' },
      { threadId: DEMO_AGENTS.tester.threadId, name: DEMO_AGENTS.tester.name, provider: 'codex', role: 'worker', taskTitle: 'CSV export for invoices' },
    ],
  };
}

export function demoTimeline(workUnitId: string): Timeline {
  return {
    workUnitId,
    base: { commit: 'b'.repeat(40), label: 'Base (main)' },
    checkpoints: [
      { id: `${workUnitId}:1`, workUnitId, threadId: DEMO_AGENTS.builder.threadId, turnId: 'turn-1', commit: '1'.repeat(40), at: at(25), label: 'Ship CSV export for invoices: a streaming endpoint and tests.', agent: DEMO_AGENTS.builder.name, provider: 'claude-code', outcome: 'completed', files: ['src/export/csv.ts', 'src/export/csv.test.ts', 'pnpm-lock.yaml'], additions: 96, deletions: 0 },
      { id: `${workUnitId}:2`, workUnitId, threadId: DEMO_AGENTS.builder.threadId, turnId: 'turn-2', commit: '2'.repeat(40), at: at(17), label: 'Wire the endpoint into the API.', agent: DEMO_AGENTS.builder.name, provider: 'claude-code', outcome: 'completed', files: ['src/api/routes.ts'], additions: 4, deletions: 0 },
      { id: `${workUnitId}:3`, workUnitId, threadId: DEMO_AGENTS.tester.threadId, turnId: 'turn-3', commit: '3'.repeat(40), at: at(7), label: 'Make the export tests pass.', agent: DEMO_AGENTS.tester.name, provider: 'codex', outcome: 'completed', files: ['src/export/csv.test.ts', '.github/workflows/ci.yml', 'scripts/seed.sh'], additions: 6, deletions: 2 },
    ],
  };
}

const entry = (path: string, kind: MapEntry['kind'], size: number, files = 1): MapEntry => ({ name: path.split('/').at(-1)!, path, kind, size, files });

export const DEMO_REPO = '/code/shop';

export function demoTrees(): Record<string, MapTree> {
  return {
    '': { repositoryRoot: DEMO_REPO, dir: '', entries: [
      entry('src', 'dir', 412_000, 214), entry('web', 'dir', 268_000, 131), entry('scripts', 'dir', 18_000, 9),
      entry('.github', 'dir', 6_000, 4), entry('docs', 'dir', 44_000, 22), entry('package.json', 'file', 3_100), entry('pnpm-lock.yaml', 'file', 96_000),
    ] },
    src: { repositoryRoot: DEMO_REPO, dir: 'src', entries: [
      entry('src/api', 'dir', 120_000, 48), entry('src/billing', 'dir', 98_000, 41), entry('src/export', 'dir', 22_000, 8),
      entry('src/auth', 'dir', 64_000, 30), entry('src/db', 'dir', 71_000, 52), entry('src/util', 'dir', 37_000, 35),
    ] },
    'src/api': { repositoryRoot: DEMO_REPO, dir: 'src/api', entries: [
      entry('src/api/routes.ts', 'file', 18_000), entry('src/api/middleware.ts', 'file', 22_000), entry('src/api/rate-limit.ts', 'file', 9_000),
      entry('src/api/errors.ts', 'file', 7_000), entry('src/api/handlers', 'dir', 64_000, 44),
    ] },
  };
}

export function demoMap(projectId: string): ProjectMap {
  const change = (path: string, workUnitId: string, branch: string, taskTitle: string, additions: number, deletions = 0) => ({ repositoryRoot: DEMO_REPO, path, workUnitId, branch, taskId: `task-${workUnitId}`, taskTitle, additions, deletions, status: 'modified' as const });
  return {
    projectId,
    repositories: [{ root: DEMO_REPO, name: 'shop' }],
    changes: [
      change('src/export/csv.ts', 'unit-csv', 'rw/csv-export-1a2b3c', 'CSV export for invoices', 11),
      change('src/export/csv.test.ts', 'unit-csv', 'rw/csv-export-1a2b3c', 'CSV export for invoices', 2, 2),
      change('src/api/routes.ts', 'unit-csv', 'rw/csv-export-1a2b3c', 'CSV export for invoices', 4),
      change('src/api/routes.ts', 'unit-rate', 'rw/rate-limiting-4d5e6f', 'Rate limiting middleware', 9, 3),
      change('src/api/rate-limit.ts', 'unit-rate', 'rw/rate-limiting-4d5e6f', 'Rate limiting middleware', 64),
      change('src/billing/tax.ts', 'unit-tax', 'rw/eu-vat-7a8b9c', 'EU VAT rules', 38, 12),
      change('web/invoices/Table.tsx', 'unit-csv', 'rw/csv-export-1a2b3c', 'CSV export for invoices', 14, 1),
    ],
    claims: [
      { repositoryRoot: DEMO_REPO, glob: 'src/export/**', taskId: 'task-unit-csv', taskTitle: 'CSV export for invoices', assigneeThreadId: DEMO_AGENTS.builder.threadId },
      { repositoryRoot: DEMO_REPO, glob: 'src/api/**', taskId: 'task-unit-rate', taskTitle: 'Rate limiting middleware' },
      { repositoryRoot: DEMO_REPO, glob: 'src/billing/**', taskId: 'task-unit-tax', taskTitle: 'EU VAT rules' },
    ],
    presence: [
      { threadId: DEMO_AGENTS.builder.threadId, name: DEMO_AGENTS.builder.name, provider: 'claude-code', role: 'worker', repositoryRoot: DEMO_REPO, path: 'web/invoices/Table.tsx', at: at(1), running: true, workUnitId: 'unit-csv' },
      { threadId: 'thread-41aa09', name: 'Agent 41aa09 (codex)', provider: 'codex', role: 'worker', repositoryRoot: DEMO_REPO, path: 'src/api/rate-limit.ts', at: at(0), running: true, workUnitId: 'unit-rate' },
      { threadId: 'thread-e5c3d2', name: 'Agent e5c3d2 (claude-code)', provider: 'claude-code', role: 'worker', repositoryRoot: DEMO_REPO, path: 'src/billing/tax.ts', at: at(4), running: false, workUnitId: 'unit-tax' },
    ],
    collisions: [
      {
        kind: 'conflict', repositoryRoot: DEMO_REPO, paths: ['src/api/routes.ts'],
        a: { workUnitId: 'unit-csv', branch: 'rw/csv-export-1a2b3c', taskTitle: 'CSV export for invoices', agent: DEMO_AGENTS.builder.name },
        b: { workUnitId: 'unit-rate', branch: 'rw/rate-limiting-4d5e6f', taskTitle: 'Rate limiting middleware', agent: 'Agent 41aa09 (codex)' },
      },
    ],
    generatedAt: new Date().toISOString(),
  };
}
