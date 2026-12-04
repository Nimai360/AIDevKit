import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyPlugins } from '../../src/install/plugins.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';

const manifest = {
  prereqs: { claudeCode: '>=2.1.278' },
  marketplaces: [
    { name: 'claude-plugins-official', source: 'builtin' },
    { name: 'openai-codex', source: 'github:openai/codex-plugin-cc' },
    { name: 'aidevkit', source: 'local:${KIT_ROOT}' },
  ],
  plugins: [
    { id: 'superpowers@claude-plugins-official', default: true },
    { id: 'codex@openai-codex', default: true },
    { id: 'aidevkit-core@aidevkit', default: true },
    { id: 'aidevkit-dotnet@aidevkit', default: false, enableWhen: 'stack:dotnet' },
    { id: 'aidevkit-db@aidevkit', default: false },
  ],
  retire: ['prompt-caching@ercan-ermis'],
};
const J = (v) => ({ stdout: JSON.stringify(v) });
const kitRoot = resolve('/acme/kit');
const mk = (id, enabled = true) => ({ id, version: '1.0.0', scope: 'user', enabled });
const base = (over = {}) => ({
  claude: { code: 0 },
  'claude --version': { stdout: '2.1.278 (Claude Code)' },
  'claude plugin marketplace list --json': J([{ name: 'claude-plugins-official' }]),
  'claude plugin list --json': J([]),
  ...over,
});
const home = () => mkdtempSync(join(tmpdir(), 'acme-home-'));
const opts = (h, o = {}) => ({ kitRoot, profile: 'full', env: {}, home: h, ...o });

test('claude ausente: 1 step falho, nenhum outro comando', async () => {
  const r = fakeRunner({});
  const out = await applyPlugins(manifest, r, opts(home()));
  assert.equal(out.steps.length, 1);
  assert.equal(out.steps[0].action, 'check-claude');
  assert.equal(out.steps[0].ok, false);
  assert.deepEqual(r.calls, ['claude --version']);
  assert.deepEqual(out.installed, []);
});

test('claude abaixo da versão mínima: step falho e para', async () => {
  const r = fakeRunner({ 'claude --version': { stdout: '2.0.1 (Claude Code)' } });
  const out = await applyPlugins(manifest, r, opts(home()));
  assert.equal(out.steps.length, 1);
  assert.equal(out.steps[0].ok, false);
  assert.equal(r.calls.length, 1);
});

test('full: adiciona marketplaces, instala defaults sem enableWhen, update de core', async () => {
  const r = fakeRunner(base());
  const out = await applyPlugins(manifest, r, opts(home()));
  assert.ok(r.calls.includes('claude plugin marketplace add openai/codex-plugin-cc --scope user'));
  assert.ok(r.calls.includes(`claude plugin marketplace add ${kitRoot} --scope user`));
  assert.ok(!r.calls.some((c) => c.includes('builtin')));
  assert.ok(r.calls.includes('claude plugin marketplace update aidevkit'));
  assert.deepEqual(out.marketplacesAdded, ['openai-codex', 'aidevkit']);
  assert.deepEqual(out.installed, ['superpowers@claude-plugins-official', 'codex@openai-codex', 'aidevkit-core@aidevkit']);
  assert.ok(r.calls.includes('claude plugin install codex@openai-codex --scope user --json'));
  assert.ok(!r.calls.some((c) => c.includes('aidevkit-dotnet') || c.includes('aidevkit-db')));
  assert.ok(r.calls.includes('claude plugin update aidevkit-core@aidevkit'));
});

test('minimal não instala codex nem outros', async () => {
  const r = fakeRunner(base());
  const out = await applyPlugins(manifest, r, opts(home(), { profile: 'minimal' }));
  assert.deepEqual(out.installed, ['superpowers@claude-plugins-official', 'aidevkit-core@aidevkit']);
  assert.ok(!r.calls.some((c) => c.includes('codex@openai-codex')));
});

test('idempotência: 2ª rodada só list/update, zero install/add', async () => {
  const r = fakeRunner(base({
    'claude plugin marketplace list --json': J([{ name: 'claude-plugins-official' }, { name: 'openai-codex' }, { name: 'aidevkit' }]),
    'claude plugin list --json': J(manifest.plugins.slice(0, 3).map((p) => mk(p.id))),
  }));
  const out = await applyPlugins(manifest, r, opts(home()));
  assert.ok(!r.calls.some((c) => /plugin install|marketplace add|enable|disable/.test(c)));
  assert.deepEqual(out.installed, []);
  assert.deepEqual(out.marketplacesAdded, []);
  assert.ok(r.calls.includes('claude plugin marketplace update aidevkit'));
  assert.ok(r.calls.includes('claude plugin update aidevkit-core@aidevkit'));
});

test('presente e desabilitado: enable', async () => {
  const r = fakeRunner(base({ 'claude plugin list --json': J([mk('superpowers@claude-plugins-official', false)]) }));
  const out = await applyPlugins(manifest, r, opts(home(), { profile: 'minimal' }));
  assert.ok(r.calls.includes('claude plugin enable superpowers@claude-plugins-official'));
  assert.ok(!out.installed.includes('superpowers@claude-plugins-official'));
});

test('install falha num plugin: step falho, demais continuam', async () => {
  const r = fakeRunner(base({ 'claude plugin install codex@openai-codex --scope user --json': { code: 1, stderr: 'boom' } }));
  const out = await applyPlugins(manifest, r, opts(home()));
  const s = out.steps.find((x) => x.action === 'plugin-install' && x.target === 'codex@openai-codex');
  assert.equal(s.ok, false);
  assert.deepEqual(out.installed, ['superpowers@claude-plugins-official', 'aidevkit-core@aidevkit']);
});

test('retire instalado e habilitado: disable', async () => {
  const r = fakeRunner(base({ 'claude plugin list --json': J([mk('prompt-caching@ercan-ermis')]) }));
  const out = await applyPlugins(manifest, r, opts(home(), { profile: 'minimal' }));
  assert.ok(r.calls.includes('claude plugin disable prompt-caching@ercan-ermis'));
  assert.deepEqual(out.retired, ['prompt-caching@ercan-ermis']);
});

test('retire já desabilitado: nada', async () => {
  const r = fakeRunner(base({ 'claude plugin list --json': J([mk('prompt-caching@ercan-ermis', false)]) }));
  const out = await applyPlugins(manifest, r, opts(home(), { profile: 'minimal' }));
  assert.ok(!r.calls.some((c) => c.includes('disable')));
  assert.deepEqual(out.retired, []);
});

test('plugin list malformado: step falho "saída inesperada", sem installs', async () => {
  const r = fakeRunner(base({ 'claude plugin list --json': { stdout: 'not json' } }));
  const out = await applyPlugins(manifest, r, opts(home(), { profile: 'minimal' }));
  const bad = out.steps.find((s) => s.ok === false && /saída/.test(s.detail));
  assert.match(bad.detail, /saída inesperada de claude plugin list/);
  assert.ok(!r.calls.some((c) => c.includes('plugin install')));
});

test('marketplace list malformado: pula adds, continua nos plugins', async () => {
  const r = fakeRunner(base({ 'claude plugin marketplace list --json': { stdout: '<<<' } }));
  const out = await applyPlugins(manifest, r, opts(home(), { profile: 'minimal' }));
  assert.ok(out.steps.some((s) => s.ok === false && /saída inesperada de claude plugin marketplace list/.test(s.detail)));
  assert.ok(!r.calls.some((c) => c.includes('marketplace add')));
  assert.ok(r.calls.includes('claude plugin install superpowers@claude-plugins-official --scope user --json'));
});

test('timeout de 120000 ms nas chamadas claude', async () => {
  const seen = [];
  const r = fakeRunner(base());
  const orig = r.run.bind(r);
  r.run = (c, a, o) => { seen.push(o?.timeoutMs); return orig(c, a, o); };
  await applyPlugins(manifest, r, opts(home()));
  assert.ok(seen.length > 0 && seen.every((t) => t === 120000));
});

test('nenhuma chamada contém -y/--yes/--accept-command', async () => {
  const r = fakeRunner(base({ 'claude plugin list --json': J([mk('prompt-caching@ercan-ermis')]) }));
  await applyPlugins(manifest, r, opts(home()));
  assert.ok(r.calls.length > 5);
  for (const c of r.calls) assert.ok(!/(^| )(-y|--yes|--accept-command)( |$)/.test(c), c);
});

test('dryRun: só leituras; escritas ok:null', async () => {
  const r = fakeRunner(base({ 'claude plugin list --json': J([mk('prompt-caching@ercan-ermis')]) }));
  const out = await applyPlugins(manifest, r, opts(home(), { dryRun: true }));
  assert.ok(r.calls.every((c) => /^claude (--version|plugin list --json|plugin marketplace list --json)$/.test(c)), r.calls.join('|'));
  const w = out.steps.filter((s) => /add|install|update|disable|remove/.test(s.action));
  assert.ok(w.length > 0 && w.every((s) => s.ok === null));
  assert.deepEqual(out.installed, []);
  assert.deepEqual(out.retired, []);
});

const withBridge = (h) => writeFileSync(join(h, '.claude.json'), JSON.stringify({ mcpServers: { 'llm-bridge': { env: { GEMINI_API_KEY: 'SECRET-VALUE' } } } }));

test('D10: llm-bridge + GEMINI_API_KEY no env: remove', async () => {
  const h = home(); withBridge(h);
  const r = fakeRunner(base());
  const out = await applyPlugins(manifest, r, opts(h, { env: { GEMINI_API_KEY: 'x' } }));
  assert.ok(r.calls.includes('claude mcp remove llm-bridge --scope user'));
  assert.deepEqual(out.mcpRemoved, ['llm-bridge']);
  rmSync(h, { recursive: true, force: true });
});

test('D10: llm-bridge sem GEMINI_API_KEY: mcp-keep com aviso, sem vazar valor', async () => {
  const h = home(); withBridge(h);
  const r = fakeRunner(base());
  const out = await applyPlugins(manifest, r, opts(h));
  const s = out.steps.find((x) => x.action === 'mcp-keep');
  assert.equal(s.ok, true);
  assert.equal(s.warn, true);
  assert.equal(s.detail, 'defina GEMINI_API_KEY e rode aidevkit sync');
  assert.ok(!r.calls.some((c) => c.includes('mcp remove')));
  assert.deepEqual(out.mcpRemoved, []);
  assert.ok(!JSON.stringify(out).includes('SECRET-VALUE'));
  rmSync(h, { recursive: true, force: true });
});

test('sem llm-bridge em ~/.claude.json: nenhum step mcp', async () => {
  const r = fakeRunner(base());
  const out = await applyPlugins(manifest, r, opts(home(), { env: { GEMINI_API_KEY: 'x' } }));
  assert.ok(!out.steps.some((s) => s.action.startsWith('mcp-')));
});

test('kitRoot com espaço: arg intacto e, pelo nome, 2ª rodada não re-adiciona', async () => {
  const spaced = resolve('/acme/my kit');
  const r1 = fakeRunner(base());
  await applyPlugins(manifest, r1, { ...opts(home()), kitRoot: spaced });
  assert.ok(r1.calls.includes(`claude plugin marketplace add ${spaced} --scope user`));
  const seen = [];
  const r2 = fakeRunner(base({ 'claude plugin marketplace list --json': J([{ name: 'aidevkit', source: 'directory' }, { name: 'openai-codex' }]) }));
  const orig = r2.run.bind(r2);
  r2.run = (c, a, o) => { seen.push(a); return orig(c, a, o); };
  const out = await applyPlugins(manifest, r2, { ...opts(home()), kitRoot: spaced });
  assert.ok(!r2.calls.some((c) => c.includes('marketplace add')));
  assert.deepEqual(out.marketplacesAdded, []);
});

test('falha de list vira step action list', async () => {
  const r = fakeRunner(base({ 'claude plugin list --json': { stdout: 'x' } }));
  const out = await applyPlugins(manifest, r, opts(home(), { profile: 'minimal' }));
  const s = out.steps.find((x) => x.action === 'list');
  assert.equal(s.target, 'claude plugin list');
  assert.equal(s.ok, false);
});
