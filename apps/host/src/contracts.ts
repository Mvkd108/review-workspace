import type { Actor, ContractCheck, ContractClause, ContractInput, ContractVerdict, Lens, TaskContract } from '@review-workspace/schema';
import { claimsOverlap } from './board.js';
import { sha256, stableJson } from './hash.js';

/** Split a command line into program and arguments, honouring simple quotes. Never runs a shell. */
export function parseCommand(command: string): { program: string; args: string[] } {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  for (const char of command.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) { tokens.push(current); current = ''; started = false; }
    } else {
      current += char;
      started = true;
    }
  }
  if (quote) throw new Error(`Unclosed quote in: ${command}`);
  if (started) tokens.push(current);
  if (tokens.length === 0) throw new Error('A check needs a command.');
  if (/[|&;<>`$]/.test(tokens[0]!)) throw new Error('Commands run without a shell; pipes, redirects, and && are not available.');
  return { program: tokens[0]!, args: tokens.slice(1) };
}

const clean = (items: unknown, limit: number) => (Array.isArray(items) ? items : [])
  .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  .map((item) => item.trim().slice(0, 500))
  .slice(0, limit);

export function normalizeContract(input: ContractInput, proposedBy: Actor): TaskContract {
  const intent = input?.intent?.trim();
  if (!intent) throw new Error('A contract states its intent.');
  const checks: ContractCheck[] = (Array.isArray(input.checks) ? input.checks : []).slice(0, 10).map((check, index) => {
    if (!check || typeof check.command !== 'string') throw new Error('Each check needs a command.');
    const parsed = parseCommand(check.command);
    return {
      name: (typeof check.name === 'string' && check.name.trim()) || `Check ${index + 1}`,
      ...parsed,
      ...(typeof check.timeoutMs === 'number' && check.timeoutMs > 0 ? { timeoutMs: Math.min(check.timeoutMs, 30 * 60_000) } : {}),
    };
  });
  return {
    intent: intent.slice(0, 2_000),
    invariants: clean(input.invariants, 20),
    checks,
    blastRadius: clean(input.blastRadius, 30),
    ...(input.probe?.trim() ? { probe: parseCommand(input.probe) } : {}),
    status: 'draft',
    proposedBy,
  };
}

/** The hash a person approves: the clauses, not who proposed them or when. */
export function contractHash(contract: TaskContract): string {
  return sha256(stableJson({ intent: contract.intent, invariants: contract.invariants, checks: contract.checks, blastRadius: contract.blastRadius, probe: contract.probe ?? null }));
}

export function approveContract(contract: TaskContract, by: string): TaskContract {
  return { ...contract, status: 'approved', hash: contractHash(contract), approvedBy: by, approvedAt: new Date().toISOString() };
}

export interface CheckResult {
  name: string;
  status: 'passed' | 'failed';
  exitCode: number;
  output: string;
  durationMs: number;
}

export interface VerdictEvidence {
  fingerprint: string;
  lens: Lens;
  claims: string[];
  checks?: { fingerprint: string; contractHash: string; results: CheckResult[] };
  /** Latest adversary state on this exact diff. */
  /** Open demonstrated breaks, each optionally naming the invariant it breaks. */
  adversary: { resisted: boolean; openBreaks: { title: string; invariant?: string }[]; roundsOnThisDiff: number; crossProvider: boolean };
  mutation?: { fingerprint: string; total: number; killed: number; skipped?: string; survivors: string[] };
  behaviour?: { fingerprint: string; total: number; changed: number; error?: string };
}

/**
 * Judge a change against its contract. Each clause is satisfied, violated, or
 * unproven, with the evidence that decided it; the contract as a whole is
 * satisfied only when every clause is. A contract whose clauses no longer hash
 * to what the person approved is treated as violated, since it was edited.
 */
export function judgeContract(contract: TaskContract | undefined, evidence: VerdictEvidence): ContractVerdict {
  const evaluatedAt = new Date().toISOString();
  if (!contract) return { status: 'no-contract', clauses: [], fingerprint: evidence.fingerprint, evaluatedAt };
  const clauses: ContractClause[] = [];
  if (contract.status === 'approved' && contract.hash !== contractHash(contract)) {
    clauses.push({ kind: 'check', label: 'Contract integrity', status: 'violated', detail: 'The contract changed after it was approved. Approve it again.' });
  }

  const radius = contract.blastRadius.length ? contract.blastRadius : evidence.claims;
  if (radius.length) {
    const outside = evidence.lens.files.filter((file) => !file.reason && !radius.some((glob) => claimsOverlap(glob, file.path))).map((file) => file.path);
    clauses.push({
      kind: 'blast-radius', label: `Touches only ${radius.join(', ')}`,
      status: outside.length ? 'violated' : 'satisfied',
      detail: outside.length ? `Also changes ${outside.slice(0, 5).join(', ')}${outside.length > 5 ? ` and ${outside.length - 5} more` : ''}.` : `All ${evidence.lens.files.length} changed files are inside it.`,
    });
  }

  const checkRun = evidence.checks && evidence.checks.fingerprint === evidence.fingerprint && evidence.checks.contractHash === contractHash(contract) ? evidence.checks : undefined;
  for (const check of contract.checks) {
    const result = checkRun?.results.find((item) => item.name === check.name);
    clauses.push({
      kind: 'check', label: `${check.name}: ${[check.program, ...check.args].join(' ')}`,
      status: !result ? 'unproven' : result.status === 'passed' ? 'satisfied' : 'violated',
      detail: !result ? 'Not run on this exact diff yet.' : result.status === 'passed' ? `Passed in ${result.durationMs < 1_000 ? 'under a second' : `${Math.round(result.durationMs / 100) / 10}s`} on this diff.` : `Exit ${result.exitCode}: ${result.output.trim().split('\n').slice(-3).join(' ').slice(0, 300)}`,
    });
  }

  const adversary = evidence.adversary;
  const names = (invariant: string, claim?: string) => {
    if (!claim) return false;
    const a = invariant.toLowerCase().trim();
    const b = claim.toLowerCase().trim();
    return a === b || a.includes(b) || b.includes(a);
  };
  // An invariant is violated only by a break that names it; an unattributed break fails the adversary clause.
  for (const invariant of contract.invariants) {
    const breaking = adversary.openBreaks.find((item) => names(invariant, item.invariant));
    clauses.push({
      kind: 'invariant', label: invariant,
      status: breaking ? 'violated' : adversary.resisted ? 'satisfied' : 'unproven',
      detail: breaking ? `An adversary broke it: ${breaking.title}` : adversary.resisted ? `An adversary${adversary.crossProvider ? ' from another provider' : ''} tried to break this diff and failed.` : adversary.openBreaks.length ? 'Not broken by the adversary’s findings, but the change did not survive the attack.' : 'No adversary has tried to break this diff yet.',
    });
  }
  clauses.push({
    kind: 'adversary', label: `Survives an adversary${adversary.crossProvider ? ' from another provider' : ''}`,
    status: adversary.openBreaks.length ? 'violated' : adversary.resisted ? 'satisfied' : 'unproven',
    detail: adversary.openBreaks.length ? `Broken: ${adversary.openBreaks.map((item) => item.title).join('; ')}` : adversary.resisted ? 'An adversary tried and failed on this diff.' : 'No adversary has attacked this diff yet.',
  });

  const mutation = evidence.mutation?.fingerprint === evidence.fingerprint ? evidence.mutation : undefined;
  clauses.push({
    kind: 'mutation', label: 'Tests catch deliberate bugs',
    status: !mutation || mutation.skipped || mutation.total === 0 ? 'unproven' : mutation.killed === mutation.total ? 'satisfied' : 'unproven',
    detail: !mutation ? 'Mutation testing has not run on this diff.'
      : mutation.skipped ? mutation.skipped
        : mutation.total === 0 ? 'No changed source lines to mutate.'
          : mutation.killed === mutation.total ? `All ${mutation.total} deliberate bugs were caught.`
            : `${mutation.total - mutation.killed} of ${mutation.total} deliberate bugs went unnoticed, e.g. ${mutation.survivors[0] ?? ''}.`,
  });

  if (contract.probe) {
    const behaviour = evidence.behaviour?.fingerprint === evidence.fingerprint ? evidence.behaviour : undefined;
    clauses.push({
      kind: 'behaviour', label: 'Behaviour change is intended',
      status: !behaviour || behaviour.error ? 'unproven' : behaviour.changed === 0 ? 'satisfied' : 'unproven',
      detail: !behaviour ? 'The probe has not run on this diff.' : behaviour.error ? behaviour.error : behaviour.changed === 0 ? `All ${behaviour.total} recorded outputs are unchanged.` : `${behaviour.changed} of ${behaviour.total} recorded outputs changed. Confirm they should.`,
    });
  }

  const status = contract.status === 'draft' ? 'draft'
    : clauses.some((clause) => clause.status === 'violated') ? 'violated'
      : clauses.every((clause) => clause.status === 'satisfied') ? 'satisfied' : 'unproven';
  return { status, clauses, fingerprint: evidence.fingerprint, evaluatedAt };
}
