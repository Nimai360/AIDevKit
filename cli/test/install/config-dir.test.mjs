// Fase 9 (US1/US2): install/sync em conta explícita (--config-dir / CLAUDE_CONFIG_DIR). Fixtures só "Acme".
// HOME sempre temporário; CLAUDE_CONFIG_DIR só entra por io.env controlado pelo teste.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { toolPins } from '../helpers/tool-pins.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { main as install, parseFlags } from '../../src/install.mjs';
import { main as sync } from '../../src/sync.mjs';

const TOOLS = toolPins({ include: ['codex'] });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk cd '));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function mkAccount(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.credentials.json'), '{}');
  return dir;
}

function seedClaudeJson(file, mcp = true) {
  fs.writeFileSync(file, JSON.stringify({ numStartups: 3, ...(mcp ? { mcpServers: { 'llm-bridge': { command: 'node' } } } : {}), other: 1 }, null, 2) + '\n');
}

function runner() {
  const installed = new Set();
  const markets = [];
  const table = {
    node: { stdout: 'v22.13.0' },
    git: { stdout: 'git version 2.45.0' },
    python: { stdout: 'Python 3.12.0' },
    ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
  };
  table.claude = (args) => {
    const k = args.join(' ');
    if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
    if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(markets.map((name) => ({ name }))) };
    if (args[1] === 'marketplace' && args[2] === 'add') markets.push(args[3].includes('codex') ? 'openai-codex' : args[3].includes('claude-plugins-official') ? 'claude-plugins-official' : 'aidevkit');
    if (k === 'plugin list --json') return { stdout: JSON.stringify([...installed].map((id) => ({ id, enabled: true }))) };
    if (args[0] === 'plugin' && args[1] === 'install') installed.add(args[2]);
    return {};
  };
  return fakeRunner(table);
}

// Só as chamadas do passo de plugins (antes do doctor pós-install, que recebe a conta na T014).
function installCalls(r) {
  const all = claudeCalls(r);
  const second = all.findIndex((c, i) => i > 0 && c.key === 'claude --version');
  return second < 0 ? all : all.slice(0, second);
}

// Chamadas `claude` com o que importa do env: { cmd, args, configDir, hasKey }.
function claudeCalls(r) {
  return r.calls.map((key, i) => {
    const opts = r.callOpts[i] ?? {};
    const [cmd, ...args] = key.split(' ');
    return { cmd, args, key, configDir: opts.env?.CLAUDE_CONFIG_DIR ?? null, hasKey: 'CLAUDE_CONFIG_DIR' in (opts.env ?? {}) };
  }).filter((c) => c.cmd === 'claude');
}

function go(fn, argv, { env = {}, r = runner(), home } = {}) {
  const out = []; const err = [];
  const io = { out: (l) => out.push(l), err: (l) => err.push(l), runner: r, env: { ...env }, now: () => new Date(), ...(home ? { home } : {}) };
  return fn(argv, io).then((code) => ({ code, out, err, all: [...out, ...err].join('\n'), r }));
}

test('parseFlags: --config-dir repetível e --home marca homeExplicit', () => {
  const spec = { bool: [], value: ['home'], multi: ['config-dir'] };
  const f = parseFlags(['--config-dir', 'A', '--config-dir', 'B'], spec);
  assert.deepEqual(f.configDirs, ['A', 'B']);
  assert.equal(f.homeExplicit, false);
  const g = parseFlags(['--home', 'H'], spec);
  assert.equal(g.homeExplicit, true);
  assert.equal(g.home, 'H');
  assert.deepEqual(g.configDirs, []);
  assert.throws(() => parseFlags(['--config-dir'], spec), /exige valor/);
});

test('US1/AC1: install --config-dir grava só na conta; <home>/.claude e .claude.json intactos', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  seedClaudeJson(path.join(home, '.claude.json'));
  const before = sha(path.join(home, '.claude.json'));
  const r = await go(install, ['--home', home, '--config-dir', acme]);
  for (const rel of ['CLAUDE.md', 'settings.json', 'output-styles', 'statusline', path.join('rules', 'aidevkit'), path.join('aidevkit', 'install-state.json')]) {
    assert.ok(fs.existsSync(path.join(acme, rel)), `${rel} em ${r.all}`);
  }
  assert.ok(fs.readdirSync(path.join(acme, 'backups')).some((n) => n.startsWith('aidevkit-')));
  assert.equal(fs.existsSync(path.join(home, '.claude')), false);
  assert.equal(sha(path.join(home, '.claude.json')), before);
});

test('US1/AC2: CLAUDE_CONFIG_DIR no env (sem --home/--config-dir) → mesma conta', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  await go(install, [], { env: { CLAUDE_CONFIG_DIR: acme }, home });
  assert.ok(fs.existsSync(path.join(acme, 'settings.json')));
  assert.ok(fs.existsSync(path.join(acme, 'aidevkit', 'install-state.json')));
  assert.equal(fs.existsSync(path.join(home, '.claude')), false);
});

test('US1/AC3: flag vence env', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  const other = mkAccount(path.join(home, '.claude-other'));
  await go(install, ['--config-dir', acme], { env: { CLAUDE_CONFIG_DIR: other }, home });
  assert.ok(fs.existsSync(path.join(acme, 'settings.json')));
  assert.equal(fs.existsSync(path.join(other, 'settings.json')), false);
});

test('US1/AC6: --home explícito anula CLAUDE_CONFIG_DIR do env', async () => {
  const home = tmp();
  const other = mkAccount(path.join(tmp(), '.claude-real'));
  await go(install, ['--home', home], { env: { CLAUDE_CONFIG_DIR: other } });
  assert.ok(fs.existsSync(path.join(home, '.claude', 'settings.json')));
  assert.equal(fs.existsSync(path.join(other, 'settings.json')), false);
});

test('US1/AC5 (SC-002): chamadas claude levam a conta; na padrão, sem a chave', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  const r1 = await go(install, ['--home', home, '--config-dir', acme]);
  const calls = installCalls(r1.r);
  assert.ok(calls.length >= 3);
  for (const c of calls) assert.ok(c.configDir && same(c.configDir, acme), c.key);

  const home2 = tmp();
  const r2 = await go(install, ['--home', home2], { env: { CLAUDE_CONFIG_DIR: 'ignorado' } });
  const calls2 = installCalls(r2.r);
  assert.ok(calls2.length >= 3);
  for (const c of calls2) assert.equal(c.hasKey, false, c.key);
});

test('US1/AC7 (FR-004): --config-dir inexistente ou pasta base → exit 1, nada criado', async () => {
  const home = tmp();
  const missing = path.join(home, '.claude-nao-existe');
  const a = await go(install, ['--home', home, '--config-dir', missing]);
  assert.equal(a.code, 1);
  assert.match(a.all, /não parece pasta de config do Claude Code/);
  assert.equal(fs.existsSync(missing), false);

  const base = path.join(home, '.claude-shared');
  fs.mkdirSync(path.join(base, 'projects'), { recursive: true });
  fs.writeFileSync(path.join(base, 'settings.json'), '{}\n');
  const b = await go(install, ['--home', home, '--config-dir', base]);
  assert.equal(b.code, 1);
  assert.match(b.all, /não parece pasta de config do Claude Code/);
  assert.deepEqual(fs.readdirSync(base).sort(), ['projects', 'settings.json']);
});

test('US2/AC1-2: .claude.json só em <home> e conta explícita sem .claude.json → backup no-file; llm-bridge não roda', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  seedClaudeJson(path.join(home, '.claude.json'));
  const r = await go(install, ['--home', home, '--config-dir', acme], { env: { GEMINI_API_KEY: 'acme-chave' } });
  const bdir = fs.readdirSync(path.join(acme, 'backups')).find((n) => n.startsWith('aidevkit-'));
  const man = JSON.parse(fs.readFileSync(path.join(acme, 'backups', bdir, 'manifest.json'), 'utf8'));
  assert.equal(man.mcpServers, 'no-file');
  assert.ok(!claudeCalls(r.r).some((c) => c.key.startsWith('claude mcp remove')));
});

test('US2/AC3: <dir>/.claude.json com llm-bridge e GEMINI_API_KEY → mcp remove com env da conta', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  seedClaudeJson(path.join(acme, '.claude.json'));
  const r = await go(install, ['--home', home, '--config-dir', acme], { env: { GEMINI_API_KEY: 'acme-chave' } });
  const rm = claudeCalls(r.r).find((c) => c.key === 'claude mcp remove llm-bridge --scope user');
  assert.ok(rm, r.all);
  assert.ok(same(rm.configDir, acme));
});

test('US2/AC4: <dir>/.claude.json inválido → aborta sem efeito colateral', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  fs.writeFileSync(path.join(acme, '.claude.json'), '{nope');
  const r = await go(install, ['--home', home, '--config-dir', acme]);
  assert.equal(r.code, 1);
  assert.equal(fs.existsSync(path.join(acme, 'backups')), false);
  assert.equal(fs.existsSync(path.join(acme, 'aidevkit')), false);
  assert.equal(fs.existsSync(path.join(acme, 'settings.json')), false);
});

test('sync --config-dir usa o install-state.json da conta', async () => {
  const home = tmp();
  const acme = mkAccount(path.join(home, '.claude-acme'));
  const none = await go(sync, ['--home', home, '--config-dir', acme]);
  assert.equal(none.code, 1);
  assert.match(none.all, /sem install-state\.json/);

  await go(install, ['--home', home, '--config-dir', acme]);
  const r = await go(sync, ['--home', home, '--config-dir', acme]);
  assert.ok(fs.existsSync(path.join(acme, 'aidevkit', 'sync-state.json')), r.all);
  for (const c of claudeCalls(r.r)) assert.ok(c.configDir && same(c.configDir, acme), c.key);
  assert.equal(fs.existsSync(path.join(home, '.claude')), false);
});
