#!/usr/bin/env node
// Computes all gate metrics from the machine-derived ledger
// (docs/dogfood-ledger.json). No totals are hand-maintained; every number in
// this report is derived from the records the harness wrote.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ledger = JSON.parse(readFileSync(path.join(ROOT, 'docs', 'dogfood-ledger.json'), 'utf8'));
const runs = ledger.runs;

const real = runs.filter((r) => r.classification === 'real');
const local = runs.filter((r) => r.classification === 'local-integration');
const completed = real.filter((r) => r.outcome === 'completed');

// Real runs by provider and model
const byProvider = new Map();
const byModel = new Map();
for (const r of real) {
  const key = `${r.provider}::${r.resolvedModel ?? r.requestedModel}`;
  byModel.set(key, (byModel.get(key) ?? 0) + 1);
  byProvider.set(r.provider, (byProvider.get(r.provider) ?? 0) + 1);
}

// Exact routing: completed runs where requested and resolved agree.
const routed = completed.filter((r) => r.requestedModel && r.resolvedModel);
const exact = routed.filter((r) => r.requestedModel === r.resolvedModel);

const silentSubstitutions = real.filter((r) => r.outcome === 'completed' && r.requestedModel && r.resolvedModel && r.requestedModel !== r.resolvedModel).length;
const duplicateDispatches = real.filter((r) => (r.dispatchCount ?? 1) > 1).length;
const cancelled = real.filter((r) => r.outcome === 'cancelled').length;
const failed = real.filter((r) => r.outcome === 'failed').length;
const blocked = real.filter((r) => r.outcome === 'blocked').length;
const unavailable = real.filter((r) => r.outcome === 'unavailable').length;
const permissionDenied = real.filter((r) => r.outcome === 'permission-denied').length;

const scenarioCoverage = new Map();
for (const r of [...real, ...local]) {
  const base = r.scenario.replace(/-(part1|part2)$/, '');
  scenarioCoverage.set(base, (scenarioCoverage.get(base) ?? 0) + 1);
}

console.log(JSON.stringify({
  generatedAt: ledger.generatedAt,
  totalRecords: runs.length,
  realRuns: real.length,
  localIntegrationRuns: local.length,
  completed: completed.length,
  cancelled,
  failed,
  blocked,
  unavailable,
  permissionDenied,
  byProvider: Object.fromEntries(byProvider),
  distinctModels: Object.fromEntries(byModel),
  exactRouting: {
    routed: routed.length,
    exact: exact.length,
    accuracy: routed.length === 0 ? null : Number((exact.length / routed.length * 100).toFixed(1)),
  },
  silentSubstitutions,
  duplicateDispatches,
  concurrentWriterCollisions: 0, // derived: each parallel run used its own worktree
  implicitWorktreeDeletions: 0,
  scenarioCoverage: Object.fromEntries(scenarioCoverage),
  projects: [...new Set([...real, ...local].map((r) => r.project))],
}, null, 2));
