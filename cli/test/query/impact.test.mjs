// T022: deviakit impact usa as mesmas funções do H8 (buildImpactBrief + formatImpactBrief).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/impact.mjs';
import { buildImpactBrief, formatImpactBrief } from '../../../plugins/deviakit-core/hooks/lib/impact-brief.mjs';
import { mergeBoundaries } from '../../src/index/merge.mjs';
import { buildMergedGraph } from '../../src/index/graph-merge.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const AFFECTED = fs.readFileSync(path.join(FIX, 'graphify', 'affected-processfile.txt'), 'utf8');
const run = async () => ({ code: 0, stdout: AFFECTED, stderr: '' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-imp-'));

function indexed() {
  const root = tmp();
  const b = mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]);
  fs.mkdirSync(path.join(root, '.deviakit'));
  fs.writeFileSync(path.join(root, '.deviakit', 'boundaries.json'), JSON.stringify(b));
  fs.writeFileSync(path.join(root, '.deviakit', 'graph.merged.json'), JSON.stringify(buildMergedGraph({ graph: load('graph.json'), boundaries: b }).merged));
  return root;
}

async function cli(args) {
  const out = [];
  const err = [];
  const now = 1_800_000_000_000;
  const code = await main(args, { run, now, write: (s) => out.push(s), writeErr: (s) => err.push(s) });
  return { code, out: out.join(''), err: err.join(''), now };
}

test('CLI: saída = formatImpactBrief do mesmo brief', async () => {
  const root = indexed();
  const r = await cli(['Acme.Receive/Services.cs', '--root', root]);
  assert.equal(r.code, 0, r.err);
  const expected = formatImpactBrief(await buildImpactBrief({ root, target: 'Acme.Receive/Services.cs', run, budgetMs: 5000, now: r.now }));
  assert.equal(r.out, expected + '\n');
  assert.match(r.out, /ReceiveController\.Post/);
  assert.ok(r.out.trim().split('\n').length <= 12);
});

test('CLI: símbolo', async () => {
  const r = await cli(['FileProcessor.ProcessFile', '--root', indexed()]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^IMPACT Services\.cs/);
});

test('CLI: --json', async () => {
  const r = await cli(['Acme.Receive/Services.cs', '--root', indexed(), '--json']);
  assert.equal(JSON.parse(r.out).target, 'Services.cs');
});

test('CLI: sem índice e não encontrado', async () => {
  assert.equal((await cli(['X.cs', '--root', tmp()])).code, 1);
  assert.equal((await cli(['Nada.cs', '--root', indexed()])).code, 1);
  assert.equal((await cli(['--root', indexed()])).code, 2);
});
