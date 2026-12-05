// Writes the static favicon from the same code that draws the live mark.
// Run: node apps/web/scripts/generate-icons.mts
import { writeFileSync } from 'node:fs';
import { ACCENT_TILE, confluence } from '../src/brand/mark.ts';
writeFileSync(new URL('../public/favicon.svg', import.meta.url), `${confluence(ACCENT_TILE.light.forest!)}\n`);
