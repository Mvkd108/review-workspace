// Bundle the built host into `dist-host/`: one folder with no node_modules,
// which the packaged app carries as a resource and runs on Electron's own
// Node. Build the host first (`pnpm build` at the root does both).
import { build } from 'esbuild';
import { cp, mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hostDist = path.resolve(desktop, '../host/dist');
const out = path.join(desktop, 'dist-host');

try {
  await stat(path.join(hostDist, 'cli.js'));
  await stat(path.join(hostDist, 'assets', 'web', 'index.html'));
} catch {
  console.error('The host is not built. Run `pnpm build` at the repository root first.');
  process.exit(1);
}

await mkdir(out, { recursive: true });
await build({
  entryPoints: { cli: path.join(hostDist, 'cli.js'), 'mcp-bridge': path.join(hostDist, 'mcp-bridge.js') },
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  // Chunks stay beside the entries: the host finds its assets and the MCP bridge next to its own code.
  chunkNames: '[name]-[hash]',
  banner: { js: "import { createRequire as __rwCreateRequire } from 'node:module'; const require = __rwCreateRequire(import.meta.url);" },
  logLevel: 'warning',
});
await cp(path.join(hostDist, 'assets'), path.join(out, 'assets'), { recursive: true });
await writeFile(path.join(out, 'package.json'), JSON.stringify({ type: 'module', private: true }, null, 2) + '\n');
console.log(`Staged the host in ${path.relative(process.cwd(), out) || out}`);
