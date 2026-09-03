import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

// The schema ships a pinned contract, so its version marker and the exported
// constant must never drift apart; the const is what a consumer relies on.
test('the JSON Schema const version equals the exported schema version', async () => {
  const schema = JSON.parse(await read('../schema/conductor.schema.json'));
  const source = await read('../src/index.ts');
  const declared = source.match(/CONDUCTOR_SCHEMA_VERSION = '([^']+)'/)?.[1];
  assert.equal(schema.schemaVersion.const, declared);
});

// The npm version is what a consumer pins, so it has to say the same thing as
// the payload it ships; a mismatched body would misdescribe the contract.
test('the npm package version matches the schema version it ships', async () => {
  const manifest = JSON.parse(await read('../package.json'));
  const source = await read('../src/index.ts');
  const declared = source.match(/CONDUCTOR_SCHEMA_VERSION = '([^']+)'/)?.[1];
  assert.equal(declared, manifest.version);
});

// Final acceptance is the one approval that can never be pre-approved by a
// standing policy, so its absence from the vocabulary would break the guard.
test('the approval vocabulary includes final acceptance', async () => {
  const schema = JSON.parse(await read('../schema/conductor.schema.json'));
  assert.ok(schema.$defs.approvalKind.enum.includes('final-acceptance'));
});
