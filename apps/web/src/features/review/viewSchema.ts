/**
 * A declarative description of a review surface.
 *
 * The generator chooses an arrangement from this vocabulary; it never emits
 * markup. That boundary is the whole safety property: a generated view can be
 * wrong about emphasis, which costs a worse-ordered page, but it cannot inject
 * content, claim readiness, or execute anything, because the renderer only knows
 * how to draw these blocks from data it fetched itself.
 *
 * It is the same division as the policy engine. Something may propose; only a
 * deterministic layer acts.
 */

/** Where a block sits. `primary` reads first and wider; `secondary` follows. */
export type Emphasis = 'primary' | 'secondary';

export type ReviewBlock =
  /** Why this work unit needs attention, from the host's risk reasons. */
  | { kind: 'reasons'; emphasis: Emphasis }
  /** Merge readiness and the single next action required. */
  | { kind: 'readiness'; emphasis: Emphasis }
  /** Changed files rolled up by top-level area, for changes too large to read file by file. */
  | { kind: 'changeShape'; emphasis: Emphasis }
  /** An invitation to read the actual diff, for changes small enough to warrant it. */
  | { kind: 'readDiff'; emphasis: Emphasis; fileCount: number }
  /** Trusted check states. */
  | { kind: 'checks'; emphasis: Emphasis }
  /** Agent activity, always advisory. */
  | { kind: 'agent'; emphasis: Emphasis }
  /**
   * A short advisory line. The text comes from a fixed set in the generator, so
   * this cannot become a channel for arbitrary content.
   */
  | { kind: 'note'; emphasis: Emphasis; text: string; tone: 'warn' | 'info' };

export interface ReviewViewDescription {
  blocks: ReviewBlock[];
  /**
   * Why this arrangement was chosen, shown to the operator.
   *
   * A generated surface that cannot explain itself is not reviewable, and an
   * operator who cannot tell why a panel moved has no way to report that the
   * generator is wrong.
   */
  rationale: string;
}

const KNOWN_KINDS = new Set<ReviewBlock['kind']>([
  'reasons', 'readiness', 'changeShape', 'readDiff', 'checks', 'agent', 'note',
]);

/**
 * Whether a description is renderable.
 *
 * Checked before rendering rather than trusted, so a future generator — a model,
 * or a rule with a bug — cannot produce a surface the renderer does not
 * understand. An invalid description falls back to the hand-built view.
 */
export function isRenderable(description: ReviewViewDescription | undefined): description is ReviewViewDescription {
  if (description === undefined || description.blocks.length === 0) return false;
  if (typeof description.rationale !== 'string' || description.rationale.trim() === '') return false;
  return description.blocks.every((block) => KNOWN_KINDS.has(block.kind)
    && (block.emphasis === 'primary' || block.emphasis === 'secondary'));
}
