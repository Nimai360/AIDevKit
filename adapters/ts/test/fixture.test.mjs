// T003: fixture TS acme-web (roda sempre, sem ts-morph).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'acme-web');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('os 3 .ts existem', () => {
  for (const f of ['src/api/receive.ts', 'src/upload.ts', 'src/files.ts']) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
});

test('conteúdo das chamadas HTTP', () => {
  assert.ok(read('src/api/receive.ts').includes("fetch('/api/receive'"));
  assert.ok(read('src/upload.ts').includes('axios.post('));
  const files = read('src/files.ts');
  assert.ok(files.includes('`/api/files/${id}`'));
  assert.ok(files.includes('fetch(url)'));
});

test('package.json e tsconfig.json', () => {
  assert.deepEqual(JSON.parse(read('package.json')), { name: 'acme-web', private: true, type: 'module' });
  assert.deepEqual(JSON.parse(read('tsconfig.json')), { compilerOptions: { target: 'ES2022', module: 'ESNext', strict: true }, include: ['src'] });
});
