// T018–T019: adapter TS (ts-morph) sobre a fixture acme-web. Skip sem adapters/ts/node_modules/ts-morph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateBoundaries } from '../../../cli/src/index/schema.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.resolve(HERE, '..');
const KIT = path.resolve(ADAPTER, '..', '..');
const FIXTURES = path.join(HERE, 'fixtures');
const hasTsMorph = fs.existsSync(path.join(ADAPTER, 'node_modules', 'ts-morph'));
const skip = hasTsMorph ? false : 'ts-morph ausente (npm ci --prefix adapters/ts)';
const DEFAULT = { boundaries: { httpClients: ['fetch', 'axios', 'api.*'] }, guards: { syncedPaths: [] } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ts-'));

const extract = async (root = FIXTURES, config = DEFAULT) => {
  const { extractBoundaries } = await import('../src/extract.mjs');
  return extractBoundaries({ root, config });
};
const find = (doc, from, to) => doc.edges.find((e) => e.kind === 'http_calls' && e.from === from && e.to === to);
const lineOf = (file, needle) => fs.readFileSync(path.join(FIXTURES, file), 'utf8').split(/\r?\n/).findIndex((l) => l.includes(needle)) + 1;

// ---- T018 ----
test('fetch literal', { skip }, async () => {
  const d = await extract();
  const e = find(d, 'ts:acme-web/src/api/receive.ts#sendReceive', 'http:POST /api/receive');
  assert.ok(e, JSON.stringify(d.edges));
  assert.equal(e.meta.confidence, 'exact');
  assert.equal(e.meta.client, 'fetch');
  assert.equal(e.meta.at, `acme-web/src/api/receive.ts:${lineOf('acme-web/src/api/receive.ts', "fetch('/api/receive'")}`);
});

test('fetch template', { skip }, async () => {
  const e = find(await extract(), 'ts:acme-web/src/files.ts#getFile', 'http:GET /api/files/{}');
  assert.ok(e);
  assert.equal(e.meta.confidence, 'template');
});

test('não resolvido', { skip }, async () => {
  const d = await extract();
  assert.ok(!d.edges.some((e) => e.from.endsWith('#dynamicCall')));
  assert.equal(d.stats.unresolved, 1);
});

test('bin', { skip }, () => {
  const dir = tmp();
  const cfg = path.join(dir, 'cfg.json');
  fs.writeFileSync(cfg, JSON.stringify(DEFAULT));
  const out = path.join(dir, 'o.json');
  const r = spawnSync(process.execPath, [path.join(ADAPTER, 'bin', 'boundaries-ts.mjs'), '--root', FIXTURES, '--config', cfg, '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(validateBoundaries(doc).errors, []);
  assert.equal(doc.lang, 'ts');
});

test('package.json: ts-morph 28.0.0 exato e lockfile', () => {
  const p = JSON.parse(fs.readFileSync(path.join(ADAPTER, 'package.json'), 'utf8'));
  assert.deepEqual(p.dependencies, { 'ts-morph': '28.0.0' });
  assert.equal(p.type, 'module');
  assert.equal(p.private, true);
  const lock = JSON.parse(fs.readFileSync(path.join(ADAPTER, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages['node_modules/ts-morph'].version, '28.0.0');
  const root = JSON.parse(fs.readFileSync(path.join(KIT, 'package.json'), 'utf8'));
  assert.equal(root.dependencies, undefined, 'raiz sem dependências');
});

// ---- T019 ----
const SNAPSHOT = path.join(KIT, 'cli', 'test', 'fixtures', 'fronteiras', 'boundaries.ts.json');

test('axios.post com prefixo', { skip }, async () => {
  const e = find(await extract(), 'ts:acme-web/src/upload.ts#uploadAll', 'http:POST /api/receive');
  assert.ok(e);
  assert.equal(e.meta.confidence, 'template');
  assert.equal(e.meta.client, 'axios');
});

test('httpClients configurável', { skip }, async () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'x.ts'), "declare const api: any;\nexport function load() { return api.get('/api/x'); }\nexport function concat(b: string) { return fetch(b + '/api/y'); }\n");
  const d = await extract(root, { boundaries: { httpClients: ['api.*', 'fetch'] } });
  assert.ok(find(d, 'ts:src/x.ts#load', 'http:GET /api/x'), JSON.stringify(d.edges));
  assert.equal(find(d, 'ts:src/x.ts#concat', 'http:GET /api/y')?.meta.confidence, 'guess');
  const onlyFetch = await extract(FIXTURES, { boundaries: { httpClients: ['fetch'] } });
  assert.ok(!onlyFetch.edges.some((e) => e.meta.client === 'axios'));
});

test('snapshot = cli/test/fixtures/fronteiras/boundaries.ts.json', { skip }, async () => {
  const strip = (x) => { const c = structuredClone(x); delete c.generatedAt; delete c.commit; return c; };
  assert.deepEqual(strip(await extract()), strip(JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'))));
});

test('ci.yml instala deps do adapter TS antes do npm test', () => {
  const ci = fs.readFileSync(path.join(KIT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const a = ci.indexOf('npm ci --prefix adapters/ts');
  const b = ci.indexOf('run: npm test');
  assert.ok(a > 0, 'passo ausente');
  assert.ok(a < b, 'deve vir antes de npm test');
});
