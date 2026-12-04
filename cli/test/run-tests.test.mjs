import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findTests } from '../../scripts/run-tests.mjs';

test('findTests: só JS no padrão do node --test; .ts de fixture em test/ e node_modules ficam fora', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt-'));
  for (const f of ['a/x.test.mjs', 'b/test/fixtures/app/src/upload.ts', 'b/test/helper.mjs', 'c/test.js', 'node_modules/p/z.test.mjs', 'd/y_test.cjs', 'd/plain.mjs']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '');
  }
  const got = findTests(root).map((f) => f.split(path.sep).join('/')).sort();
  assert.deepEqual(got, ['a/x.test.mjs', 'b/test/helper.mjs', 'c/test.js', 'd/y_test.cjs']);
});

test('package.json: npm test usa o runner', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.test, 'node scripts/run-tests.mjs');
});
