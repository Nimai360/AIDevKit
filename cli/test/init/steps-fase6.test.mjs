import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { main } from '../../src/init.mjs';
import { loadSteps } from '../../src/init/registry.mjs';
import { run as runSpeckit } from '../../src/init/steps/speckit.mjs';
import { run as runMcp } from '../../src/init/steps/mcp-hygiene.mjs';
import { run as runDb } from '../../src/init/steps/db-plugin.mjs';
import { loadManifest } from '../../src/lib/manifest.mjs';
import { effectRunner, fakeKit, makeProject, tmpDir, treeHash, write } from './helpers.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';

const HOME = tmpDir('acme-home-');
const KIT = fakeKit();
const manifest = loadManifest(KIT);
const settings = (root) => path.join(root, '.claude', 'settings.json');
const SPECIFY_INIT = (root) => ({ effect: () => write(path.join(root, '.specify', 'init-options.json'), '{}') });

async function runInit(root, { runner, argv = [] } = {}) {
  const out = []; const err = [];
  const code = await main([...argv, '--home', HOME], { out: (l) => out.push(l), err: (l) => err.push(l), cwd: root, runner, kitRoot: KIT, env: {}, os: 'linux' });
  return { code, out, err };
}

function ctxFor(root, { runner = fakeRunner({}), flags = {}, config } = {}) {
  return { root, runner, manifest, io: { os: 'linux' }, flags: { dryRun: false, home: HOME, ...flags }, suggestions: [], ...(config && { config }) };
}

test('registro: ordens 45/46/47/48 e sequência completa', async () => {
  const steps = await loadSteps();
  const byId = Object.fromEntries(steps.map((s) => [s.id, s.order]));
  assert.deepEqual([byId.speckit, byId['docs-ingest'], byId['mcp-hygiene'], byId['db-plugin']], [45, 46, 47, 48]);
  const ids = steps.map((s) => s.id).filter((i) => i !== 'index');
  assert.deepEqual(ids, ['stacks', 'plugins', 'serena', 'graphify', 'speckit', 'docs-ingest', 'mcp-hygiene', 'db-plugin', 'dotdir', 'gitignore', 'suggest']);
  assert.ok(steps.flags.includes('with-db'));
});

test('mapeamento do speckit: ausente=warn com comando, failed=fail, presente=ok', async () => {
  const root = makeProject();
  const [missing] = await runSpeckit(ctxFor(root));
  assert.equal(missing.level, 'warn');
  assert.match(missing.detail, /uv tool install specify-cli/);

  const [failed] = await runSpeckit(ctxFor(root, { runner: fakeRunner({ specify: { code: 1, stderr: 'boom' } }) }));
  assert.equal(failed.level, 'fail');

  write(path.join(root, '.specify', 'x'), '');
  const [present] = await runSpeckit(ctxFor(root));
  assert.equal(present.level, 'ok');
});

test('speckit instalado sugere a constitution', async () => {
  const root = makeProject();
  const ctx = ctxFor(root, { runner: effectRunner({ specify: SPECIFY_INIT(root) }) });
  const [o] = await runSpeckit(ctx);
  assert.equal(o.level, 'ok');
  assert.deepEqual(ctx.suggestions, ['rode /speckit-constitution']);
});

test('isolamento: specify que lança vira ✗ e os demais passos rodam', async () => {
  const root = makeProject({ files: { 'docs/Acme.docx': 'x' } });
  const runner = fakeRunner({ specify: () => { throw new Error('kaboom'); } });
  const { out } = await runInit(root, { runner });
  const text = out.join('\n');
  assert.match(text, /✗ speckit .*kaboom/);
  assert.match(text, /docs-ingest/);
  assert.match(text, /mcp-hygiene/);
});

test('dry-run: nada criado', async () => {
  const root = makeProject({ files: { 'docs/Acme.docx': 'x' } });
  const before = treeHash(root);
  const { code } = await runInit(root, { runner: fakeRunner({}), argv: ['--dry-run', '--with-db'] });
  assert.equal(code, 0);
  assert.equal(treeHash(root), before);
  assert.equal(fs.existsSync(path.join(root, '.specify')), false);
});

test('--with-db: habilita o plugin; sem a flag não muda nada', async () => {
  const root = makeProject();
  assert.deepEqual(await runDb(ctxFor(root)), []);
  assert.equal(fs.existsSync(settings(root)), false);

  const { code } = await runInit(root, { runner: fakeRunner({}), argv: ['--with-db'] });
  assert.equal(code, 0);
  assert.equal(JSON.parse(fs.readFileSync(settings(root), 'utf8')).enabledPlugins['deviakit-db@deviakit'], true);

  const [o] = await runDb(ctxFor(root, { flags: { withDb: true } }));
  assert.equal(o.level, 'ok');
  assert.equal(o.detail, 'inalterado');
});

test('flag desconhecida continua exit 2', async () => {
  const root = makeProject();
  const { code } = await runInit(root, { runner: fakeRunner({}), argv: ['--com-banco'] });
  assert.equal(code, 2);
});

test('idempotente: 2ª execução sem diff', async () => {
  const root = makeProject({ git: true, files: { '.claude/settings.json': '{\n  "model": "x"\n}\n' } });
  const mk = () => effectRunner({ specify: SPECIFY_INIT(root) });
  const runner = mk();
  const first = await runInit(root, { runner, argv: ['--with-db'] });
  assert.equal(first.code, 0, first.out.join('\n'));
  const h = treeHash(root);
  const second = await runInit(root, { runner, argv: ['--with-db'] });
  assert.equal(second.code, 0, second.out.join('\n'));
  assert.equal(treeHash(root), h);
  const text = second.out.join('\n');
  assert.match(text, /✓ speckit Spec Kit/);
  assert.match(text, /✓ mcp-hygiene/);
});

test('deny vazio e sem arquivo: não cria .claude/settings.json', async () => {
  const root = makeProject();
  const [o] = await runMcp(ctxFor(root, { config: { mcpHygiene: { deny: [] } } }));
  assert.equal(o.level, 'ok');
  assert.equal(fs.existsSync(settings(root)), false);
});

test('mcp-hygiene aplica deny do config do projeto', async () => {
  const root = makeProject({ files: { '.deviakit/config.json': JSON.stringify({ mcpHygiene: { deny: ['claude.ai Claude Docs'] } }) } });
  const [o] = await runMcp(ctxFor(root));
  assert.equal(o.level, 'ok');
  assert.deepEqual(JSON.parse(fs.readFileSync(settings(root), 'utf8')).deniedMcpServers, [{ serverName: 'claude.ai Claude Docs' }]);
});
