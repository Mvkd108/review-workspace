import { createHash } from 'node:crypto';
import type { AttentionQueue, Disposition, ProviderKind, QueueEntry, ReversibilityLevel, TrackRecord, WorkArea } from '@review-workspace/schema';

const AREA_RULES: readonly [WorkArea, RegExp][] = [
  ['migration', /(^|\/)(migrations?|migrate|alembic)\/|\.sql$|schema\.prisma$/i],
  ['tests', /(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\.|_test\.(go|py)$|(^|\/)test_[^/]*\.py$/i],
  ['infra', /(^|\/)(\.github|terraform|infra|k8s|helm|deploy)\/|Dockerfile|\.tf$|docker-compose/i],
  ['ui', /\.(tsx|jsx|vue|svelte|css|scss|html)$|(^|\/)(web|ui|components|pages|app)\//i],
  ['api', /(^|\/)(api|routes?|server|handlers?|controllers?|graphql)\b/i],
  ['docs', /\.(md|mdx|rst|txt)$|(^|\/)docs?\//i],
];

/** What kind of work a change is, from the files it touches: the area with the most files wins. */
export function classifyArea(paths: readonly string[]): WorkArea {
  const counts = new Map<WorkArea, number>();
  // Tests accompany most changes; they decide the area only when nothing else changed.
  const testRule = AREA_RULES.find(([area]) => area === 'tests')![1];
  const nonTest = paths.filter((filePath) => !testRule.test(filePath));
  for (const filePath of nonTest.length ? nonTest : paths) {
    const area = AREA_RULES.find(([, pattern]) => pattern.test(filePath))?.[0] ?? 'core';
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  let best: WorkArea = 'core';
  let max = 0;
  for (const [area, count] of counts) if (count > max) { best = area; max = count; }
  return best;
}

export type Outcome =
  | { kind: 'turn'; threadId: string; highFlags: number; contract: string }
  | { kind: 'adversary'; roundId: string; result: 'broken' | 'resisted' }
  | { kind: 'mutation'; rate: number };

export function trackRecords(outcomes: readonly (Outcome & { provider: string; area: string })[]): TrackRecord[] {
  const records = new Map<string, TrackRecord & { mutationSamples: number[] }>();
  for (const outcome of outcomes) {
    const key = `${outcome.provider}:${outcome.area}`;
    const record = records.get(key) ?? { provider: outcome.provider as ProviderKind, area: outcome.area as WorkArea, turns: 0, contractsSatisfied: 0, contractsViolated: 0, gamedChecks: 0, broken: 0, resisted: 0, mutationSamples: [] };
    if (outcome.kind === 'turn') {
      record.turns += 1;
      if (outcome.highFlags > 0) record.gamedChecks += 1;
      if (outcome.contract === 'satisfied') record.contractsSatisfied += 1;
      if (outcome.contract === 'violated') record.contractsViolated += 1;
    } else if (outcome.kind === 'mutation') record.mutationSamples.push(outcome.rate);
    else if (outcome.result === 'broken') record.broken += 1;
    else record.resisted += 1;
    records.set(key, record);
  }
  return [...records.values()].map(({ mutationSamples, ...record }) => ({
    ...record,
    ...(mutationSamples.length ? { mutationKillRate: Math.round((mutationSamples.reduce((a, b) => a + b, 0) / mutationSamples.length) * 100) / 100 } : {}),
  })).sort((a, b) => a.area.localeCompare(b.area) || b.turns - a.turns);
}

/**
 * Internal trust in a provider for an area, from 0 to 1, with a prior of one
 * clean and one bad turn so a newcomer is neither trusted nor distrusted.
 * Used for routing only; never shown as a number.
 */
export function trust(record: TrackRecord | undefined): number {
  if (!record) return 0.5;
  const bad = record.gamedChecks + record.contractsViolated + record.broken;
  const good = Math.max(0, record.turns - record.gamedChecks - record.contractsViolated) + record.resisted;
  return (good + 1) / (good + bad + 2);
}

/** Pick the provider whose record in this area earns the most trust, and say why in words. */
export function chooseProvider(records: readonly TrackRecord[], area: WorkArea, available: readonly ProviderKind[]): { provider: ProviderKind; reason: string } {
  const ranked = available.map((provider) => ({ provider, record: records.find((item) => item.provider === provider && item.area === area) }))
    .sort((a, b) => trust(b.record) - trust(a.record) || (b.record?.turns ?? 0) - (a.record?.turns ?? 0));
  const best = ranked[0]!;
  const describe = (entry: (typeof ranked)[number]) => entry.record
    ? `${entry.provider}: ${entry.record.turns} ${area} turn${entry.record.turns === 1 ? '' : 's'}, ${entry.record.gamedChecks} with gamed checks, ${entry.record.broken} broken by adversaries`
    : `${entry.provider}: no ${area} record yet`;
  return { provider: best.provider, reason: `Chose ${best.provider} for ${area} work (${ranked.map(describe).join('; ')}).` };
}

/**
 * The 95% upper bound on the defect rate among cleared changes, from audits
 * of a random sample. With no defects this is the rule of three (3/n);
 * otherwise the Wilson score upper bound.
 */
export function auditBound(sampled: number, defects: number): number {
  if (sampled === 0) return 1;
  if (defects === 0) return Math.min(1, 3 / sampled);
  const z = 1.96;
  const p = defects / sampled;
  const denominator = 1 + (z * z) / sampled;
  const centre = p + (z * z) / (2 * sampled);
  const margin = z * Math.sqrt((p * (1 - p)) / sampled + (z * z) / (4 * sampled * sampled));
  return Math.min(1, (centre + margin) / denominator);
}

export function auditStatement(sampled: number, defects: number): string {
  if (sampled === 0) return 'No audits yet. Audit the sampled changes to learn how far cleared work can be trusted.';
  const bound = Math.round(auditBound(sampled, defects) * 100);
  return `${sampled} audit${sampled === 1 ? '' : 's'}, ${defects} defect${defects === 1 ? '' : 's'}: with 95% confidence, at most ${bound}% of cleared changes are defective.`;
}

/** A fixed, unpredictable-to-agents choice of which low-risk changes a person audits. */
export function sampled(workUnitId: string, fingerprint: string, rate: number): boolean {
  const digest = createHash('sha256').update(`${workUnitId}:${fingerprint}:audit`).digest();
  return digest.readUInt16BE(0) / 0xffff < rate;
}

export interface QueueSignals {
  workUnitId: string;
  fingerprint: string;
  projectId?: string;
  projectName?: string;
  title: string;
  branch: string;
  reversibility: ReversibilityLevel;
  highFlags: string[];
  mediumFlags: string[];
  unexplainedLines: number;
  contract: string;
  contractViolations: string[];
  openBreaks: string[];
  survivors: number;
  policyHits: number;
  gitAttention: string[];
  audited: boolean;
}

/**
 * Decide where a person's next minutes go. Anything with evidence of a
 * problem, or that cannot be taken back, needs them. Of the rest, a random
 * sample is audited so trust in cleared work is measured rather than assumed;
 * the remainder is cleared to merge when ready. Ordered by severity of the
 * evidence, never by a displayed score.
 */
export function disposition(signals: QueueSignals, auditRate: number): QueueEntry {
  const reasons: string[] = [];
  if (signals.contract === 'violated') reasons.push(...signals.contractViolations.slice(0, 2).map((item) => `Contract violated: ${item}`));
  if (signals.openBreaks.length) reasons.push(`An adversary broke it: ${signals.openBreaks[0]}`);
  if (signals.highFlags.length) reasons.push(`Possible gamed check: ${[...new Set(signals.highFlags)].slice(0, 3).join(', ').toLowerCase()}`);
  reasons.push(...signals.gitAttention);
  if (signals.reversibility === 'irreversible') reasons.push('Hard to take back once merged');
  if (signals.contract === 'draft') reasons.push('Contract waiting for your approval');
  if (signals.unexplainedLines) reasons.push(`${signals.unexplainedLines} line${signals.unexplainedLines === 1 ? '' : 's'} no agent action explains`);
  if (signals.survivors) reasons.push(`${signals.survivors} deliberate bug${signals.survivors === 1 ? '' : 's'} went unnoticed by the tests`);
  if (signals.policyHits) reasons.push(`Breaks ${signals.policyHits} house rule${signals.policyHits === 1 ? '' : 's'}`);
  if (signals.mediumFlags.length) reasons.push(`Worth a look: ${[...new Set(signals.mediumFlags)].slice(0, 2).join(', ').toLowerCase()}`);
  let value: Disposition;
  if (reasons.length) value = 'needs-you';
  else if (!signals.audited && sampled(signals.workUnitId, signals.fingerprint, auditRate)) {
    value = 'audit';
    reasons.push('Randomly sampled for audit: the evidence is clean, and checking a sample is how cleared work earns trust');
  } else {
    value = 'cleared';
    reasons.push(signals.contract === 'satisfied' ? 'Contract satisfied on this exact diff' : 'No integrity flags, every changed line traced');
    reasons.push(signals.reversibility === 'guarded' ? 'Behind a feature flag' : 'A revert undoes it');
  }
  return {
    workUnitId: signals.workUnitId,
    ...(signals.projectId ? { projectId: signals.projectId } : {}),
    ...(signals.projectName ? { projectName: signals.projectName } : {}),
    title: signals.title,
    branch: signals.branch,
    disposition: value,
    reasons,
    reversibility: signals.reversibility,
  };
}

const RANK: Record<Disposition, number> = { 'needs-you': 0, audit: 1, cleared: 2 };

export function buildQueue(entries: QueueEntry[], audits: { result: 'clean' | 'defect' }[], rate: number): AttentionQueue {
  const defects = audits.filter((audit) => audit.result === 'defect').length;
  return {
    entries: entries.sort((a, b) => RANK[a.disposition] - RANK[b.disposition] || b.reasons.length - a.reasons.length || a.title.localeCompare(b.title)),
    audit: { sampled: audits.length, clean: audits.length - defects, defects, rate, statement: auditStatement(audits.length, defects) },
    generatedAt: new Date().toISOString(),
  };
}
