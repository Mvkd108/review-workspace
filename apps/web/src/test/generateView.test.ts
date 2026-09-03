import { describe, expect, it } from 'vitest';
import { generateReviewView } from '../features/review/generateView';
import { isRenderable, type ReviewViewDescription } from '../features/review/viewSchema';
import { fixtureByName, fixtures } from '../fixtures/workspaces';

const viewOf = (name: string) => fixtureByName(name).snapshot.workUnits[0]!;
const kinds = (description: ReviewViewDescription) => description.blocks.map((block) => block.kind);
const leads = (description: ReviewViewDescription) =>
  description.blocks.filter((block) => block.emphasis === 'primary').map((block) => block.kind);

describe('the surface adapts to the shape of the change', () => {
  it('offers the diff for a change small enough to read', () => {
    const description = generateReviewView(viewOf('One healthy work unit'));
    expect(leads(description)).toContain('readDiff');
    expect(kinds(description)).not.toContain('changeShape');
  });

  it('offers shape instead of the diff for a change too large to read', () => {
    // The point of the whole exercise: 500 files and 3 files are not the same
    // review, and the hand-built surface presented them identically.
    const description = generateReviewView(viewOf('500 changed files'));
    expect(leads(description)).toContain('changeShape');
    expect(kinds(description)).not.toContain('readDiff');
    expect(description.rationale).toMatch(/per-file reading is realistic/);
  });

  it('leads with the failing check, because that is the fixable thing', () => {
    const description = generateReviewView(viewOf('Failed checks'));
    expect(leads(description)[0]).toBe('checks');
    expect(description.rationale).toMatch(/required check failed/);
  });

  it('warns first when an agent is still working, before anything else', () => {
    // Reviewing a diff that is still moving wastes the operator's attention.
    const description = generateReviewView(viewOf('Agent working'));
    expect(description.blocks[0]?.kind).toBe('note');
    expect(description.rationale).toMatch(/still working/);
  });

  it('raises agent activity when an agent stopped mid-turn', () => {
    const description = generateReviewView(viewOf('Agent stalled'));
    expect(leads(description)).toContain('agent');
  });

  it('leads with readiness and says the evidence is stale for an unreadable worktree', () => {
    const description = generateReviewView(viewOf('Missing worktree'));
    expect(description.blocks[0]?.kind).toBe('readiness');
    expect(kinds(description)).toContain('note');
    expect(description.rationale).toMatch(/unavailable/);
  });

  it('leads with what blocks a blocked branch', () => {
    expect(leads(generateReviewView(viewOf('Blocked work unit')))).toContain('readiness');
  });

  it('raises stale checks, since a stale result proves nothing about this diff', () => {
    const description = generateReviewView(viewOf('Stale checks'));
    expect(leads(description)).toContain('checks');
    expect(description.rationale).toMatch(/stale/);
  });
});

describe('what every arrangement guarantees', () => {
  it('produces a renderable description for every fixture', () => {
    // A generator that emits something the renderer cannot draw would fall back
    // to the hand-built view, which is safe but means the feature did nothing.
    for (const fixture of fixtures) {
      for (const view of fixture.snapshot.workUnits) {
        const description = generateReviewView(view);
        expect(isRenderable(description), `${fixture.name} produced an unrenderable description`).toBe(true);
      }
    }
  });

  it('always shows readiness and reasons somewhere, whatever the arrangement', () => {
    // Emphasis may move; evidence may not disappear.
    for (const fixture of fixtures) {
      for (const view of fixture.snapshot.workUnits) {
        const present = kinds(generateReviewView(view));
        expect(present, `${fixture.name} dropped readiness`).toContain('readiness');
        expect(present, `${fixture.name} dropped reasons`).toContain('reasons');
      }
    }
  });

  it('never repeats a block', () => {
    for (const fixture of fixtures) {
      for (const view of fixture.snapshot.workUnits) {
        const present = kinds(generateReviewView(view)).filter((kind) => kind !== 'note');
        expect(new Set(present).size).toBe(present.length);
      }
    }
  });

  it('always explains itself', () => {
    for (const fixture of fixtures) {
      for (const view of fixture.snapshot.workUnits) {
        expect(generateReviewView(view).rationale.length).toBeGreaterThan(20);
      }
    }
  });

  it('is deterministic, so the same evidence always reads the same way', () => {
    const view = viewOf('500 changed files');
    expect(generateReviewView(view)).toEqual(generateReviewView(view));
  });
});

describe('validation before rendering', () => {
  it('rejects a description the renderer could not draw', () => {
    expect(isRenderable({ blocks: [], rationale: 'empty' })).toBe(false);
    expect(isRenderable({ blocks: [{ kind: 'nope' } as never], rationale: 'bad kind' })).toBe(false);
    expect(isRenderable({ blocks: [{ kind: 'reasons', emphasis: 'loud' as never }], rationale: 'bad emphasis' })).toBe(false);
    expect(isRenderable({ blocks: [{ kind: 'reasons', emphasis: 'primary' }], rationale: '  ' })).toBe(false);
  });

  it('accepts a well-formed description', () => {
    expect(isRenderable({ blocks: [{ kind: 'reasons', emphasis: 'primary' }], rationale: 'because' })).toBe(true);
  });
});
