import { toolPins } from '../helpers/tool-pins.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { main as install } from '../../src/install.mjs';
import { main as sync } from '../../src/sync.mjs';
import { main as uninstall } from '../../src/uninstall.mjs';

const KIT = fileURLToPath(new URL('../../../', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/settings/settings.crlf.json', import.meta.url));
const TOOLS = toolPins({ include: ['codex'] });

function mkHome({ settings = true, skill = true, claudeMd = true, claudeJson = true } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk e2e '));
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  if (settings) fs.copyFileSync(FIXTURE, path.join(claude, 'settings.json'));
  if (claudeMd) fs.copyFileSync(path.join(KIT, 'home', 'CLAUDE.md'), path.join(claude, 'CLAUDE.md'));
  if (skill) {
    fs.mkdirSync(path.join(claude, 'skills', 'codex-collaboration'), { recursive: true });
    fs.writeFileSync(path.join(claude, 'skills', 'codex-collaboration', 'SKILL.md'), '# Acme skill\n');
  }
  if (claudeJson) {
    fs.writeFileSync(path.join(home, '.claude.json'),
      JSON.stringify({ numStartups: 3, mcpServers: { 'llm-bridge': { command: 'node' } }, other: 1 }, null, 2) + '\n');
  }
  return home;
}

function runner({ claude = true } = {}) {
  const installed = new Set();
  const markets = [];
  const table = {
    node: { stdout: 'v22.13.0' },
    git: { stdout: 'git version 2.45.0' },
    python: { stdout: 'Python 3.12.0' },
    ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
  };
  if (claude) {
    table.claude = (args) => {
      const k = args.join(' ');
      if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
      if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(markets.map((name) => ({ name }))) };
      if (args[1] === 'marketplace' && args[2] === 'add') markets.push(args[3].includes('codex') ? 'openai-codex' : args[3].includes('claude-plugins-official') ? 'claude-plugins-official' : 'aidevkit');
      if (k === 'plugin list --json') return { stdout: JSON.stringify([...installed].map((id) => ({ id, enabled: true, installPath: path.join(KIT, 'plugins', 'aidevkit-core') }))) };
      if (args[0] === 'plugin' && args[1] === 'install') installed.add(args[2]);
      return {};
    };
  }
  return fakeRunner(table);
}

function collect() {
  const out = []; const err = [];
  return { out, err, io: (r, env = {}) => ({ out: (l) => out.push(l), err: (l) => err.push(l), runner: r, env, now: () => new Date() }), all: () => [...out, ...err].join('\n') };
}

function hashTree(home) {
  const claude = path.join(home, '.claude');
  const h = crypto.createHash('sha256');
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && (e.name === 'backups' || e.name === 'aidevkit')) continue;
      if (e.isDirectory()) { h.update(`D:${r}\n`); walk(path.join(dir, e.name), r); }
      else h.update(`F:${r}\n`).update(fs.readFileSync(path.join(dir, e.name)));
    }
  };
  walk(claude, '');
  const cj = path.join(home, '.claude.json');
  if (fs.existsSync(cj)) h.update(fs.readFileSync(cj));
  return h.digest('hex');
}

const run = async (fn, args, home, r = runner(), env = {}) => {
  const c = collect();
  const code = await fn([...args, '--home', home], c.io(r, env));
  return { code, c };
};

test('install 2x -> settings.json byte-identico entre execucoes', async () => {
  const home = mkHome();
  const sf = path.join(home, '.claude', 'settings.json');
  const a = await run(install, [], home);
  assert.equal(a.code, 0, a.c.all());
  const b1 = fs.readFileSync(sf);
  const b = await run(install, [], home);
  assert.equal(b.code, 0, b.c.all());
  assert.ok(b1.equals(fs.readFileSync(sf)));
  assert.ok(b1.includes('\r\n'), 'preserva CRLF');
  assert.ok(!b1.includes('guard-grep-serena.js'), 'hooks legados removidos');
  const st = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'aidevkit', 'install-state.json'), 'utf8'));
  assert.equal(st.backups.length, 2);
  assert.equal(st.backupDir, st.backups[0]);
  assert.ok(st.pluginsInstalled.includes('aidevkit-core@aidevkit'));
});

test('install -> install -> uninstall -> arvore identica a original', async () => {
  const home = mkHome();
  const before = hashTree(home);
  await run(install, [], home);
  assert.notEqual(hashTree(home), before);
  await run(install, [], home);
  const u = await run(uninstall, [], home);
  assert.equal(u.code, 0, u.c.all());
  assert.equal(hashTree(home), before);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'skills', 'codex-collaboration', 'SKILL.md')));
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'aidevkit', 'install-state.json')));
});

test('uninstall chama claude para o que o kit instalou', async () => {
  const home = mkHome();
  await run(install, [], home);
  const r = runner();
  await run(uninstall, [], home, r);
  assert.ok(r.calls.includes('claude plugin uninstall aidevkit-core@aidevkit --scope user'));
  assert.ok(r.calls.includes('claude plugin marketplace remove aidevkit'));
});

test('--dry-run nao altera byte nem cria backups', async () => {
  const home = mkHome();
  const before = hashTree(home);
  const r = await run(install, ['--dry-run'], home);
  assert.equal(r.code, 0, r.c.all());
  assert.equal(hashTree(home), before);
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'backups')));
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'aidevkit')));
});

test('settings.json invalido -> exit 1 e nenhum backup', async () => {
  const home = mkHome({ settings: false });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{ nope');
  const r = await run(install, [], home);
  assert.equal(r.code, 1);
  assert.match(r.c.all(), /inválido/);
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'backups')));
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'RTK.md')));
});

test('uninstall sem estado -> exit 1, nada muda', async () => {
  const home = mkHome();
  const before = hashTree(home);
  const r = await run(uninstall, [], home);
  assert.equal(r.code, 1);
  assert.equal(hashTree(home), before);
});

test('claude ausente -> home e settings aplicados, exit 1, relatorio cita claude', async () => {
  const home = mkHome();
  const r = await run(install, [], home, runner({ claude: false }));
  assert.equal(r.code, 1);
  assert.match(r.c.all(), /✗ check-claude claude/);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'RTK.md')));
  assert.match(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'), /_aidevkit/);
});

test('CLAUDE.md divergente -> conflito, arquivo intacto, exit 1', async () => {
  const home = mkHome();
  const f = path.join(home, '.claude', 'CLAUDE.md');
  fs.writeFileSync(f, '# meu claude\n');
  const r = await run(install, [], home);
  assert.equal(r.code, 1);
  assert.match(r.c.all(), /✗ conflict CLAUDE.md/);
  assert.equal(fs.readFileSync(f, 'utf8'), '# meu claude\n');
});

test('saida nunca contem valor de env var', async () => {
  const home = mkHome();
  const env = { GEMINI_API_KEY: 'sekret-123' };
  const a = await run(install, [], home, runner(), env);
  const b = await run(sync, [], home, runner(), env);
  const c = await run(uninstall, [], home, runner(), env);
  for (const x of [a, b, c]) assert.ok(!x.c.all().includes('sekret-123'));
  const d = await run(install, [], mkHome(), runner(), {});
  assert.match(d.c.all(), /GEMINI_API_KEY/);
  assert.match(d.c.all(), /setx|export/);
});

test('sync: sem mudanca nao cria backup novo; com mudanca cria', async () => {
  const home = mkHome();
  await run(install, [], home);
  const n = () => fs.readdirSync(path.join(home, '.claude', 'backups')).length;
  const before = n();
  const s1 = await run(sync, [], home);
  assert.equal(s1.code, 0, s1.c.all());
  assert.equal(n(), before);
  fs.rmSync(path.join(home, '.claude', 'RTK.md'));
  fs.rmSync(path.join(home, '.claude', 'aidevkit', 'sync-state.json'));
  const s2 = await run(sync, [], home);
  assert.equal(s2.code, 0, s2.c.all());
  assert.equal(n(), before + 1);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'RTK.md')));
});

test('tool ausente com --skip-deps vira aviso; flag invalida -> exit 2', async () => {
  const home = mkHome();
  const r = runner();
  const orig = r.run.bind(r);
  r.run = (cmd, args, o) => (cmd === 'rtk' ? Promise.resolve({ code: null, stdout: '', stderr: '', notFound: true }) : orig(cmd, args, o));
  const a = await run(install, ['--skip-deps'], home, r);
  assert.equal(a.code, 0, a.c.all());
  assert.match(a.c.all(), /⚠ tool rtk/);
  const b = await run(install, ['--bogus'], home);
  assert.equal(b.code, 2);
});

test('uninstall sem estado mas com backups -> exit 1, nada muda, lista backups', async () => {
  const home = mkHome();
  await run(install, [], home);
  fs.rmSync(path.join(home, '.claude', 'aidevkit', 'install-state.json'));
  const before = hashTree(home);
  const r = await run(uninstall, [], home);
  assert.equal(r.code, 1);
  assert.match(r.c.all(), /aidevkit-\d{8}-\d{6}/);
  assert.equal(hashTree(home), before);
});

test('uninstall --backup explicito restaura; fora de backups -> exit 2', async () => {
  const home = mkHome();
  const original = hashTree(home);
  await run(install, [], home);
  const root = path.join(home, '.claude', 'backups');
  const dir = path.join(root, fs.readdirSync(root)[0]);
  fs.rmSync(path.join(home, '.claude', 'aidevkit', 'install-state.json'));
  const bad = await run(uninstall, ['--backup', os.tmpdir()], home);
  assert.equal(bad.code, 2);
  const ok = await run(uninstall, ['--backup', dir], home);
  assert.equal(ok.code, 0, ok.c.all());
  assert.equal(hashTree(home), original);
});

test('uninstall ignora backupDir fora de backups/', async () => {
  const home = mkHome();
  await run(install, [], home);
  const sf = path.join(home, '.claude', 'aidevkit', 'install-state.json');
  const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
  st.backupDir = os.tmpdir();
  fs.writeFileSync(sf, JSON.stringify(st));
  const before = hashTree(home);
  const r = await run(uninstall, [], home);
  assert.equal(r.code, 1);
  assert.equal(hashTree(home), before);
});

test('runner lanca apos backup -> state.backupDir gravado', async () => {
  const home = mkHome();
  const r = runner();
  const orig = r.run.bind(r);
  let n = 0;
  r.run = (cmd, args, o) => (cmd === 'rtk' ? Promise.reject(new Error('boom')) : (n++, orig(cmd, args, o)));
  const a = await run(install, [], home, r);
  assert.equal(a.code, 1);
  const st = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'aidevkit', 'install-state.json'), 'utf8'));
  assert.ok(st.backupDir);
});

test('uninstall com restore.failed mantem install-state.json', async () => {
  const home = mkHome();
  await run(install, [], home);
  // skill recriada no destino: restore não sobrescreve -> failed
  fs.mkdirSync(path.join(home, '.claude', 'skills', 'codex-collaboration'), { recursive: true });
  const r = await run(uninstall, [], home);
  assert.equal(r.code, 1);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'aidevkit', 'install-state.json')));
});

test('dry-run com conflito -> exit 0', async () => {
  const home = mkHome();
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '# meu\n');
  const r = await run(install, ['--dry-run'], home);
  assert.equal(r.code, 0, r.c.all());
  assert.match(r.c.all(), /⚠ conflict CLAUDE.md/);
  const d = await run(install, ['--dry-run'], home, runner({ claude: false }));
  assert.equal(d.code, 0);
  assert.match(d.c.all(), /✗ check-claude/);
});

test('sync sem install-state -> exit 1 e nada escrito', async () => {
  const home = mkHome();
  const before = hashTree(home);
  const r = await run(sync, [], home);
  assert.equal(r.code, 1);
  assert.match(r.c.all(), /aidevkit install/);
  assert.equal(hashTree(home), before);
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'backups')));
});

test('stderr do claude com segredo nunca aparece na saida', async () => {
  const home = mkHome();
  const r = runner();
  const orig = r.run.bind(r);
  r.run = (cmd, args, o) => (cmd === 'claude' && args[0] === 'plugin' && args[1] === 'install'
    ? Promise.resolve({ code: 1, stdout: '', stderr: 'auth falhou token sekret-123', notFound: false })
    : orig(cmd, args, o));
  const a = await run(install, [], home, r, { GEMINI_API_KEY: 'sekret-123' });
  assert.equal(a.code, 1);
  assert.match(a.c.all(), /✗ plugin-install/);
  assert.ok(!a.c.all().includes('sekret-123'));
});

test('install com GEMINI_API_KEY (mcp remove) -> uninstall -> .claude.json byte-identico', async () => {
  const home = mkHome();
  const before = hashTree(home);
  const cj = path.join(home, '.claude.json');
  const original = fs.readFileSync(cj);
  const r = runner();
  const orig = r.run.bind(r);
  r.run = (cmd, args, o) => {
    if (cmd === 'claude' && args[0] === 'mcp' && args[1] === 'remove') {
      fs.writeFileSync(cj, JSON.stringify({ numStartups: 3, other: 1 }, null, 2) + '\n');
    }
    return orig(cmd, args, o);
  };
  const a = await run(install, [], home, r, { GEMINI_API_KEY: 'sekret-123' });
  assert.equal(a.code, 0, a.c.all());
  assert.ok(!fs.readFileSync(cj).equals(original));
  const u = await run(uninstall, [], home);
  assert.equal(u.code, 0, u.c.all());
  assert.ok(fs.readFileSync(cj).equals(original));
  assert.equal(hashTree(home), before);
});

test('.claude.json invalido -> exit 1 sem backup', async () => {
  const home = mkHome();
  fs.writeFileSync(path.join(home, '.claude.json'), '{ nope');
  const r = await run(install, [], home);
  assert.equal(r.code, 1);
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'backups')));
});

test('falha do doctor pós-install -> bloco "doctor:" impresso e exit 1', async () => {
  const home = mkHome();
  const r = runner();
  const orig = r.run.bind(r);
  // core "instalado" num caminho sem .mcp.json: só o doctor percebe.
  r.run = async (cmd, args, o) => {
    const res = await orig(cmd, args, o);
    if (cmd === 'claude' && args.join(' ') === 'plugin list --json') {
      res.stdout = JSON.stringify(JSON.parse(res.stdout).map((p) => ({ ...p, installPath: path.join(home, 'inexistente') })));
    }
    return res;
  };
  const a = await run(install, [], home, r);
  assert.equal(a.code, 1, a.c.all());
  assert.ok(a.c.out.includes('doctor:'));
  assert.ok(a.c.out.some((l) => /^\s+✗ mcp:core/.test(l)), a.c.all());
});

function symlinkOrSkip(t, target, link, type) {
  try {
    fs.symlinkSync(target, link, type);
    return true;
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') { t.skip('symlink não permitido'); return false; }
    throw e;
  }
}

test('settings.json symlink fora de ~/.claude -> install -> uninstall: link mantido e alvo byte-identico', async (t) => {
  const home = mkHome({ settings: false });
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dk e2e link '));
  const real = path.join(outside, 'settings.json');
  fs.copyFileSync(FIXTURE, real);
  const original = fs.readFileSync(real);
  const link = path.join(home, '.claude', 'settings.json');
  if (!symlinkOrSkip(t, real, link, 'file')) return;
  const a = await run(install, [], home);
  assert.equal(a.code, 0, a.c.all());
  assert.ok(!fs.readFileSync(real).equals(original), 'install escreve através do link');
  const u = await run(uninstall, [], home);
  assert.equal(u.code, 0, u.c.all());
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'link preservado');
  assert.ok(fs.readFileSync(real).equals(original), 'alvo byte-idêntico ao original');
});

test('uninstall com claude falhando -> exit 1, estado mantido; rerun conclui e remove estado', async () => {
  const home = mkHome();
  const original = hashTree(home);
  await run(install, [], home);
  const sf = path.join(home, '.claude', 'aidevkit', 'install-state.json');
  const bad = await run(uninstall, [], home, runner({ claude: false }));
  assert.equal(bad.code, 1, bad.c.all());
  assert.ok(fs.existsSync(sf), 'estado mantido para o rerun');
  assert.equal(hashTree(home), original, 'arquivos restaurados mesmo com claude falhando');
  const r = runner();
  const ok = await run(uninstall, [], home, r);
  assert.equal(ok.code, 0, ok.c.all());
  assert.ok(r.calls.includes('claude plugin uninstall aidevkit-core@aidevkit --scope user'));
  assert.ok(r.calls.includes('claude plugin marketplace remove aidevkit'));
  assert.ok(!fs.existsSync(sf));
  assert.equal(hashTree(home), original, 'rerun não refaz restore destrutivamente');
});

test('uninstall parcial: rerun só repete os passos do claude que falharam', async () => {
  const home = mkHome();
  await run(install, [], home);
  const r1 = runner();
  const orig = r1.run.bind(r1);
  r1.run = (cmd, args, o) => (cmd === 'claude' && args[1] === 'marketplace' && args[2] === 'remove'
    ? Promise.resolve({ code: 1, stdout: '', stderr: 'falhou', notFound: false })
    : orig(cmd, args, o));
  const a = await run(uninstall, [], home, r1);
  assert.equal(a.code, 1, a.c.all());
  const r2 = runner();
  const b = await run(uninstall, [], home, r2);
  assert.equal(b.code, 0, b.c.all());
  assert.ok(!r2.calls.some((c) => c.startsWith('claude plugin uninstall')), r2.calls.join('\n'));
  assert.ok(r2.calls.includes('claude plugin marketplace remove aidevkit'));
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'aidevkit', 'install-state.json')));
});

test('diff de conflito do CLAUDE.md nunca contem valor de env var', async () => {
  const home = mkHome();
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '# meu claude\nchave: sekret-123\n');
  const r = await run(install, [], home, runner(), { GEMINI_API_KEY: 'sekret-123' });
  assert.equal(r.code, 1);
  assert.match(r.c.all(), /✗ conflict CLAUDE.md/);
  assert.match(r.c.all(), /chave: \*\*\*/, 'diff impresso, com o valor mascarado');
  assert.ok(!r.c.all().includes('sekret-123'));
});

test('uninstall com manifest corrompido em backup posterior -> restaura e cita o arquivo', async () => {
  const home = mkHome();
  const original = hashTree(home);
  await run(install, [], home);
  await run(install, [], home);
  const st = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'aidevkit', 'install-state.json'), 'utf8'));
  const bad = path.join(st.backups[1], 'manifest.json');
  fs.writeFileSync(bad, '{ corrompido');
  const u = await run(uninstall, [], home);
  assert.equal(u.code, 0, u.c.all());
  assert.ok(u.c.all().includes(bad), u.c.all());
  assert.equal(hashTree(home), original);
});

test('uninstall imprime onde ficaram as edições pós-install (pre-restore)', async () => {
  const home = mkHome();
  await run(install, [], home);
  fs.appendFileSync(path.join(home, '.claude', 'RTK.md'), '\nedição pós-install\n');
  const u = await run(uninstall, [], home);
  assert.equal(u.code, 0, u.c.all());
  const m = /pre-restore (.+pre-restore-\d{8}-\d{6}(?:-\d+)?)/.exec(u.c.all());
  assert.ok(m, u.c.all());
  assert.match(fs.readFileSync(path.join(m[1], 'files', 'RTK.md'), 'utf8'), /edição pós-install/);
});

test('aidevkit-core não instalado -> aviso explícito de guards/skills inativos', async () => {
  const CORE_WARN = /⚠ core aidevkit-core@aidevkit — .*inativ/;
  const a = await run(install, [], mkHome(), runner({ claude: false }));
  assert.equal(a.code, 1);
  assert.match(a.c.all(), CORE_WARN);
  const r = runner();
  const orig = r.run.bind(r);
  r.run = (cmd, args, o) => (cmd === 'claude' && args[1] === 'install' && args[2] === 'aidevkit-core@aidevkit'
    ? Promise.resolve({ code: 1, stdout: '', stderr: 'falhou', notFound: false })
    : orig(cmd, args, o));
  const b = await run(install, [], mkHome(), r);
  assert.match(b.c.all(), CORE_WARN);
  const ok = await run(install, [], mkHome());
  assert.equal(ok.code, 0, ok.c.all());
  assert.doesNotMatch(ok.c.all(), CORE_WARN);
});

// Achado no Windows Sandbox: uv recém-instalado não estava no PATH do processo, então `uv tool install serena` dava notFound.
test('install: ferramenta recém-instalada entra no PATH e a seguinte (uv -> serena) instala no mesmo run', async () => {
  const home = mkHome();
  const env = { PATH: '/usr/bin' };
  const bin = `${home}/.local/bin`;
  let serena = false;
  const r = runner();
  const base = r.run.bind(r);
  const absent = { code: null, notFound: true };
  r.run = async (cmd, args = [], opts) => {
    const onPath = env.PATH.endsWith(bin) || env.PATH.includes(`${bin}:`);
    if (cmd === 'sh' && args.join(' ').includes('astral.sh/uv')) return { code: 0, stdout: '', stderr: '', notFound: false };
    if (cmd === 'uv') {
      if (!onPath) return { stdout: '', stderr: '', ...absent };
      if (args[0] === 'tool') serena = true;
      return { code: 0, stdout: `uv ${TOOLS.uv}`, stderr: '', notFound: false };
    }
    if (cmd === 'serena') return serena ? { code: 0, stdout: `serena ${TOOLS.serena}`, stderr: '', notFound: false } : { stdout: '', stderr: '', ...absent };
    return base(cmd, args, opts);
  };
  const c = collect();
  const code = await install(['--yes', '--home', home], { ...c.io(r, env), os: 'linux' });
  assert.equal(code, 0, c.all());
  assert.ok(serena, 'serena instalada via uv no mesmo install');
  assert.ok(env.PATH.includes(bin));
});

// Achado no Windows Sandbox: uv via winget não põe %USERPROFILE%\.local\bin no PATH; serena/graphify instalavam
// mas o doctor (e qualquer shell novo) não os achava. O postInstall do uv (`uv tool update-shell`) grava no registro.
test('install (win): roda o postInstall do uv e recarrega o PATH antes do doctor', async () => {
  const home = mkHome();
  const bin = path.join(home, '.local', 'bin');
  const env = { PATH: 'C:/Windows' };
  const userPath = ['C:/Tools/uv'];
  let uv = false;
  let serena = false;
  let updateShell = 0;
  const r = runner();
  const base = r.run.bind(r);
  const absent = { code: null, stdout: '', stderr: '', notFound: true };
  const okr = (stdout = '') => ({ code: 0, stdout, stderr: '', notFound: false });
  const has = (p) => env.PATH.split(';').includes(p);
  r.run = async (cmd, args = [], opts) => {
    if (cmd === 'reg') {
      const val = args[1].startsWith('HKCU') ? userPath.join(';') : 'C:/Windows';
      return okr(`\r\n${args[1]}\r\n    Path    REG_EXPAND_SZ    ${val}\r\n`);
    }
    if (cmd === 'winget' && args.includes('astral-sh.uv')) { uv = true; return okr(); }
    if (cmd === 'uv') {
      if (!uv || !has('C:/Tools/uv')) return absent;
      if (args.join(' ') === 'tool update-shell') { updateShell++; userPath.push(bin); return okr(); }
      if (args[0] === 'tool') { serena = true; return okr(); }
      return okr(`uv ${TOOLS.uv}`);
    }
    if (cmd === 'serena') return serena && has(bin) ? okr(`serena ${TOOLS.serena}`) : absent;
    return base(cmd, args, opts);
  };
  const c = collect();
  const code = await install(['--yes', '--home', home], { ...c.io(r, env), os: 'win32' });
  assert.equal(code, 0, c.all());
  assert.equal(updateShell, 1);
  assert.ok(has(bin), env.PATH);
});

test('rules via link: install -> uninstall remove rules/aidevkit e preservam link e regras do usuario', async (t) => {
  const home = mkHome();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dk e2e rules '));
  fs.writeFileSync(path.join(outside, 'user.md'), 'Acme\n');
  const link = path.join(home, '.claude', 'rules');
  if (!symlinkOrSkip(t, outside, link, 'junction')) return;
  const a = await run(install, [], home);
  assert.equal(a.code, 0, a.c.all());
  assert.ok(fs.existsSync(path.join(outside, 'aidevkit', 'review-focus.md')));
  const u = await run(uninstall, [], home);
  assert.equal(u.code, 0, u.c.all());
  assert.equal(fs.existsSync(path.join(outside, 'aidevkit')), false);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(outside, 'user.md'), 'utf8'), 'Acme\n');
});

test('install cria rules/aidevkit e uninstall remove', async () => {
  const home = mkHome();
  const rules = path.join(home, '.claude', 'rules');
  assert.equal(fs.existsSync(rules), false);
  const a = await run(install, [], home);
  assert.equal(a.code, 0, a.c.all());
  assert.ok(fs.existsSync(path.join(rules, 'aidevkit', 'review-focus.md')));
  assert.ok(fs.existsSync(path.join(rules, 'aidevkit', 'csharp-review.md')));
  const u = await run(uninstall, [], home);
  assert.equal(u.code, 0, u.c.all());
  assert.equal(fs.existsSync(rules), false);
});
