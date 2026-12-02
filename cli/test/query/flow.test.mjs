// T021: deviakit flow (graphify path sobre o grafo mesclado + anotação pelo boundaries.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFlow, main } from '../../src/flow.mjs';
import { mergeBoundaries } from '../../src/index/merge.mjs';
import { buildMergedGraph } from '../../src/index/graph-merge.mjs';
import { graphifyVersion } from '../../../plugins/deviakit-core/hooks/lib/graphify.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const GFX = path.resolve(FIX, '..', '..', '..', '..', 'plugins', 'deviakit-core', 'hooks', 'fixtures', 'graphify');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const recorded = (f) => fs.readFileSync(path.join(FIX, 'graphify', f), 'utf8');

function indexed() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-flow-'));
  const b = mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]);
  const { merged } = buildMergedGraph({ graph: load('graph.json'), boundaries: b, sourceGraph: 'graphify-out/graph.json' });
  fs.mkdirSync(path.join(root, '.deviakit'));
  fs.writeFileSync(path.join(root, '.deviakit', 'boundaries.json'), JSON.stringify(b));
  fs.writeFileSync(path.join(root, '.deviakit', 'graph.merged.json'), JSON.stringify(merged));
  return root;
}

function fakeRun(result) {
  const calls = [];
  const run = async (cmd, args) => { calls.push([cmd, args]); return typeof result === 'function' ? result(args) : result; };
  return { run, calls };
}

async function cli(args, run) {
  const out = [];
  const err = [];
  const code = await main(args, { run, write: (s) => out.push(s), writeErr: (s) => err.push(s) });
  return { code, out: out.join(''), err: err.join('') };
}

test('aceite §8.1 flow', async () => {
  const root = indexed();
  const f = fakeRun({ code: 0, stdout: recorded('path-post-handler.txt'), stderr: '' });
  const r = await runFlow({ root, from: 'ReceiveController.Post', to: 'ConvertedHandler.Handle', run: f.run });
  assert.equal(r.status, 'ok');
  const kinds = r.hops.map((h) => h.kind);
  assert.ok(kinds.includes('di_binds'));
  assert.equal(kinds.filter((k) => k === 'publishes').length, 1);
  assert.equal(kinds.filter((k) => k === 'consumes').length, 1);
  assert.equal(r.hops.find((h) => h.kind === 'di_binds').lifetime, 'Scoped');
  assert.deepEqual(f.calls[0][1], ['path', 'ReceiveController.Post()', 'ConvertedHandler.Handle()', '--graph', path.join(root, '.deviakit', 'graph.merged.json')]);
});

test('saída humana', async () => {
  const f = fakeRun({ code: 0, stdout: recorded('path-post-handler.txt'), stderr: '' });
  const r = await cli(['ReceiveController.Post', 'ConvertedHandler.Handle', '--root', indexed()], f.run);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.trim().split('\n').length <= 25);
  assert.match(r.out, /di_binds \(Scoped\)/);
  assert.match(r.out, /^ReceiveController\.Post → ConvertedHandler\.Handle \(4 saltos\)/);
});

test('--json', async () => {
  const f = fakeRun({ code: 0, stdout: recorded('path-post-handler.txt'), stderr: '' });
  const r = await cli(['ReceiveController.Post', 'ConvertedHandler.Handle', '--root', indexed(), '--json'], f.run);
  const j = JSON.parse(r.out);
  assert.equal(j.from, 'ReceiveController.Post()');
  assert.equal(j.to, 'ConvertedHandler.Handle()');
  assert.deepEqual(Object.keys(j.hops[0]).sort(), ['confidence', 'from', 'kind', 'relation', 'to']);
});

test('confiança guess marcada', async () => {
  const root = indexed();
  const b = JSON.parse(fs.readFileSync(path.join(root, '.deviakit', 'boundaries.json'), 'utf8'));
  b.edges.find((e) => e.from.endsWith('#sendReceive')).meta.confidence = 'guess';
  fs.writeFileSync(path.join(root, '.deviakit', 'boundaries.json'), JSON.stringify(b));
  const f = fakeRun({ code: 0, stdout: recorded('path-client-handler.txt'), stderr: '' });
  const r = await cli(['sendReceive', 'ReceiveController.Post', '--root', root], f.run);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\(guess\)/);
});

test('ambíguo', async () => {
  const f = fakeRun({ code: 0, stdout: '', stderr: '' });
  const r = await cli(['ProcessFile', 'X', '--root', indexed()], f.run);
  assert.equal(r.code, 2);
  assert.match(r.err, /IFileProcessor\.ProcessFile\(\)/);
  assert.equal(f.calls.length, 0);
});

test('sem caminho', async () => {
  const f = fakeRun({ code: 0, stdout: fs.readFileSync(path.join(GFX, 'path-none.txt'), 'utf8'), stderr: '' });
  const r = await cli(['ReceiveController.Post', 'sendReceive', '--root', indexed()], f.run);
  assert.equal(r.code, 1);
  assert.match(r.err, /sem caminho dirigido/);
});

test('graphify ausente', async () => {
  const f = fakeRun({ notFound: true });
  const r = await cli(['ReceiveController.Post', 'ConvertedHandler.Handle', '--root', indexed()], f.run);
  assert.equal(r.code, 1);
  assert.match(r.err, /graphify ausente/);
});

test('sem destino: expansão até a 1ª fronteira', async () => {
  const f = fakeRun({ code: 0, stdout: '', stderr: '' });
  const r = await cli(['ReceiveController.Post', '--root', indexed()], f.run);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /msg FileConverted/);
  assert.equal(f.calls.length, 0);
});

test('sem índice', async () => {
  const r = await cli(['A', 'B', '--root', fs.mkdtempSync(path.join(os.tmpdir(), 'dk-flow-'))], fakeRun({}).run);
  assert.equal(r.code, 1);
  assert.match(r.err, /deviakit index/);
});

const realVersion = await graphifyVersion();
test('real: aceite com graphify', { skip: realVersion ? false : 'graphify ausente' }, async () => {
  const r = await runFlow({ root: indexed(), from: 'ReceiveController.Post', to: 'ConvertedHandler.Handle' });
  assert.equal(r.status, 'ok');
  const kinds = r.hops.map((h) => h.kind);
  for (const k of ['di_binds', 'publishes', 'consumes']) assert.ok(kinds.includes(k), k);
});
