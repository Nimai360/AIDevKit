// Fase 9 (US4): uninstall de uma conta não quebra a outra quando compartilham settings.json, rules/ e plugins.
// Fixtures só "Acme"; HOME temporário; env controlado pelo teste.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { toolPins } from '../helpers/tool-pins.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { main as install } from '../../src/install.mjs';
import { main as uninstall } from '../../src/uninstall.mjs';

const FIXTURE = fileURLToPath(new URL('../fixtures/settings/settings.crlf.json', import.meta.url));
const TOOLS = toolPins({ include: ['codex'] });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk ushared '));
const norm = (p) => path.resolve(p).toLowerCase();
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

class NoLink extends Error {}
function link(target, file, type) {
  try {
    fs.symlinkSync(target, file, process.platform === 'win32' && type === 'dir' ? 'junction' : type);
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') throw new NoLink(e.code);
    throw e;
  }
}

function hashTree(p) {
  const h = crypto.createHash('sha256');
  const walk = (dir, rel) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { h.update(`D:${r}\n`); walk(path.join(dir, e.name), r); } else h.update(`F:${r}\n`).update(fs.readFileSync(path.join(dir, e.name)));
    }
  };
  walk(p, '');
  return h.digest('hex');
}

// base com settings.json, rules/ e plugins/; as contas linkam settings.json e rules (e plugins, se pedido).
function fixture({ linkPlugins = false } = {}) {
  const home = tmp();
  const base = path.join(home, '.claude-shared');
  fs.mkdirSync(path.join(base, 'rules'), { recursive: true });
  fs.mkdirSync(path.join(base, 'plugins'), { recursive: true });
  fs.copyFileSync(FIXTURE, path.join(base, 'settings.json'));
  fs.writeFileSync(path.join(base, 'rules', 'acme.md'), '# regra Acme\n');
  const mk = (name) => {
    const dir = path.join(home, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.credentials.json'), '{}');
    link(path.join(base, 'settings.json'), path.join(dir, 'settings.json'), 'file');
    link(path.join(base, 'rules'), path.join(dir, 'rules'), 'dir');
    if (linkPlugins) link(path.join(base, 'plugins'), path.join(dir, 'plugins'), 'dir');
    else fs.mkdirSync(path.join(dir, 'plugins'));
    return dir;
  };
  return { home, base, A: mk('.claude-acme'), B: mk('.claude-acme-alt'), orig: { settings: sha(path.join(base, 'settings.json')), rules: hashTree(path.join(base, 'rules')) } };
}

// sharedPlugins: todas as contas veem o mesmo conjunto de plugins/marketplaces (raiz de plugins comum).
function runner({ sharedPlugins = false } = {}) {
  const groups = new Map();
  const of = (opts) => {
    const k = sharedPlugins ? 'all' : norm(opts.env?.CLAUDE_CONFIG_DIR ?? 'default');
    if (!groups.has(k)) groups.set(k, { installed: new Set(), markets: [] });
    return groups.get(k);
  };
  const table = {
    node: { stdout: 'v22.13.0' },
    git: { stdout: 'git version 2.45.0' },
    python: { stdout: 'Python 3.12.0' },
    ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
  };
  table.claude = (args, opts) => {
    const s = of(opts);
    const k = args.join(' ');
    if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
    if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(s.markets.map((name) => ({ name }))) };
    if (args[1] === 'marketplace' && args[2] === 'add') s.markets.push(args[3].includes('codex') ? 'openai-codex' : args[3].includes('claude-plugins-official') ? 'claude-plugins-official' : 'aidevkit');
    if (k === 'plugin list --json') return { stdout: JSON.stringify([...s.installed].map((id) => ({ id, enabled: true }))) };
    if (args[0] === 'plugin' && args[1] === 'install') s.installed.add(args[2]);
    return {};
  };
  return fakeRunner(table);
}

async function go(fn, argv, { r = runner(), env = {} } = {}) {
  const out = []; const err = [];
  const io = { out: (l) => out.push(l), err: (l) => err.push(l), runner: r, env: { ...env }, now: () => new Date() };
  const code = await fn(argv, io);
  return { code, out, all: [...out, ...err].join('\n'), r };
}

const withLinks = (name, body) => test(name, async (t) => {
  try { await body(t); } catch (e) { if (e instanceof NoLink) return t.skip(`sem permissão para criar link (${e.message})`); throw e; }
});

const installBoth = (f, opts) => go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B], opts);
const uninst = (f, dirs, opts) => go(uninstall, ['--home', f.home, ...dirs.flatMap((d) => ['--config-dir', d])], opts);
const destructive = (r) => r.calls.filter((c) => /^claude (plugin uninstall|plugin marketplace remove|plugin enable)/.test(c));

withLinks('US4/AC1 (SC-004): uninstall de A mantém settings.json e rules/aidevkit da base; avisa o par', async () => {
  const f = fixture();
  await installBoth(f);
  const post = { settings: sha(path.join(f.base, 'settings.json')), rules: hashTree(path.join(f.base, 'rules')) };
  assert.notEqual(post.settings, f.orig.settings);
  const u = await uninst(f, [f.A]);
  assert.equal(u.code, 0, u.all);
  assert.equal(sha(path.join(f.base, 'settings.json')), post.settings);
  assert.equal(hashTree(path.join(f.base, 'rules')), post.rules);
  assert.match(u.all, /⚠ shared settings\.json — compartilhado com ~[\\/]\.claude-acme-alt/);
  assert.match(u.all, /⚠ shared rules\/aidevkit — compartilhado com ~[\\/]\.claude-acme-alt/);
  // itens próprios de A (não linkados) voltam ao original
  assert.equal(fs.existsSync(path.join(f.A, 'CLAUDE.md')), false);
  assert.equal(fs.existsSync(path.join(f.A, 'output-styles')), false);
  assert.equal(fs.existsSync(path.join(f.A, 'aidevkit', 'install-state.json')), false);
  assert.ok(fs.existsSync(path.join(f.B, 'aidevkit', 'install-state.json')));
});

withLinks('US4/AC2: depois uninstall de B → settings.json da base igual ao de antes do 1º install', async () => {
  const f = fixture();
  await installBoth(f);
  await uninst(f, [f.A]);
  const u = await uninst(f, [f.B]);
  assert.equal(u.code, 0, u.all);
  assert.equal(sha(path.join(f.base, 'settings.json')), f.orig.settings);
  assert.equal(hashTree(path.join(f.base, 'rules')), f.orig.rules);
  assert.equal(fs.existsSync(path.join(f.base, 'rules', 'aidevkit')), false);
});

withLinks('US4/AC3: uninstall A + B numa chamada = mesmo resultado final', async () => {
  const f = fixture();
  await installBoth(f);
  const u = await uninst(f, [f.A, f.B]);
  assert.equal(u.code, 0, u.all);
  assert.equal(sha(path.join(f.base, 'settings.json')), f.orig.settings);
  assert.equal(hashTree(path.join(f.base, 'rules')), f.orig.rules);
  for (const d of [f.A, f.B]) assert.equal(fs.existsSync(path.join(d, 'aidevkit', 'install-state.json')), false);
});

withLinks('US4/AC4: par sem install-state.json é ignorado (restaura normal)', async () => {
  const f = fixture();
  await installBoth(f);
  fs.rmSync(path.join(f.B, 'aidevkit', 'install-state.json'));
  const u = await uninst(f, [f.A]);
  assert.equal(u.code, 0, u.all);
  assert.doesNotMatch(u.all, /⚠ shared/);
  assert.equal(sha(path.join(f.base, 'settings.json')), f.orig.settings);
});

for (const mode of ['link', 'env']) {
  withLinks(`US4/AC5 (FR-012a): raiz de plugins comum (${mode}) → uninstall de A não chama claude; ids passam para B`, async () => {
    const f = fixture({ linkPlugins: mode === 'link' });
    const env = mode === 'env' ? { CLAUDE_CODE_PLUGIN_CACHE_DIR: path.join(f.base, 'plugins') } : {};
    await installBoth(f, { r: runner({ sharedPlugins: true }), env });
    const stateB0 = JSON.parse(fs.readFileSync(path.join(f.B, 'aidevkit', 'install-state.json'), 'utf8'));
    assert.deepEqual(stateB0.pluginsInstalled, [], 'B não instalou nada: a raiz é comum');

    const ra = runner({ sharedPlugins: true });
    const ua = await uninst(f, [f.A], { r: ra, env });
    assert.equal(ua.code, 0, ua.all);
    assert.deepEqual(destructive(ra), []);
    const stateB = JSON.parse(fs.readFileSync(path.join(f.B, 'aidevkit', 'install-state.json'), 'utf8'));
    assert.ok(stateB.pluginsInstalled.includes('aidevkit-core@aidevkit'), JSON.stringify(stateB.pluginsInstalled));
    assert.ok(stateB.marketplacesAdded.includes('aidevkit'));

    const rb = runner({ sharedPlugins: true });
    const ub = await uninst(f, [f.B], { r: rb, env });
    assert.equal(ub.code, 0, ub.all);
    const idx = rb.calls.indexOf('claude plugin uninstall aidevkit-core@aidevkit --scope user');
    assert.ok(idx >= 0, ub.all);
    assert.equal(norm(rb.callOpts[idx].env.CLAUDE_CONFIG_DIR), norm(f.B));
    assert.ok(rb.calls.includes('claude plugin marketplace remove aidevkit'));
  });
}
