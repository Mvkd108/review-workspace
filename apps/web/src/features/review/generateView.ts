import type { WorkUnitView } from '@review-workspace/schema';
import type { ReviewBlock, ReviewViewDescription } from './viewSchema';

/**
 * Chooses how to present one work unit.
 *
 * Deterministic on purpose. Every rule below is a statement about what an
 * operator needs first for a particular shape of change, and each is testable
 * against a fixture. A model may eventually propose arrangements instead, but it
 * would emit the same description type and pass the same validation, so the
 * renderer never has to trust where a description came from.
 *
 * The hand-built summary shows the same two panels in the same order whatever
 * changed. That is the thing worth beating: a lockfile bump touching five
 * hundred files and a three-file change to authentication want opposite
 * treatment, and only one of them is served by an invitation to read hunks.
 */

/** Above this, reading file by file stops being how anyone actually reviews. */
const TOO_LARGE_TO_READ = 100;
/** Below this, the diff is the fastest thing to look at. */
const SMALL_ENOUGH_TO_READ = 25;

export function generateReviewView(view: WorkUnitView): ReviewViewDescription {
  const blocks: ReviewBlock[] = [];
  const reasons: string[] = [];

  const fileCount = view.change?.files.length ?? 0;
  const hasChecks = view.gateDefinitions.length > 0;
  const failing = view.risk.reasons.some((reason) => reason.code.startsWith('gate.failed'));
  const stale = view.risk.reasons.some((reason) => reason.code.startsWith('gate.stale'));

  // An unreadable worktree makes every other panel a statement about stale
  // evidence, so it is the only thing worth showing first.
  if (view.workUnit.lifecycle === 'unavailable' || view.change === null) {
    return {
      blocks: [
        { kind: 'readiness', emphasis: 'primary' },
        { kind: 'note', emphasis: 'primary', tone: 'warn', text: 'This worktree could not be inspected, so nothing below reflects its current state.' },
        { kind: 'reasons', emphasis: 'secondary' },
      ],
      rationale: 'The worktree is unavailable, so evidence is stale and readiness comes first.',
    };
  }

  // A failed check is a concrete, fixable blocker and outranks everything else.
  if (failing) {
    blocks.push({ kind: 'checks', emphasis: 'primary' });
    blocks.push({ kind: 'readiness', emphasis: 'primary' });
    reasons.push('a required check failed, which is the specific thing to fix');
  } else if (view.mergeReadiness.status === 'blocked') {
    blocks.push({ kind: 'readiness', emphasis: 'primary' });
    reasons.push('the branch is blocked, so what blocks it leads');
  }

  if (view.risk.level === 'high' && !failing) {
    blocks.push({ kind: 'reasons', emphasis: 'primary' });
    reasons.push('risk is high, so the reasons lead');
  }

  // The size rule: large changes get shape, small ones get the diff itself.
  if (fileCount >= TOO_LARGE_TO_READ) {
    blocks.push({ kind: 'changeShape', emphasis: 'primary' });
    blocks.push({
      kind: 'note', emphasis: 'secondary', tone: 'info',
      text: `${fileCount} files changed. Reading these one by one is not review; the areas touched and the checks are the evidence that scales.`,
    });
    reasons.push(`${fileCount} files is past the point where per-file reading is realistic`);
  } else if (fileCount > 0 && fileCount <= SMALL_ENOUGH_TO_READ) {
    blocks.push({ kind: 'readDiff', emphasis: 'primary', fileCount });
    reasons.push(`${fileCount} file${fileCount === 1 ? '' : 's'} is small enough to read directly`);
  } else if (fileCount > 0) {
    blocks.push({ kind: 'changeShape', emphasis: 'secondary' });
    blocks.push({ kind: 'readDiff', emphasis: 'secondary', fileCount });
  }

  // An agent mid-turn means the evidence is still moving. Worth saying before
  // the operator spends attention on a diff that is about to change.
  if (view.agentActivity.state === 'working') {
    blocks.unshift({
      kind: 'note', emphasis: 'primary', tone: 'warn',
      text: 'An agent has an open turn here, so this change is still moving. Reviewing now may be premature.',
    });
    reasons.push('an agent is still working, so the diff is not final');
  } else if (view.agentActivity.state === 'stalled') {
    blocks.push({ kind: 'agent', emphasis: 'primary' });
    reasons.push('an agent stopped mid-turn, which usually needs a look');
  }

  if (stale) {
    blocks.push({ kind: 'checks', emphasis: 'primary' });
    reasons.push('checks are stale for this diff, so they prove nothing about it yet');
  }

  // Whatever has not already led still has to appear somewhere.
  const present = new Set(blocks.map((block) => block.kind));
  if (!present.has('reasons')) blocks.push({ kind: 'reasons', emphasis: 'secondary' });
  if (!present.has('readiness')) blocks.push({ kind: 'readiness', emphasis: 'secondary' });
  if (hasChecks && !present.has('checks')) blocks.push({ kind: 'checks', emphasis: 'secondary' });
  if (!present.has('agent') && view.agentActivity.state !== 'unknown') {
    blocks.push({ kind: 'agent', emphasis: 'secondary' });
  }

  if (fileCount === 0 && reasons.length === 0) {
    reasons.push('nothing has changed against the base, so this is a status view');
  }

  return {
    blocks: dedupe(blocks),
    rationale: reasons.length > 0
      ? `Arranged because ${reasons.join('; ')}.`
      : 'Arranged in the default order; nothing about this change called for a different one.',
  };
}

/** Keeps the first, strongest placement when a rule adds a block twice. */
function dedupe(blocks: readonly ReviewBlock[]): ReviewBlock[] {
  const seen = new Set<string>();
  const kept: ReviewBlock[] = [];
  for (const block of blocks) {
    // Notes are distinguished by their text, since a view may carry several.
    const key = block.kind === 'note' ? `note:${block.text}` : block.kind;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(block);
  }
  return kept;
}
