import { serveMain } from './protocol-server.ts';

/**
 * Entry point for the protocol test server. Node runs this file directly with
 * type stripping:
 *
 *   node src/test-support/launcher.ts --scenario <path> [--state <path>]
 */
const args = process.argv.slice(2);
function valueOf(flag: string): string | null {
  const index = args.indexOf(flag);
  return index >= 0 ? (args[index + 1] ?? null) : null;
}

const scenarioPath = valueOf('--scenario');
if (scenarioPath === null) {
  process.stderr.write('missing --scenario <path>\n');
  process.exit(2);
}
const statePath = valueOf('--state');
serveMain(scenarioPath, statePath);
