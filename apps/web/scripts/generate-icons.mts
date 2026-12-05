// Writes the static favicon from the same code that draws the live mark.
// Run: node apps/web/scripts/generate-icons.mts
import { writeFileSync } from 'node:fs';
import { ACCENT_TILE, diffGrid } from '../src/brand/mark.ts';
writeFileSync(new URL('../public/favicon.svg', import.meta.url), `${diffGrid(ACCENT_TILE.light.forest!)}\n`);
