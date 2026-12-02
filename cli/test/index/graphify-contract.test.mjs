// T011: contrato com o graphify real (ADR 0001 "Aceite") + saídas gravadas usadas pelos testes com runner falso.
// Arquivo inteiro em skip sem `graphify` no PATH (CI não instala graphify — research D17).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { graphifyVersion, graphifyPath, graphifyAffected, defaultRun, graphifyCmd } from '../../../plugins/deviakit-core/hooks/lib/graphify.mjs';
import { buildMergedGraph } from '../../src/index/graph-merge.mjs';
import { mergeBoundaries } from '../../src/index/merge.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const GRAPH = path.join(FIX, 'graph.json');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const sha1 = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const norm = (s) => String(s).replace(/\r\n/g, '\n').trim();

const PIN = '0.9.65';
const version = await graphifyVersion();
const skip = version ? false : 'graphify ausente';

// Comandos que geraram cada saída gravada (o grafo é o mesclado da fixture).
export const RECORDED = {
  'path-client-handler.txt': ['path', 'sendReceive()', 'ReceiveController.Post()'],
  'affected-post.txt': ['affected', 'ReceiveController.Post()', '--depth', '2'],
  'path-post-handler.txt': ['path', 'ReceiveController.Post()', 'ConvertedHandler.Handle()'],
  'affected-processfile.txt': ['affected', 'FileProcessor.ProcessFile()', '--depth', '2'],
};

let tmp;
let originalSha;
before(() => {
  if (skip) return;
  originalSha = sha1(GRAPH);
  const { merged } = buildMergedGraph({
    graph: load('graph.json'),
    boundaries: mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]),
    sourceGraph: 'graphify-out/graph.json', sourceBuiltAt: null, boundariesSha1: 'fixture',
  });
  tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gfy-')), 'graph.merged.json');
  fs.writeFileSync(tmp, JSON.stringify(merged));
});

test('versão do graphify = pin', { skip }, () => {
  assert.equal(version, PIN, `graphify ${version} ≠ ${PIN}: atualize pin e fixtures gravadas (ADR 0001 item 7)`);
});

test('aceite ADR: path cliente→handler', { skip }, async () => {
  const r = await graphifyPath({ from: 'sendReceive()', to: 'ReceiveController.Post()', graph: tmp });
  assert.equal(r.status, 'ok');
  assert.equal(r.hops.length, 2);
  assert.equal(r.hops[0].to, 'POST /api/receive');
});

test('aceite ADR: affected handler', { skip }, async () => {
  const r = await graphifyAffected({ label: 'ReceiveController.Post()', graph: tmp, depth: 2 });
  const labels = r.nodes.map((n) => n.label);
  assert.ok(labels.includes('sendReceive()'), labels.join(', '));
  assert.ok(labels.includes('uploadAll()'), labels.join(', '));
});

test('cadeia DI + mensageria', { skip }, async () => {
  const r = await graphifyPath({ from: 'ReceiveController.Post()', to: 'ConvertedHandler.Handle()', graph: tmp });
  assert.equal(r.status, 'ok');
  const labels = r.hops.flatMap((h) => [h.from, h.to]);
  assert.ok(labels.includes('FileProcessor.ProcessFile()'));
  assert.ok(labels.includes('msg FileConverted'));
});

test('saídas gravadas = reais', { skip }, async () => {
  for (const [file, args] of Object.entries(RECORDED)) {
    const [cmd, ...rest] = args;
    const tail = cmd === 'affected' ? [rest[0], '--graph', tmp, ...rest.slice(1)] : [...rest, '--graph', tmp];
    const res = await defaultRun(graphifyCmd(), [cmd, ...tail], { timeoutMs: 20000 });
    assert.equal(norm(res.stdout), norm(fs.readFileSync(path.join(FIX, 'graphify', file), 'utf8')), file);
  }
});

test('aceite ADR: original intocado', { skip }, () => {
  assert.equal(sha1(GRAPH), originalSha);
});
