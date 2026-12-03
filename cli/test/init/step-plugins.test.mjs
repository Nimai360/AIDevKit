import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run, id, order } from '../../src/init/steps/plugins.mjs';
import { effectRunner, fakeKit, makeProject, treeHash, write } from './helpers.mjs';

const ADAPTERS = ['deviakit-dotnet', 'deviakit-ts'];
const ctxOf = (root, { stacks = ['dotnet', 'ts'], runner = effectRunner({ claude: { code: 0 } }), kit = fakeKit({ adapters: ADAPTERS }), dryRun = false } = {}) =>
  ({ root, stacks, runner, kitRoot: kit, flags: { dryRun } });
const settings = (root) => path.join(root, '.claude', 'settings.json');

test('metadados do passo', () => { assert.equal(id, 'plugins'); assert.equal(order, 20); });

test('stacks [dotnet,ts], nada habilitado: instala na ordem com cwd = root', async () => {
  const root = makeProject();
  const ctx = ctxOf(root);
  const out = await run(ctx);
  assert.deepEqual(ctx.runner.calls, [
    'claude plugin install deviakit-dotnet@deviakit --scope project',
    'claude plugin install deviakit-ts@deviakit --scope project',
  ]);
  assert.ok(ctx.runner.callOpts.every((o) => o.cwd === root));
  assert.deepEqual(out.map((o) => o.level), ['ok', 'ok']);
});

test('já habilitado: zero chamadas, ok inalterado, arquivo byte-idêntico', async () => {
  const root = makeProject();
  const body = JSON.stringify({ enabledPlugins: { 'deviakit-dotnet@deviakit': true, 'deviakit-ts@deviakit': true } }, null, 2) + '\n';
  write(settings(root), body);
  const ctx = ctxOf(root);
  const out = await run(ctx);
  assert.deepEqual(ctx.runner.calls, []);
  assert.ok(out.every((o) => o.level === 'ok' && o.detail === 'inalterado'));
  assert.equal(fs.readFileSync(settings(root), 'utf8'), body);
});

test('adapter inexistente no kit: warn, zero chamadas, sem settings.json', async () => {
  const root = makeProject();
  const ctx = ctxOf(root, { kit: fakeKit({ adapters: [] }) });
  const out = await run(ctx);
  assert.ok(out.every((o) => o.level === 'warn' && o.detail.includes('ainda não disponível')));
  assert.deepEqual(ctx.runner.calls, []);
  assert.ok(!fs.existsSync(settings(root)));
});

test('claude ausente: grava enabledPlugins preservando permissions, CRLF e indent 4', async () => {
  const root = makeProject();
  const original = '{\r\n    "permissions": {\r\n        "defaultMode": "plan"\r\n    }\r\n}\r\n';
  write(settings(root), original);
  const ctx = ctxOf(root, { stacks: ['ts'], runner: effectRunner({}) });
  const out = await run(ctx);
  assert.equal(out[0].level, 'warn');
  assert.match(out[0].detail, /claude plugin install/);
  const text = fs.readFileSync(settings(root), 'utf8');
  assert.equal(text, '{\r\n    "permissions": {\r\n        "defaultMode": "plan"\r\n    },\r\n    "enabledPlugins": {\r\n        "deviakit-ts@deviakit": true\r\n    }\r\n}\r\n');
});

test('claude falha: fail com stderr', async () => {
  const root = makeProject();
  const out = await run(ctxOf(root, { stacks: ['ts'], runner: effectRunner({ claude: { code: 1, stderr: 'boom' } }) }));
  assert.equal(out[0].level, 'fail');
  assert.match(out[0].detail, /boom/);
});

test('dry-run: nada chamado, arquivo intocado, warn dry-run', async () => {
  const root = makeProject({ files: { '.claude/settings.json': '{"a":1}\n' } });
  const before = treeHash(root);
  const ctx = ctxOf(root, { dryRun: true });
  const out = await run(ctx);
  assert.deepEqual(ctx.runner.calls, []);
  assert.ok(out.every((o) => o.level === 'warn' && o.detail === 'dry-run'));
  assert.equal(treeHash(root), before);
});

test('stacks [] e plugin sem enableWhen nunca tocado; stack ts só instala deviakit-ts', async () => {
  const root = makeProject();
  const empty = ctxOf(root, { stacks: [] });
  assert.deepEqual(await run(empty), []);
  assert.deepEqual(empty.runner.calls, []);
  const ts = ctxOf(root, { stacks: ['ts'] });
  await run(ts);
  assert.deepEqual(ts.runner.calls, ['claude plugin install deviakit-ts@deviakit --scope project']);
  assert.ok(!ts.runner.calls.some((c) => c.includes('deviakit-db')));
});

test('settings.json inválido: fail e bytes inalterados', async () => {
  const root = makeProject({ files: { '.claude/settings.json': '{nope' } });
  const out = await run(ctxOf(root, { stacks: ['ts'] }));
  assert.equal(out[0].level, 'fail');
  assert.equal(fs.readFileSync(settings(root), 'utf8'), '{nope');
});

// Achado da revisão do Codex: settings.json não-objeto seria convertido e perderia o conteúdo (caminho claude ausente).
for (const [nome, raw] of [['array', '[1, 2]\n'], ['enabledPlugins array', '{ "enabledPlugins": ["x"] }\n']]) {
  test(`settings.json ${nome}: falha sem reescrever o arquivo`, async () => {
    const root = makeProject();
    write(settings(root), raw);
    const out = await run(ctxOf(root, { runner: effectRunner({ claude: { notFound: true } }) }));
    assert.deepEqual(out.map((o) => o.level), ['fail', 'fail']);
    assert.equal(fs.readFileSync(settings(root), 'utf8'), raw);
  });
}

test('childEnv da conta vai no env do claude plugin install', async () => {
  const root = makeProject();
  const childEnv = { CLAUDE_CONFIG_DIR: path.join(root, 'acct') };
  const ctx = { ...ctxOf(root, { stacks: ['ts'] }), childEnv };
  await run(ctx);
  assert.deepEqual(ctx.runner.callOpts[0].env, childEnv);
});
