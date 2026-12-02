import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run, id, order } from '../../src/init/steps/suggest.mjs';
import { effectRunner, fakeKit, makeProject, treeHash } from './helpers.mjs';

const ctxOf = (o = {}) => ({ root: o.root ?? makeProject(), kitRoot: o.kit ?? fakeKit(), runner: effectRunner({}), suggestions: o.suggestions ?? [], flags: { dryRun: o.dryRun ?? false } });
const texts = (out) => out.map((o) => o.target);

test('metadados', () => { assert.equal(id, 'suggest'); assert.equal(order, 80); });

test('sempre sugere context-bootstrap e /dk-dossier, todos ok', async () => {
  const out = await run(ctxOf());
  assert.ok(out.every((o) => o.level === 'ok'));
  assert.ok(texts(out).some((t) => t.includes('context-bootstrap') && t.includes('preparar projeto para IA')));
  assert.ok(texts(out).some((t) => t.includes('/dk-dossier')));
});

test('architecture-rules só se o diretório existe no kit', async () => {
  const kit = fakeKit();
  assert.ok(!texts(await run(ctxOf({ kit }))).some((t) => t.includes('architecture-rules')));
  const dir = path.join(kit, 'plugins', 'deviakit-core', 'skills', 'architecture-rules');
  fs.mkdirSync(dir, { recursive: true });
  assert.ok(texts(await run(ctxOf({ kit }))).some((t) => t.includes('architecture-rules')));
  fs.rmSync(dir, { recursive: true });
  assert.ok(!texts(await run(ctxOf({ kit }))).some((t) => t.includes('architecture-rules')));
});

test('ctx.suggestions vem depois, na ordem, sem duplicar', async () => {
  const out = texts(await run(ctxOf({ suggestions: ['b', 'a', 'b'] })));
  assert.deepEqual(out.slice(-2), ['b', 'a']);
  assert.equal(out.filter((t) => t === 'b').length, 1);
  assert.ok(out.findIndex((t) => t.includes('context-bootstrap')) < out.indexOf('b'));
});

test('zero chamadas ao runner e dry-run não muda nada', async () => {
  const root = makeProject();
  const h = treeHash(root);
  const ctx = ctxOf({ root, dryRun: true });
  await run(ctx);
  assert.deepEqual(ctx.runner.calls, []);
  assert.equal(treeHash(root), h);
});
