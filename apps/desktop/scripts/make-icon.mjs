// Render the app icon from the same function that draws the mark in the UI.
// Run with: node --experimental-strip-types scripts/make-icon.mjs (needs Playwright's Chromium).
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCENT_TILE, diffGrid } from '../../web/src/brand/mark.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const tile = ACCENT_TILE.light.forest;
const svg = diffGrid({ ...tile, active: true, needsYou: true });
await writeFile(path.join(here, '..', 'build', 'icon.svg'), svg + '\n');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
// macOS app icons keep the artwork inside a ~824px square with a soft shadow; other platforms use the same image.
await page.setContent(`<html><body style="margin:0;background:transparent;display:grid;place-items:center;width:1024px;height:1024px">
  <div style="width:824px;height:824px;filter:drop-shadow(0 18px 24px rgba(0,0,0,.28))">${svg.replace('<svg ', '<svg width="824" height="824" ')}</div></body></html>`);
await page.screenshot({ path: path.join(here, '..', 'build', 'icon.png'), omitBackground: true });
await browser.close();
console.log('Wrote build/icon.png and build/icon.svg');
