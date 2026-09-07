import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { CodexAdapter } from '../dist/index.js';
import { boundedIdentifier, classifyError } from '../dist/index.js';

/**
 * Real-provider verification (layer C): one harmless read-only turn against
 * the operator's authenticated Codex account, through the same adapter the
 * conductor drives. Records the discovered/requested/resolved model, a bounded
 * session identity, the lifecycle events, and the state after a simulated
 * host restart (a fresh adapter resuming the same thread).
 *
 * It also produces a real change in an isolated temporary Git worktree, so the
 * Drive → Verify handoff is exercised against a genuine provider result.
 */

const PROMPT = 'Create a file named change.txt containing the single word ok, then stop.';
const CHANGE_FILE = 'change.txt';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  console.log('=== Codex live check ===');
  console.log(`codex: ${process.env.CODEX_BINARY ?? '(resolved from install)'}`);

  // The operator's ~/.codex/config.toml currently fails to load (service_tier
  // "default" is invalid). The adapter works around it with an explicit
  // override rather than editing the operator's config. On this account the
  // provider rejects "flex" (400 Unsupported service_tier), so "fast" is the
  // documented value; an operator-facing host can configure its own.
  const configOverrides = [{ key: 'service_tier', value: '"fast"' }];
  const adapter = new CodexAdapter({
    id: 'codex-live',
    model: 'gpt-5.4-mini',
    reasoningEffort: 'medium',
    sandbox: 'workspace-write',
    approvalPolicy: 'never',
    configOverrides,
  });

  try {
    const { models, entries } = await adapter.discover();
    console.log(`discovered models: ${models.map((model) => model.id).join(', ')}`);
    console.log(`registry entries: ${entries.length}`);
    const verified = await adapter.verifyModel('gpt-5.4-mini');
    console.log(`requested model verified: ${verified.available}`);

    // An isolated temporary Git worktree, so Verify has a real change to read.
    const fixture = await mkdtemp(path.join(os.tmpdir(), 'codex-live-run-'));
    spawnSync('git', ['init', '-b', 'main'], { cwd: fixture, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.name', 'Live Check'], { cwd: fixture, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.email', 'live@example.test'], { cwd: fixture, encoding: 'utf8' });
    console.log(`fixture worktree: ${fixture}`);

    const created = await adapter.createSession({ cwd: fixture });
    const sessionId = created.sessionId;
    console.log(`session (thread) id: ${boundedIdentifier(sessionId)} (${sessionId.length} chars, redacted)`);
    console.log(`resolved model after dispatch: ${adapter.resolvedModel}`);

    const lifecycle: string[] = [];
    for await (const event of adapter.send(sessionId, PROMPT)) {
      lifecycle.push(`${event.kind}${event.text ? `: ${event.text.slice(0, 120)}` : ''}`);
    }
    console.log(`lifecycle events (${lifecycle.length}):`);
    for (const line of lifecycle) console.log(`  - ${line}`);

    console.log('\n=== simulated host restart ===');
    await adapter.close();
    console.log('adapter closed (host process restarted)');

    // A fresh adapter over the same auth and session store reconciles the run.
    const restarted = new CodexAdapter({
      id: 'codex-live',
      model: 'gpt-5.4-mini',
      reasoningEffort: 'medium',
      sandbox: 'workspace-write',
      approvalPolicy: 'never',
      configOverrides,
    });
    await restarted.resumeSession(sessionId);
    const inspection = await restarted.inspectSession(sessionId);
    console.log(`post-restart thread status: ${inspection.threadStatus}`);
    console.log(`post-restart turns: ${inspection.turns.length}`);
    for (const turn of inspection.turns) {
      console.log(`  turn ${boundedIdentifier(turn.id)} status=${turn.status} userMessages=${turn.userMessages.length} agentMessages=${turn.agentMessages.length}`);
      if (turn.lastAgentMessage == null && turn.agentMessages.length > 0) {
        console.log(`    last agent message: ${turn.agentMessages.at(-1)?.slice(0, 120)}`);
      }
    }
    console.log(`hasDelivered(prompt): ${await restarted.hasDelivered(sessionId, PROMPT)}`);

    // The real change Verify would read: the provider wrote it in the worktree.
    console.log(`\n=== produced change in the isolated worktree ===`);
    console.log(`change.txt exists: ${existsSync(path.join(fixture, CHANGE_FILE))}`);
    if (existsSync(path.join(fixture, CHANGE_FILE))) {
      console.log(`change.txt content: ${readFileSync(path.join(fixture, CHANGE_FILE), 'utf8').trim()}`);
    }

    const followUp = await restarted.createSession({ cwd: fixture });
    console.log(`\n=== follow-up in a fresh session after restart ===`);
    console.log(`new session id: ${boundedIdentifier(followUp.sessionId)}`);
    const followUpEvents: string[] = [];
    for await (const event of restarted.send(followUp.sessionId, PROMPT)) {
      followUpEvents.push(`${event.kind}: ${(event.text ?? '').slice(0, 120)}`);
    }
    for (const line of followUpEvents) console.log(`  - ${line}`);

    await restarted.close();
    console.log('\n=== live check complete ===');
  } catch (error) {
    const diagnostic = classifyError(error);
    console.error(`\nlive check failed: ${diagnostic.kind}: ${diagnostic.message}`);
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 1;
  }
}

void main();
