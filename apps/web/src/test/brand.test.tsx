import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { App } from '../App';
import { diffGrid } from '../brand/mark';
import { fixtureByName } from '../fixtures/workspaces';
import { stubApi } from '../harness/StubApi';

const colors = { bg: '#000', fg: '#fff' };
const centre = (svg: string) => /<rect data-cell="centre"[^>]*fill="([^"]+)" opacity="([\d.]+)"/.exec(svg)!.slice(1);
const opacities = (svg: string) => [...svg.matchAll(/opacity="([\d.]+)"/g)].map((match) => Number(match[1]));

describe('The generated mark', () => {
  it('is a fixed, mirrored pattern; the centre lights when something needs you; idle dims it', () => {
    const svg = diffGrid(colors);
    expect(svg).toBe(diffGrid(colors));
    expect(diffGrid({ ...colors, seed: 'other' })).not.toBe(svg);
    const xs = [...svg.matchAll(/ x="([\d.]+)" y="([\d.]+)"/g)].map((match) => `${Math.round(56.4 - Number(match[1]))},${match[2]}`);
    const mirrored = new Set([...svg.matchAll(/ x="([\d.]+)" y="([\d.]+)"/g)].map((match) => `${Math.round(Number(match[1]))},${match[2]}`));
    for (const point of xs) expect(mirrored.has(point)).toBe(true);
    expect(centre(diffGrid({ ...colors, alert: '#f00', needsYou: true }))).toEqual(['#f00', '1']);
    expect(centre(diffGrid({ ...colors, alert: '#f00', needsYou: false }))[0]).toBe('#fff');
    expect(Math.max(...opacities(diffGrid({ ...colors, active: false, needsYou: false })))).toBeLessThanOrEqual(0.5);
  });

  it('labels the live mark and keeps the tab icon in step', async () => {
    render(<App api={stubApi(fixtureByName('Agent swarm with the Lens'))} />);
    expect(await screen.findByRole('img', { name: /^Review Workspace: / })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href).toMatch(/^data:image\/svg\+xml,/));
  });
});
