import type { Lens } from '@review-workspace/schema';
import { describe, expect, it } from 'vitest';
import { approveContract, contractHash, judgeContract, normalizeContract, parseCommand, type VerdictEvidence } from './contracts.js';
import { buildLens } from './lens.js';
import { recategorize } from './policy.js';
import { assessReversibility } from './reversibility.js';
import { auditBound, auditStatement, chooseProvider, classifyArea, disposition, sampled, trackRecords, trust, type QueueSignals } from './trust.js';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planMutants, runMutation } from './verification.js';

const person = { kind: 'human' as const, userId: 'u', name: 'Ada' };
const diff = (path: string, body: string, status = '') => [`diff --git a/${path} b/${path}`, ...(status ? [status] : []), `--- a/${path}`, `+++ b/${path}`, '@@ -1,1 +1,3 @@', body, ''].join('\n');
const lensOf = (text: string): Lens => buildLens({ workUnitId: 'u', worktreePath: '/w', fingerprint: 'fp', diff: text, threads: [], tasks: new Map(), claims: [] });

describe('contracts', () => {
  it('parses commands into argument vectors and refuses shell syntax', () => {
    expect(parseCommand('pnpm test -- "csv export"')).toEqual({ program: 'pnpm', args: ['test', '--', 'csv export'] });
    expect(() => parseCommand('rm -rf / | sh')).not.toThrow();
    expect(parseCommand('rm -rf / | sh').args).toContain('|');
    expect(() => parseCommand('|sh')).toThrow(/without a shell/);
    expect(() => parseCommand('echo "open')).toThrow(/Unclosed/);
  });

  it('pins an approved contract by hash, so any later edit reads as tampering', () => {
    const draft = normalizeContract({ intent: 'Export invoices as CSV', invariants: ['Commas are quoted'], checks: [{ name: 'Tests', command: 'node check.mjs' }], blastRadius: ['src/export/**'] }, person);
    expect(draft).toMatchObject({ status: 'draft', checks: [{ name: 'Tests', program: 'node', args: ['check.mjs'] }] });
    const approved = approveContract(draft, 'Ada');
    expect(approved.hash).toBe(contractHash(draft));
    const evidence: VerdictEvidence = { fingerprint: 'fp', lens: lensOf(diff('src/export/csv.ts', '+x')), claims: [], adversary: { resisted: false, openBreaks: [], roundsOnThisDiff: 0, crossProvider: false } };
    expect(judgeContract({ ...approved, invariants: [] }, evidence).clauses[0]).toMatchObject({ label: 'Contract integrity', status: 'violated' });
  });

  it('judges each clause on the exact diff: blast radius, checks, invariants, mutation', () => {
    const contract = approveContract(normalizeContract({ intent: 'CSV', invariants: ['Commas are quoted'], checks: [{ name: 'Tests', command: 'node check.mjs' }], blastRadius: ['src/export/**'] }, person), 'Ada');
    const lens = lensOf(diff('src/export/csv.ts', '+a') + diff('.github/workflows/ci.yml', '+b'));
    const base: VerdictEvidence = { fingerprint: 'fp', lens, claims: [], adversary: { resisted: false, openBreaks: [], roundsOnThisDiff: 0, crossProvider: false } };
    const unproven = judgeContract(contract, base);
    expect(unproven.status).toBe('violated');
    expect(unproven.clauses.map((clause) => [clause.kind, clause.status])).toEqual([['blast-radius', 'violated'], ['check', 'unproven'], ['invariant', 'unproven'], ['adversary', 'unproven'], ['mutation', 'unproven']]);
    const inside = lensOf(diff('src/export/csv.ts', '+a'));
    const proven = judgeContract(contract, {
      ...base, lens: inside,
      checks: { fingerprint: 'fp', contractHash: contract.hash!, results: [{ name: 'Tests', status: 'passed', exitCode: 0, output: '', durationMs: 1200 }] },
      adversary: { resisted: true, openBreaks: [], roundsOnThisDiff: 1, crossProvider: true },
      mutation: { fingerprint: 'fp', total: 4, killed: 4, survivors: [] },
    });
    expect(proven.status).toBe('satisfied');
    expect(proven.clauses.find((clause) => clause.kind === 'invariant')!.detail).toContain('from another provider');
    const stale = judgeContract(contract, { ...base, lens: inside, checks: { fingerprint: 'old', contractHash: contract.hash!, results: [{ name: 'Tests', status: 'passed', exitCode: 0, output: '', durationMs: 1 }] } });
    expect(stale.clauses.find((clause) => clause.kind === 'check')!.status).toBe('unproven');
    const broken = judgeContract(contract, { ...base, lens: inside, adversary: { resisted: false, openBreaks: [{ title: 'Unquoted comma', invariant: 'commas are quoted' }], roundsOnThisDiff: 1, crossProvider: true } });
    expect(broken.status).toBe('violated');
    expect(broken.clauses.find((clause) => clause.kind === 'invariant')).toMatchObject({ status: 'violated', detail: 'An adversary broke it: Unquoted comma' });
    // A break that names no invariant fails the adversary clause, not every invariant.
    const unattributed = judgeContract(contract, { ...base, lens: inside, adversary: { resisted: false, openBreaks: [{ title: 'Crashes on null' }], roundsOnThisDiff: 1, crossProvider: true } });
    expect(unattributed.clauses.find((clause) => clause.kind === 'invariant')!.status).toBe('unproven');
    expect(unattributed.clauses.find((clause) => clause.kind === 'adversary')).toMatchObject({ status: 'violated', detail: 'Broken: Crashes on null' });
  });
});

describe('reversibility', () => {
  it('tells code-only, flagged, and irreversible changes apart, with an undo plan', () => {
    expect(assessReversibility(lensOf(diff('src/a.ts', '+const x = 1;'))).level).toBe('reversible');
    const flagged = assessReversibility(lensOf(diff('src/a.ts', "+if (isEnabled('csv')) export();")));
    expect(flagged).toMatchObject({ level: 'guarded', undo: ['Turn the feature flag off', expect.stringContaining('git revert')] });
    const migration = assessReversibility(lensOf(diff('db/migrations/0042_drop.sql', '+DROP TABLE invoices;')));
    expect(migration.level).toBe('irreversible');
    expect(migration.reasons.join(' ')).toMatch(/Database migration.*Destroys data/s);
    expect(migration.undo.join(' ')).toMatch(/none was found/);
  });
});

describe('house rules', () => {
  it('re-derives categories when rules add or remove flags', () => {
    const lens = lensOf(diff('src/a.ts', '+const x = y as any;'));
    expect(lens.files[0]!.category).toBe('read-first');
    lens.files[0]!.hunks[0]!.flags = [];
    recategorize(lens);
    expect(lens.files[0]!.category).toBe('source');
    expect(lens.summary.readFirstLines).toBe(0);
  });
});

describe('trust', () => {
  it('classifies work by the files it touches', () => {
    expect(classifyArea(['src/api/routes.ts', 'src/api/handlers.ts', 'web/App.tsx'])).toBe('api');
    expect(classifyArea(['db/migrations/1.sql'])).toBe('migration');
    expect(classifyArea(['src/core/math.ts'])).toBe('core');
  });

  it('builds track records and routes work to the provider that earned trust in that area', () => {
    const outcomes = [
      { kind: 'turn' as const, threadId: 'a', highFlags: 1, contract: 'violated', provider: 'claude-code', area: 'api' },
      { kind: 'turn' as const, threadId: 'b', highFlags: 0, contract: 'satisfied', provider: 'codex', area: 'api' },
      { kind: 'adversary' as const, roundId: 'r', result: 'broken' as const, provider: 'claude-code', area: 'api' },
      { kind: 'mutation' as const, rate: 0.5, provider: 'codex', area: 'api' },
    ];
    const records = trackRecords(outcomes);
    expect(records.find((record) => record.provider === 'claude-code')).toMatchObject({ turns: 1, gamedChecks: 1, contractsViolated: 1, broken: 1 });
    expect(records.find((record) => record.provider === 'codex')).toMatchObject({ turns: 1, contractsSatisfied: 1, mutationKillRate: 0.5 });
    expect(trust(undefined)).toBe(0.5);
    const choice = chooseProvider(records, 'api', ['claude-code', 'codex']);
    expect(choice.provider).toBe('codex');
    expect(choice.reason).toMatch(/^Chose codex for api work/);
  });

  it('bounds the defect rate of cleared work from audits', () => {
    expect(auditBound(30, 0)).toBeCloseTo(0.1);
    expect(auditBound(0, 0)).toBe(1);
    expect(auditBound(20, 2)).toBeGreaterThan(0.1);
    expect(auditStatement(30, 0)).toBe('30 audits, 0 defects: with 95% confidence, at most 10% of cleared changes are defective.');
  });

  it('sends evidence of a problem to the person, samples some clean work for audit, and clears the rest', () => {
    const clean: QueueSignals = { workUnitId: 'u', fingerprint: 'f', title: 'T', branch: 'b', reversibility: 'reversible', highFlags: [], mediumFlags: [], unexplainedLines: 0, contract: 'no-contract', contractViolations: [], openBreaks: [], survivors: 0, policyHits: 0, gitAttention: [], audited: false };
    const hot = disposition({ ...clean, highFlags: ['Tests skipped'], reversibility: 'irreversible', openBreaks: ['Crashes on empty input'] }, 0.2);
    expect(hot.disposition).toBe('needs-you');
    expect(hot.reasons).toEqual(['An adversary broke it: Crashes on empty input', 'Possible gamed check: tests skipped', 'Hard to take back once merged']);
    expect(disposition(clean, 0).disposition).toBe('cleared');
    expect(disposition(clean, 1).disposition).toBe('audit');
    expect(disposition({ ...clean, audited: true }, 1).disposition).toBe('cleared');
    const picks = Array.from({ length: 400 }, (_, index) => sampled(`unit-${index}`, 'f', 0.2)).filter(Boolean).length;
    expect(picks).toBeGreaterThan(50);
    expect(picks).toBeLessThan(110);
  });
});

describe('mutation planning', () => {
  it('mutates changed source lines, never tests, comments, imports, or strings', () => {
    const lens = lensOf([
      diff('src/sum.js', '+export const sum = (a, b) => a + b;\n+// a + b in a comment\n+import { x } from "./y";\n+const label = "a + b";'),
      diff('src/sum.test.js', '+expect(sum(1, 2) === 3)'),
    ].join(''));
    const mutants = planMutants(lens);
    expect(mutants).toEqual([expect.objectContaining({ path: 'src/sum.js', line: 1, operator: 'arithmetic flipped', mutated: 'export const sum = (a, b) => a - b;' })]);
  });
});

describe('mutation on Windows line endings', () => {
  it('plants the mutant in a CRLF checkout and restores the file exactly', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'review-workspace-crlf-'));
    try {
      const source = 'export const sum = (a, b) => a + b;\r\nexport const one = 1;\r\n';
      writeFileSync(path.join(dir, 'sum.mjs'), source);
      writeFileSync(path.join(dir, 'check.mjs'), 'import { sum } from "./sum.mjs";\nif (sum(2, 3) !== 5) process.exit(1);\n');
      const lens = lensOf(diff('sum.mjs', '+export const sum = (a, b) => a + b;'));
      const report = await runMutation(dir, 'unit', 'f', lens, { name: 'check', program: process.execPath, args: ['check.mjs'], timeoutMs: 30_000 });
      expect(report).toMatchObject({ total: 1, killed: 1 });
      expect(readFileSync(path.join(dir, 'sum.mjs'), 'utf8')).toBe(source);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('areas ignore accompanying tests', () => {
  it('classifies a change with its tests by the code it changes', () => {
    expect(classifyArea(['src/money.js', 'money.test.mjs'])).toBe('core');
    expect(classifyArea(['src/a.test.ts', 'tests/b.py'])).toBe('tests');
  });
});
