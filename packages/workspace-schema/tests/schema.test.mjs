import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('published JSON schema and OpenAPI share the package version', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  assert.equal(schema.properties.schemaVersion.const, '0.10.0');
  assert.equal(openapi.info.version, '0.10.0');
});

// Never release with the schema, the OpenAPI document,
// and the schema version out of step. The npm version is what a consumer pins,
// so it has to say the same thing as the payload it ships; publishing 0.2.0 with
// a 0.6.0 body would misdescribe the contract to anyone installing it.
test('the npm package version matches the schema version it ships', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
  const source = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8');
  const declared = source.match(/WORKSPACE_SCHEMA_VERSION = '([^']+)'/)?.[1];
  assert.equal(declared, manifest.version);
});

test('snapshot exposes inspecting/fresh/stale status as an optional additive surface', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  assert.deepEqual(schema.properties.status.enum, ['fresh', 'inspecting', 'stale']);
  assert.equal(typeof schema.properties.inspectedAt.format, 'string');
  assert.equal(typeof schema.properties.staleReason.type, 'string');
  assert.ok(!schema.required.includes('status'), 'status stays optional so consumers predating it keep typechecking');
});

test('work-unit lifecycle and visibility states are explicit and separate', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const unit = schema.$defs.workUnit;
  assert.deepEqual(unit.properties.lifecycle.enum, ['observing', 'unavailable']);
  assert.deepEqual(unit.properties.visibility.enum, ['active', 'archived']);
  assert.ok(unit.required.includes('visibility'));
  assert.ok(!unit.required.includes('ready-for-review'));
});

test('agent sessions expose no transcript content, tool output, or raw transcript path', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const session = schema.$defs.agentSession;
  assert.ok(!session.required.includes('sourcePath'), 'the raw transcript path is not part of the public contract');
  assert.ok(!('sourcePath' in session.properties), 'sourcePath must not be described in the schema');
  assert.deepEqual(Object.keys(session.properties).sort(), ['agentLabel', 'cwd', 'lastActivityAt', 'lastTurnComplete', 'sessionId', 'state']);
  for (const key of ['content', 'message', 'output', 'payload', 'tool_use']) {
    assert.ok(!(key in session.properties), `transcript payload key ${key} must not appear on AgentSession`);
  }
});

test('OpenAPI covers the archive, unarchive, and bulk archive operations', async () => {
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  assert.equal(openapi.paths['/work-units/{id}/archive'].post.summary.includes('Archive'), true);
  assert.equal(openapi.paths['/work-units/{id}/unarchive'].post.summary.includes('Restore'), true);
  assert.equal(openapi.paths['/work-units/archive'].post.summary.includes('multiple'), true);
});

test('managed threads keep their vocabulary and stay out of snapshots', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  const thread = schema.$defs.thread;
  assert.deepEqual(thread.properties.provider.enum, ['claude-code', 'codex']);
  assert.deepEqual(thread.properties.runtimeMode.enum, ['plan', 'supervised', 'auto-accept-edits', 'auto', 'full-access']);
  assert.deepEqual(thread.properties.status.enum, ['idle', 'running']);
  assert.ok(!('threads' in schema.properties), 'thread content is served by the threads API, not in snapshots');
  assert.ok(!('threads' in schema.$defs.workUnitView.properties));
  for (const route of ['/work-units/{id}/threads', '/threads/{threadId}', '/threads/{threadId}/turns', '/threads/{threadId}/stop', '/threads/{threadId}/events']) {
    assert.ok(openapi.paths[route], `OpenAPI documents ${route}`);
  }
});

test('0.6.0 documents projects, tasks, the board, approvals, and team access', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  for (const def of ['project', 'task', 'boardEntry', 'approval', 'user', 'actor']) assert.ok(schema.$defs[def], `$defs.${def}`);
  assert.deepEqual(schema.$defs.task.properties.status.enum, ['todo', 'in-progress', 'blocked', 'review', 'done', 'cancelled']);
  assert.ok(!schema.$defs.thread.required.includes('workUnitId'), 'an orchestrator has no worktree');
  for (const route of ['/projects', '/projects/{projectId}', '/projects/{projectId}/orchestrator', '/tasks/{taskId}/start', '/approvals/{approvalId}', '/session', '/users']) {
    assert.ok(openapi.paths[route], `OpenAPI documents ${route}`);
  }
  assert.ok(!('token' in schema.$defs.user.properties), 'tokens are never part of a user record');
});

test('0.7.0 documents the Lens, Replay, review comments, and the living map', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  assert.ok(schema.$defs.lensFlag.properties.code.enum.includes('test-expectation-changed'));
  assert.deepEqual(schema.$defs.provenance.properties.kind.enum, ['agent', 'agent-touched', 'unexplained']);
  assert.deepEqual(schema.$defs.mapCollision.properties.kind.enum, ['conflict', 'overlap']);
  for (const route of ['/work-units/{id}/lens', '/work-units/{id}/timeline', '/work-units/{id}/comments', '/projects/{projectId}/map', '/projects/{projectId}/map/tree']) {
    assert.ok(openapi.paths[route], `OpenAPI documents ${route}`);
  }
});

test('0.8.0 documents contracts, proof, house rules, track records, attention, and the brief', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  assert.deepEqual(schema.$defs.taskContract.properties.status.enum, ['draft', 'approved']);
  assert.deepEqual(schema.$defs.queueEntry.properties.disposition.enum, ['needs-you', 'audit', 'cleared']);
  assert.deepEqual(schema.$defs.queueEntry.not, { required: ['score'] }, 'the queue never carries a numeric score');
  for (const route of ['/tasks/{taskId}/contract/approve', '/work-units/{id}/proof/attack', '/work-units/{id}/proof/mutation', '/attention', '/brief', '/policies', '/track-records', '/projects/{projectId}/plan']) {
    assert.ok(openapi.paths[route], `OpenAPI documents ${route}`);
  }
});

test('0.9.0 documents views, widgets, templates, and preferences', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  assert.equal(schema.$defs.widget.properties.type.enum.length, 12);
  assert.equal(schema.$defs.widget.properties.filter.additionalProperties, false, 'widget filters are a closed set');
  assert.deepEqual(schema.$defs.preferences.properties.theme.enum, ['light', 'dark', 'system']);
  for (const route of ['/views', '/views/compose', '/views/templates', '/views/catalog', '/views/from-template', '/views/{viewId}', '/views/{viewId}/duplicate', '/preferences']) {
    assert.ok(openapi.paths[route], `OpenAPI documents ${route}`);
  }
});

test('0.10.0 documents auto-attack settings and housekeeping', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/workspace.schema.json', import.meta.url)));
  const openapi = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url)));
  assert.equal(schema.$defs.project.properties.settings.$ref, '#/$defs/projectSettings');
  assert.equal(schema.$defs.projectSettings.properties.maxAutoRounds.maximum, 10);
  assert.deepEqual(schema.$defs.adversaryRound.properties.trigger.enum, ['auto', 'manual']);
  assert.deepEqual(schema.$defs.housekeepingAction.properties.kind.enum, ['scratch', 'checkpoints', 'run-file']);
  assert.ok(schema.$defs.housekeepingStatus.required.includes('policy'));
  assert.ok(openapi.paths['/housekeeping'].get && openapi.paths['/housekeeping'].post, 'OpenAPI documents /housekeeping');
});
