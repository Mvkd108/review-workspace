import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { App } from '../App';
import { confluence, MAX_STRANDS } from '../brand/mark';
import { fixtureByName } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';

const colors = { bg: '#000', fg: '#fff' };
const strands = (svg: string) => (svg.match(/<path d="M10 /g) ?? []).length;

describe('The generated mark', () => {
  it('is deterministic, draws one strand per agent up to a cap, and a dot when something needs you', () => {
    expect(confluence({ ...colors, strands: 3 })).toBe(confluence({ ...colors, strands: 3 }));
    expect(strands(confluence({ ...colors, strands: 1 }))).toBe(1);
    expect(strands(confluence({ ...colors, strands: 3 }))).toBe(3);
    expect(strands(confluence({ ...colors, strands: 40 }))).toBe(MAX_STRANDS);
    const resting = [...confluence({ ...colors, strands: 0 }).matchAll(/opacity="([\d.]+)"/g)].map((match) => Number(match[1]));
    expect(resting.length).toBeGreaterThan(0);
    expect(Math.max(...resting)).toBeLessThanOrEqual(0.45);
    expect(confluence({ ...colors, needsYou: true })).toContain('cx="52" cy="12"');
    expect(confluence({ ...colors })).not.toContain('cx="52" cy="12"');
  });

  it('labels the live mark and keeps the tab icon in step', async () => {
    render(<App api={stubApi(fixtureByName('Agent swarm with the Lens'))} />);
    expect(await screen.findByRole('img', { name: /^Review Workspace: / })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href).toMatch(/^data:image\/svg\+xml,/));
  });
});
