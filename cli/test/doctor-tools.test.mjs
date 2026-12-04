import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from './helpers/fake-runner.mjs';
import { toolPins } from './helpers/tool-pins.mjs';
import { runChecks } from '../src/doctor/checks.mjs';
import { main, formatText } from '../src/doctor.mjs';
import { mcpHandshake } from '../src/lib/mcp-handshake.mjs';
import { loadManifest } from '../src/lib/manifest.mjs';

const KIT = fileURLToPath(new URL('../../', import.meta.url));
const CORE_DIR = path.join(KIT, 'plugins', 'aidevkit-core');
const manifest = loadManifest(KIT);
const PINS = toolPins({ include: ['codex', 'specify', 'markitdown', 'ast-grep'] });
const DSN = 'postgres://acme:s3cr3t@h/db';
const DOTNET = 'aidevkit-dotnet@aidevkit';
const DB = 'aidevkit-db@aidevkit';
const OFFICIAL_C7 = 'context7@claude-plugins-official';

const tmp = (t, prefix = 'dk-dtools-') => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const write = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
const okAll = async () => ({ ok: true });

// Máquina "pós-install" com o core habilitado; `extra` acrescenta plugins ({id, enabled, installPath}).
function machine(t, { tools = {}, extra = [], corePath = CORE_DIR } = {}) {
  const versions = { ...PINS, ...tools };
  const plugins = [
    ...manifest.plugins.filter((p) => p.default && !p.enableWhen)
      .map((p) => (p.id.startsWith('aidevkit-core') ? { id: p.id, enabled: true, installPath: corePath } : { id: p.id, enabled: true })),
    ...extra,
  ];
  return fakeRunner({
    ...Object.fromEntries(Object.entries(versions).filter(([, v]) => v).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
    claude: (args) => {
      const k = args.join(' ');
      if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
      if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify([{ name: 'openai-codex' }, { name: 'aidevkit' }]) };
      if (k === 'plugin list --json') return { stdout: JSON.stringify(plugins) };
      return {};
    },
  });
}

async function check(t, { env = {}, nodeVersion, handshake = okAll, httpHandshake = okAll, claudeJson, ...mach } = {}) {
  const home = tmp(t, 'dk-dthome-');
  if (claudeJson) write(path.join(home, '.claude.json'), JSON.stringify(claudeJson));
  const checks = await runChecks({
    runner: machine(t, mach), env, home, manifest, os: 'linux', cwd: home, handshake, httpHandshake, nodeVersion,
  });
  const by = (id) => checks.find((c) => c.id === id);
  return { checks, by, home };
}

function pluginDir(t, mcp) {
  const d = tmp(t, 'dk-dtplug-');
  write(path.join(d, '.mcp.json'), JSON.stringify(mcp));
  return d;
}

test('specify velho', async (t) => {
  const { by } = await check(t, { tools: { specify: '1.4.1.dev0' } });
  const c = by('tool:specify');
  assert.equal(c.status, 'warn');
  assert.ok(c.message.includes('1.4.1.dev0 < 1.4.3'), c.message);
  assert.ok(c.fix.includes('@v1.4.3'), c.fix);
});

test('ferramentas ausentes', async (t) => {
  const { by } = await check(t, { tools: { specify: null, markitdown: null, 'ast-grep': null } });
  for (const name of ['specify', 'markitdown', 'ast-grep']) {
    const c = by(`tool:${name}`);
    assert.equal(c.status, 'warn', name);
    assert.ok(c.message.includes('ausente (opcional)'), c.message);
    assert.equal(c.fix, manifest.tools.find((x) => x.name === name).install.any);
  }
});

test('ferramentas ok', async (t) => {
  const { by } = await check(t);
  for (const name of ['specify', 'markitdown', 'ast-grep']) assert.equal(by(`tool:${name}`).status, 'ok', name);
});

test('subst com default (handshake real)', async (t) => {
  const script = path.join(tmp(t), 'srv.mjs');
  write(script, [
    "process.stdin.on('data', () => {",
    "  if (process.env.X !== 'fallback') process.exit(3);",
    "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'Acme' } } }) + String.fromCharCode(10));",
    '});',
  ].join(String.fromCharCode(10)));
  const core = pluginDir(t, { mcpServers: { acme: { command: 'node', args: [script], env: { X: '${NOPE_X:-fallback}' } } } });
  const { by } = await check(t, { corePath: core, handshake: mcpHandshake });
  assert.equal(by('mcp:core').status, 'ok', by('mcp:core').message);
});

test('npx usa timeout lento e vira warn; node usa 5000 e vira fail', async (t) => {
  const seen = [];
  const handshake = async (command, args, env, opts) => { seen.push([command, opts.timeoutMs]); return { ok: false, timedOut: true, error: 'sem resposta' }; };
  const npx = pluginDir(t, { mcpServers: { srv: { command: 'npx', args: ['-y', 'acme@1.0.0'] } } });
  const a = await check(t, { corePath: npx, handshake });
  assert.deepEqual(seen, [['npx', 30000]]);
  assert.equal(a.by('mcp:core').status, 'warn');

  seen.length = 0;
  const local = pluginDir(t, { mcpServers: { srv: { command: 'node', args: ['x.mjs'] } } });
  const b = await check(t, { corePath: local, handshake });
  assert.deepEqual(seen, [['node', 5000]]);
  assert.equal(b.by('mcp:core').status, 'fail');
});

test('http offline vira warn; plugin ausente não gera linha', async (t) => {
  const dotnet = pluginDir(t, { mcpServers: { 'microsoft-learn': { type: 'http', url: 'https://learn.example/api/mcp' } } });
  const urls = [];
  const httpHandshake = async (url) => { urls.push(url); return { ok: false, error: 'ECONNREFUSED' }; };
  const on = await check(t, { httpHandshake, extra: [{ id: DOTNET, enabled: true, installPath: dotnet }] });
  assert.equal(on.by('mcp:aidevkit-dotnet').status, 'warn');
  assert.deepEqual(urls, ['https://learn.example/api/mcp']);
  const off = await check(t, { httpHandshake });
  assert.equal(off.by('mcp:aidevkit-dotnet'), undefined);
});

test('db sem DSN: warn sem handshake; com DSN: handshake com a env; sem vazamento', async (t) => {
  const db = pluginDir(t, { mcpServers: { dbhub: { command: 'npx', args: ['-y', 'acme-db@2.1.0'], env: { AIDEVKIT_DB_DSN: '${AIDEVKIT_DB_DSN}' } } } });
  const calls = [];
  const handshake = async (command, args, env) => { calls.push({ command, env }); return { ok: true }; };
  const extra = [{ id: DB, enabled: true, installPath: db }];

  const without = await check(t, { handshake, extra });
  assert.equal(without.by('mcp:aidevkit-db').status, 'warn');
  assert.ok(!calls.some((c) => c.env.AIDEVKIT_DB_DSN !== undefined));

  calls.length = 0;
  const withDsn = await check(t, { handshake, extra, env: { AIDEVKIT_DB_DSN: DSN } });
  assert.equal(withDsn.by('mcp:aidevkit-db').status, 'ok');
  assert.equal(calls.find((c) => c.command === 'npx').env.AIDEVKIT_DB_DSN, DSN);
  for (const c of [...without.checks, ...withDsn.checks]) assert.ok(!`${c.message} ${c.fix ?? ''}`.includes('s3cr3t'), c.id);
});

test('prereq node', async (t) => {
  const db = pluginDir(t, { mcpServers: {} });
  const extra = [{ id: DB, enabled: true, installPath: db }];
  const old = await check(t, { nodeVersion: '22.4.0', extra });
  assert.equal(old.by('plugin-prereq:aidevkit-db').status, 'warn');
  assert.ok(old.by('plugin-prereq:aidevkit-db').message.includes('22.5'));
  const fine = await check(t, { nodeVersion: '22.12.0', extra });
  assert.equal(fine.by('plugin-prereq:aidevkit-db').status, 'ok');
  const none = await check(t, { nodeVersion: '22.4.0' });
  assert.equal(none.by('plugin-prereq:aidevkit-db'), undefined);
});

test('dup context7', async (t) => {
  const official = await check(t, { extra: [{ id: OFFICIAL_C7, enabled: true }] });
  assert.equal(official.by('dup-mcp:context7').status, 'warn');
  const user = await check(t, { claudeJson: { mcpServers: { context7: { command: 'npx' } } } });
  assert.equal(user.by('dup-mcp:context7').status, 'warn');
  const none = await check(t);
  assert.equal(none.by('dup-mcp:context7').status, 'ok');
});

test('env condicional', async (t) => {
  const db = pluginDir(t, { mcpServers: {} });
  const off = await check(t);
  assert.equal(off.by('env:AIDEVKIT_DB_DSN'), undefined);
  const on = await check(t, { extra: [{ id: DB, enabled: true, installPath: db }] });
  assert.equal(on.by('env:AIDEVKIT_DB_DSN').status, 'warn');
  assert.equal(off.by('env:CONTEXT7_API_KEY').status, 'warn');
});

test('json sem segredo e <= 40 linhas com tudo habilitado', async (t) => {
  const dotnet = pluginDir(t, { mcpServers: { 'microsoft-learn': { type: 'http', url: 'https://learn.example/api/mcp' } } });
  const db = pluginDir(t, { mcpServers: { dbhub: { command: 'npx', args: ['-y', 'acme-db@2.1.0'], env: { AIDEVKIT_DB_DSN: '${AIDEVKIT_DB_DSN}' } } } });
  const home = tmp(t, 'dk-dthome-');
  const out = [];
  const runner = machine(t, { extra: [{ id: DOTNET, enabled: true, installPath: dotnet }, { id: DB, enabled: true, installPath: db }] });
  const handshake = async (command, args, env) => ({ ok: false, error: `falhou com ${env.AIDEVKIT_DB_DSN ?? '-'}` });
  await main(['--json', '--home', home], { out: (l) => out.push(l), err() {}, runner, env: { AIDEVKIT_DB_DSN: DSN }, os: 'linux', cwd: home, handshake, httpHandshake: okAll });
  const text = out.join('\n');
  assert.ok(!text.includes('s3cr3t'));
  const { checks } = JSON.parse(text);
  assert.ok(formatText(checks).length <= 40);
});
