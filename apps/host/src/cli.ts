#!/usr/bin/env node
// Must stay first. Node loads builtin modules while linking the import graph,
// before any user module evaluates, so the filter has to be installed before
// anything reaching node:sqlite is imported. That is why the store, service, and
// server below are loaded dynamically rather than at the top of this file: it
// also means --help and --version never open a database at all.
import './quiet-sqlite-warning.js';
import { spawn } from 'node:child_process';
import { parseArgs, type CliOptions } from './cli-options.js';
import type { ConductorService } from './conductor-service.js';

function openBrowser(url: string): void {
  const command = process.platform === 'win32' ? 'cmd.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, shell: false }).unref();
}

/**
 * Registers the real Codex provider into the conductor: every discovered model
 * becomes a routable agent backed by its own `codex app-server` adapter. A
 * discovery failure degrades to a warning rather than taking the host down.
 */
async function wireCodex(conductor: ConductorService, options: CliOptions): Promise<void> {
  try {
    const { CodexAdapter, modelEntries } = await import('@review-workspace/codex-adapter');
    const configOverrides = options.codexConfig.map((entry) => {
      const index = entry.indexOf('=');
      return { key: entry.slice(0, index), value: entry.slice(index + 1) };
    });
    const probe = new CodexAdapter({
      id: 'codex-probe',
      model: options.codexModel || 'gpt-5.4-mini',
      sandbox: 'workspace-write',
      approvalPolicy: 'on-request',
      ...(configOverrides.length === 0 ? {} : { configOverrides }),
    });
    const { models } = await probe.discover();
    await probe.close();
    const selected = models.filter((model) => (options.codexModel === '' ? !model.hidden : model.id === options.codexModel));
    if (selected.length === 0) {
      console.warn(`Codex discovered ${models.length} models but none matched ${options.codexModel || 'the visible set'}.`);
      return;
    }
    const entries = modelEntries(selected, 'openai');
    for (const entry of entries) {
      const adapter = new CodexAdapter({
        id: entry.id,
        model: entry.model,
        sandbox: 'workspace-write',
        approvalPolicy: 'on-request',
        ...(configOverrides.length === 0 ? {} : { configOverrides }),
      });
      conductor.registerAdapter(entry.id, adapter);
      conductor.store.upsertAgent(entry);
      console.log(`Registered ${entry.id} (${entry.model}).`);
    }
  } catch (error) {
    console.warn(`Codex wiring failed; the conductor continues without it: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  const [{ WorkspaceStore }, { WorkspaceService }, { startServer }] = await Promise.all([
    import('./store.js'),
    import('./workspace-service.js'),
    import('./server.js'),
  ]);

  // Composed beside the review service, sharing only a data directory. Loaded
  // only when asked for, so the default host carries none of its code.
  const conductor = options.conductor
    ? new (await import('./conductor-service.js')).ConductorService(options.dataDirectory)
    : undefined;

  const service = new WorkspaceService(new WorkspaceStore(options.dataDirectory));
  if (options.summarize) {
    service.enableSummaries({ endpoint: options.summaryEndpoint, model: options.summaryModel });
  }
  if (conductor !== undefined) {
    // Drive-to-Verify: every worktree a run assigns becomes a Verify work unit,
    // so the review half describes exactly the work the run produced.
    conductor.setWorktreeRegistrar(async (input) => {
      const unit = await service.register({ task: input.task, worktreePath: input.worktreePath, baseRef: input.baseRef });
      return { workUnitId: unit.id };
    });
  }
  // Serve the shell before the first Git pass so the UI is available within the
  // contract's two-second target; reconciliation publishes partial snapshots.
  const server = await startServer(service, '127.0.0.1', options.port, conductor);
  try {
    await service.start();
  } catch (error) {
    await server.close();
    throw error;
  }
  if (conductor !== undefined && options.codex) {
    await wireCodex(conductor, options);
  }
  console.log(`Review Workspace is ready at ${server.url}`);
  console.log(`Host-owned data: ${options.dataDirectory}`);
  if (conductor !== undefined) {
    const recovery = conductor.recover();
    console.log(`Conductor enabled. ${recovery.resumable.length} run(s) resumable, ${recovery.needsDecision.length} awaiting a decision.`);
    for (const pending of recovery.needsDecision) {
      // Surfaced rather than resumed: nothing on disk says whether these landed.
      console.log(`  Run ${pending.run.id} dispatched ${pending.ambiguousStepIds.join(', ')} without a recorded outcome.`);
    }
  }
  if (options.open) openBrowser(server.url);

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await server.close();
    await service.stop();
    conductor?.close();
  };
  process.once('SIGINT', () => void stop().finally(() => process.exit(0)));
  process.once('SIGTERM', () => void stop().finally(() => process.exit(0)));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
