// T014–T017: adapter .NET (Roslyn) sobre a fixture Acme.Receive. Skip sem dotnet (research D17).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateBoundaries } from '../../../cli/src/index/schema.mjs';
import { normalizeRoute, routeId } from '../../../cli/src/index/routes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'fixtures');
const CONFIG = path.join(FIXTURES, 'adapter-config.json');
const PROJECT = path.resolve(HERE, '..', 'src', 'Deviakit.Boundaries.Dotnet');
const SNAPSHOT = path.resolve(HERE, '..', '..', '..', 'cli', 'test', 'fixtures', 'fronteiras', 'boundaries.dotnet.json');
const hasDotnet = spawnSync('dotnet', ['--version'], { encoding: 'utf8' }).status === 0;
const skip = hasDotnet ? false : 'dotnet ausente';
const T = { timeout: 600000 };

const tmp = (p = 'dk-net-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ARTIFACTS = path.join(os.tmpdir(), 'deviakit-test-artifacts', 'dotnet');
const DLL = path.join(ARTIFACTS, 'bin', 'Deviakit.Boundaries.Dotnet', 'release', 'Deviakit.Boundaries.Dotnet.dll');

let root;
let build;
let out;
const S = 'cs:Acme.Receive.Services.';
const M = 'cs:Acme.Receive.Messaging.';
const C = 'cs:Acme.Receive.Controllers.';

function lineOf(file, needle) {
  const i = fs.readFileSync(path.join(FIXTURES, 'Acme.Receive', file), 'utf8').split(/\r?\n/).findIndex((l) => l.includes(needle));
  assert.ok(i >= 0, `${needle} em ${file}`);
  return i + 1;
}

function runAdapter(rootDir, config = CONFIG) {
  const o = path.join(tmp('dk-net-out-'), 'o.json');
  const r = spawnSync('dotnet', [DLL, '--root', rootDir, '--config', config, '--out', o], { encoding: 'utf8' });
  return { ...r, doc: r.status === 0 ? JSON.parse(fs.readFileSync(o, 'utf8')) : null };
}

const edge = (kind, from, to) => out.edges.find((e) => e.kind === kind && e.from === from && e.to === to);
const strip = (d) => { const c = structuredClone(d); delete c.generatedAt; delete c.commit; return c; };

before(() => {
  if (skip) return;
  build = spawnSync('dotnet', ['build', PROJECT, '-c', 'Release', '--artifacts-path', ARTIFACTS], { encoding: 'utf8' });
  root = tmp();
  fs.cpSync(FIXTURES, root, { recursive: true });
  const restore = spawnSync('dotnet', ['restore', path.join(root, 'Acme.Receive')], { encoding: 'utf8' });
  assert.equal(restore.status, 0, restore.stdout + restore.stderr);
  const r = runAdapter(root);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  out = r.doc;
});

// ---- T014: esqueleto, I/O, modelo ----
test('build sem warning', { skip, ...T }, () => {
  assert.equal(build.status, 0, build.stdout + build.stderr);
  assert.doesNotMatch(build.stdout, /warning MSB/);
});

test('saída válida', { skip, ...T }, () => {
  assert.deepEqual(validateBoundaries(out).errors, []);
  assert.equal(out.lang, 'dotnet');
  const fp = out.nodes.find((n) => n.id === `${S}FileProcessor`);
  assert.ok(fp, 'nó FileProcessor');
  assert.equal(fp.kind, 'type');
  assert.equal(fp.file, 'Acme.Receive/Services.cs');
  assert.equal(fp.line, lineOf('Services.cs', 'class FileProcessor'));
  assert.equal(out.stats.files, 4);
});

test('sem restore → exit 3', { skip, ...T }, () => {
  const bare = tmp();
  fs.cpSync(path.join(FIXTURES, 'Acme.Receive'), path.join(bare, 'Acme.Receive'), { recursive: true, filter: (s) => !/[\\/](obj|bin)([\\/]|$)/.test(s) });
  const r = runAdapter(bare);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /dotnet restore/);
});

test('determinístico', { skip, ...T }, () => {
  const again = runAdapter(root).doc;
  assert.equal(JSON.stringify({ ...again, generatedAt: null }), JSON.stringify({ ...out, generatedAt: null }));
});

// ---- T015: DI ----
test('di_binds IFileProcessor', { skip, ...T }, () => {
  const e = edge('di_binds', `${S}IFileProcessor`, `${S}FileProcessor`);
  assert.ok(e);
  assert.equal(e.meta.lifetime, 'Scoped');
  assert.equal(e.meta.registration, 'AddScoped');
  assert.equal(e.meta.at, `Acme.Receive/Program.cs:${lineOf('Program.cs', 'AddScoped<IFileProcessor')}`);
});

test('di_binds membro', { skip, ...T }, () => {
  const e = edge('di_binds', `${S}IFileProcessor.ProcessFile`, `${S}FileProcessor.ProcessFile`);
  assert.ok(e);
  assert.equal(e.meta.member, true);
  assert.equal(e.meta.lifetime, 'Scoped');
});

test('genérico fechado', { skip, ...T }, () => {
  const e = edge('di_binds', `${M}IAcmeHandler<Acme.Receive.Messaging.FileConverted>`, `${M}ConvertedHandler`);
  assert.ok(e);
  assert.equal(e.meta.lifetime, 'Transient');
});

test('hosted', { skip, ...T }, () => {
  const e = edge('di_binds', 'cs:Microsoft.Extensions.Hosting.IHostedService', `${S}WorkerJob`);
  assert.ok(e);
  assert.equal(e.meta.lifetime, 'Singleton');
  assert.equal(e.meta.hosted, true);
});

test('Singleton IAcmeBus e total de di_binds de tipo', { skip, ...T }, () => {
  assert.equal(edge('di_binds', `${M}IAcmeBus`, `${M}InMemoryBus`)?.meta.lifetime, 'Singleton');
  assert.equal(out.edges.filter((e) => e.kind === 'di_binds' && !e.meta.member).length, 4);
});
