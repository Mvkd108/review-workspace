import { randomUUID } from 'node:crypto';
import type { Lens, LensFlag, Policy, PolicyHit, PolicyInput } from '@review-workspace/schema';
import type { WorkspaceStore } from './store.js';

const KINDS: readonly Policy['kind'][] = ['taste', 'decision', 'suppression'];

/** A glob like `src/billing/**` matches by its literal prefix; a plain path matches itself or what is under it. */
export function pathMatches(policy: Pick<Policy, 'paths'>, filePath: string): boolean {
  if (policy.paths.length === 0) return true;
  return policy.paths.some((glob) => {
    const wildcard = glob.search(/[*?[{]/);
    if (wildcard !== -1) return filePath.startsWith(glob.slice(0, wildcard));
    const plain = glob.replace(/\/+$/, '');
    return filePath === plain || filePath.startsWith(`${plain}/`);
  });
}

/**
 * House rules: the person's judgement, remembered. Taste and decisions are
 * told to every agent and, with a pattern, enforced by the Lens on every
 * product; suppressions silence a flag the person already judged acceptable
 * in a path, so they are not asked twice.
 */
export class PolicyService {
  /** Hits already counted, so re-reading the same diff does not inflate a rule's count. */
  private readonly counted = new Set<string>();

  constructor(private readonly store: WorkspaceStore) {}

  list(projectId?: string): Policy[] {
    return this.store.listPolicies().filter((policy) => !policy.projectId || !projectId || policy.projectId === projectId);
  }

  create(input: PolicyInput, by: string): Policy {
    if (!KINDS.includes(input?.kind)) throw new Error('kind must be taste, decision, or suppression.');
    const text = input.text?.trim();
    if (!text) throw new Error('A house rule needs text.');
    if (input.pattern) {
      if (input.pattern.length > 200) throw new Error('Patterns are limited to 200 characters.');
      try { new RegExp(input.pattern); } catch { throw new Error('The pattern is not a valid regular expression.'); }
    }
    if (input.kind === 'suppression' && !input.flagCode) throw new Error('A suppression names the flag it silences.');
    const policy: Policy = {
      id: randomUUID(),
      ...(input.projectId ? { projectId: input.projectId } : {}),
      kind: input.kind,
      text: text.slice(0, 500),
      ...(input.pattern ? { pattern: input.pattern } : {}),
      paths: (input.paths ?? []).filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()).slice(0, 20),
      ...(input.flagCode ? { flagCode: input.flagCode } : {}),
      source: input.source ?? 'manual',
      createdBy: by,
      createdAt: new Date().toISOString(),
      hits: 0,
    };
    this.store.savePolicy(policy);
    return policy;
  }

  remove(id: string): boolean {
    return this.store.deletePolicy(id);
  }

  /** The rules an agent on this project is told before it starts. */
  preamble(projectId?: string): string {
    const rules = this.list(projectId).filter((policy) => policy.kind !== 'suppression');
    if (rules.length === 0) return '';
    return `\nHouse rules from the people on this project (follow them; reviewers enforce them):\n${rules.slice(0, 40).map((rule) => `- ${rule.text}${rule.paths.length ? ` (in ${rule.paths.join(', ')})` : ''}`).join('\n')}`;
  }

  /**
   * Enforce rules on a lens in place: pattern rules add `policy` flags,
   * suppressions remove the flags they cover. Returns the hits, and records
   * them so rules that keep firing are visible.
   */
  apply(lens: Lens, projectId?: string): PolicyHit[] {
    const policies = this.list(projectId);
    if (policies.length === 0) return [];
    const hits: PolicyHit[] = [];
    const counted = new Map<string, number>();
    for (const file of lens.files) {
      for (const hunk of file.hunks) {
        for (const policy of policies) {
          if (!pathMatches(policy, file.path)) continue;
          if (policy.kind === 'suppression') {
            hunk.flags = hunk.flags.filter((flag) => flag.code !== policy.flagCode);
            file.flags = file.flags.filter((flag) => flag.code !== policy.flagCode);
            continue;
          }
          if (!policy.pattern) continue;
          const pattern = new RegExp(policy.pattern);
          const lines: number[] = [];
          hunk.lines.forEach((line, index) => { if (line.kind === 'add' && pattern.test(line.text)) lines.push(index); });
          if (lines.length === 0) continue;
          const flag: LensFlag = { code: 'policy', severity: 'medium', title: `House rule: ${policy.text}`, detail: `This rule was learned from ${policy.source === 'comment' ? 'a review comment' : policy.source === 'dismissal' ? 'a dismissal' : 'the team'} and applies ${policy.paths.length ? `in ${policy.paths.join(', ')}` : 'everywhere'}.`, lines, policyId: policy.id };
          hunk.flags.push(flag);
          const key = `${policy.id}:${lens.workUnitId}:${lens.fingerprint}:${file.path}`;
          if (!this.counted.has(key)) {
            this.counted.add(key);
            counted.set(policy.id, (counted.get(policy.id) ?? 0) + 1);
          }
          hits.push({ policyId: policy.id, text: policy.text, path: file.path, ...(hunk.lines[lines[0]!]?.newLine ? { line: hunk.lines[lines[0]!]!.newLine! } : {}) });
        }
      }
    }
    for (const [id, count] of counted) {
      const policy = policies.find((item) => item.id === id);
      if (policy) this.store.savePolicy({ ...policy, hits: policy.hits + count });
    }
    recategorize(lens);
    return hits;
  }
}

/** After rules add or remove flags, re-derive categories and the budget so the Lens stays consistent. */
export function recategorize(lens: Lens): void {
  const summary = lens.summary;
  summary.readFirstLines = 0;
  summary.sourceLines = 0;
  summary.skippableLines = 0;
  summary.flags = { high: 0, medium: 0, info: 0 };
  for (const file of lens.files) {
    const fileSerious = file.flags.some((flag) => flag.severity !== 'info');
    for (const flag of file.flags) summary.flags[flag.severity] += 1;
    for (const hunk of file.hunks) {
      const serious = fileSerious || hunk.flags.some((flag) => flag.severity !== 'info');
      if (serious) hunk.category = 'read-first';
      else if (hunk.category === 'read-first') hunk.category = file.reason ? 'skippable' : 'source';
      for (const flag of hunk.flags) summary.flags[flag.severity] += 1;
      const changed = hunk.added + hunk.removed;
      summary[hunk.category === 'read-first' ? 'readFirstLines' : hunk.category === 'source' ? 'sourceLines' : 'skippableLines'] += changed;
    }
    file.category = fileSerious || file.hunks.some((hunk) => hunk.category === 'read-first') ? 'read-first'
      : file.hunks.length > 0 && file.hunks.every((hunk) => hunk.category === 'skippable') ? 'skippable' : 'source';
  }
  const order = { 'read-first': 0, source: 1, skippable: 2 } as const;
  lens.files.sort((a, b) => order[a.category] - order[b.category] || a.path.localeCompare(b.path));
}
