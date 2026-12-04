// T020: aidevkit route e aidevkit impl (contracts/cli.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main as route } from '../../src/route.mjs';
import { main as impl } from '../../src/impl.mjs';
import { mergeBoundaries } from '../../src/index/merge.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-q-'));

function indexed(boundaries = mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')])) {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.aidevkit'));
  fs.writeFileSync(path.join(root, '.aidevkit', 'boundaries.json'), JSON.stringify(boundaries));
  return root;
}

async function run(main, args) {
  const out = [];
  const err = [];
  const code = await main(args, { write: (s) => out.push(s), writeErr: (s) => err.push(s) });
  return { code, out: out.join(''), err: err.join('') };
}

const programLine = (needle) => {
  const src = fs.readFileSync(path.resolve(FIX, '..', '..', '..', '..', 'adapters', 'dotnet', 'test', 'fixtures', 'Acme.Receive', 'Program.cs'), 'utf8');
  return src.split(/\r?\n/).findIndex((l) => l.includes(needle)) + 1;
};

test('aceite §8.1 route', async () => {
  const r = await run(route, ['POST', '/api/receive', '--root', indexed()]);
  assert.equal(r.code, 0, r.err);
  for (const s of ['ReceiveController.Post', 'DTO: ReceiveRequest', 'clientes (2)', 'sendReceive', 'uploadAll']) assert.ok(r.out.includes(s), s);
  assert.match(r.out, /uploadAll.*template/);
  assert.ok(r.out.trim().split('\n').length <= 25);
  assert.match(r.out, /Acme\.Receive\/Controllers\.cs:13/);
});

test('route --json', async () => {
  const r = await run(route, ['POST', '/api/receive', '--root', indexed(), '--json']);
  const j = JSON.parse(r.out);
  assert.equal(j.route, 'http:POST /api/receive');
  assert.equal(j.servers.length, 1);
  assert.equal(j.clients.length, 2);
  assert.equal(j.servers[0].request, 'Acme.Receive.Controllers.ReceiveRequest');
  assert.ok(j.clients.every((c) => c.file && c.line && c.client && c.confidence));
});

test('route normaliza', async () => {
  const root = indexed();
  const r = await run(route, ['get', '/api/files/{id}', '--root', root]);
  assert.equal(r.code, 0);
  assert.match(r.out, /GET \/api\/files\/\{\}/);
  assert.match(r.out, /FilesController\.Get/);
  const none = await run(route, ['GET', '/nada', '--root', root]);
  assert.equal(none.code, 1);
  assert.match(none.err, /rota não encontrada/);
  const lit = await run(route, ['GET', '/api/files/42', '--root', root]);
  assert.equal(lit.code, 1);
});

test('route uso inválido', async () => {
  assert.equal((await run(route, ['POST', '--root', indexed()])).code, 2);
});

test('aceite §8.1 impl', async () => {
  const r = await run(impl, ['IFileProcessor', '--root', indexed()]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^IFileProcessor \(1 implementação\)/);
  for (const s of ['FileProcessor', 'Scoped', `Acme.Receive/Program.cs:${programLine('AddScoped<IFileProcessor')}`, 'AddScoped']) assert.ok(r.out.includes(s), s);
  const q = await run(impl, ['Acme.Receive.Services.IFileProcessor', '--root', indexed()]);
  assert.equal(q.code, 0);
});

test('impl ambíguo', async () => {
  const b = {
    version: 1, adapters: ['dotnet'],
    nodes: ['cs:A.IX', 'cs:A.X', 'cs:B.IX', 'cs:B.X'].map((id) => ({ id, kind: 'type', name: id.split('.').at(-1) })),
    edges: [
      { from: 'cs:A.IX', to: 'cs:A.X', kind: 'di_binds', meta: { lifetime: 'Scoped', at: 'a.cs:1', registration: 'AddScoped' } },
      { from: 'cs:B.IX', to: 'cs:B.X', kind: 'di_binds', meta: { lifetime: 'Scoped', at: 'b.cs:1', registration: 'AddScoped' } },
    ],
  };
  const r = await run(impl, ['IX', '--root', indexed(b)]);
  assert.equal(r.code, 2);
  assert.match(r.err, /A\.IX/);
  assert.match(r.err, /B\.IX/);
});

test('impl não encontrado', async () => {
  const r = await run(impl, ['INada', '--root', indexed()]);
  assert.equal(r.code, 1);
});

test('sem índice', async () => {
  for (const [m, a] of [[route, ['GET', '/x']], [impl, ['IX']]]) {
    const r = await run(m, [...a, '--root', tmp()]);
    assert.equal(r.code, 1);
    assert.match(r.err, /rode aidevkit index/);
  }
});
