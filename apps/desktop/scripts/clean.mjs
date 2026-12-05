import { rm } from 'node:fs/promises';

for (const dir of ['dist', 'dist-host']) await rm(new URL(`../${dir}`, import.meta.url), { recursive: true, force: true });
