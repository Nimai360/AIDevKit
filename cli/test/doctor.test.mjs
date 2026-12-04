import { toolPins } from './helpers/tool-pins.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from './helpers/fake-runner.mjs';
import { main, formatText } from '../src/doctor.mjs';
import { mcpHandshake } from '../src/lib/mcp-handshake.mjs';
import { loadManifest } from '../src/lib/manifest.mjs';

const KIT = fileURLToPath(new URL('../../', import.meta.url));
const CORE_DIR = path.join(KIT, 'plugins', 'aidevkit-core');
const SECRET = 'sk-acme-secret-value-123';
const TOOLS = toolPins({ include: ['codex', 'specify', 'markitdown', 'ast-grep', 'dotnet-coverage'] });
const manifest = loadManifest(KIT);
// Offline: só executa de verdade servidor `node`; npx/http (context7 etc.) respondem ok sem rede.
const handshake = (command, args, env, opts) => (command === 'node' ? mcpHandshake(command, args, env, opts) : Promise.resolve({ ok: true }));
const SILENT = "process.stdin.on('data', () => {}); setInterval(() => {}, 1000);\n";

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const write = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
const core = (installPath = CORE_DIR, enabled = true) => ({ id: 'aidevkit-core@aidevkit', enabled, installPath });

// Máquina "pós-install": tudo presente. mod ajusta { plugins, markets, tools, claude, installPath }.
function machine(mod = {}) {
  const tools = { ...TOOLS, ...(mod.tools ?? {}) };
  const base = manifest.plugins.filter((p) => p.default && !p.enableWhen)
    .map((p) => (p.id.startsWith('aidevkit-core') ? core(mod.installPath) : { id: p.id, enabled: true }));
  const plugins = mod.edit ? mod.edit(base) : base;
  const markets = mod.markets ?? ['claude-plugins-official', 'openai-codex', 'aidevkit'];
  const table = {
    ...Object.fromEntries(Object.entries(tools).filter(([, v]) => v).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
    claude: (args) => {
      const k = args.join(' ');
      if (k === '--version') return mod.claude ?? { stdout: '2.1.300 (Claude Code)' };
      if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(markets.map((name) => ({ name }))) };
      if (k === 'plugin list --json') return { stdout: JSON.stringify(plugins) };
      return {};
    },
  };
  return fakeRunner(table);
}

async function doctor({ runner = machine(), env = { GEMINI_API_KEY: SECRET }, setup, args = [] } = {}) {
  const home = tmp('dk doctor ');
  setup?.(home);
  const out = []; const err = [];
  const code = await main([...args, '--home', home], { out: (l) => out.push(l), err: (l) => err.push(l), runner, env, os: 'linux', cwd: home, handshake });
  return { code, out, err, home, text: out.join('\n') };
}

test('máquina limpa pós-install: só ok/warn, exit 0, nada escrito', async () => {
  const home = tmp('dk doctor ');
  const before = fs.readdirSync(home);
  const out = [];
  const code = await main(['--json', '--home', home], { out: (l) => out.push(l), err() {}, runner: machine(), env: { GEMINI_API_KEY: SECRET }, os: 'linux', cwd: home, handshake });
  const j = JSON.parse(out.join('\n'));
  assert.equal(code, 0, JSON.stringify(j.checks.filter((c) => c.status === 'fail')));
  assert.ok(j.checks.every((c) => c.status !== 'fail'));
  assert.equal(j.checks.find((c) => c.id === 'mcp:core').status, 'ok');
  assert.deepEqual(fs.readdirSync(home), before);
});

const legacySettings = (h) => write(path.join(h, '.claude', 'settings.json'), JSON.stringify({
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }] }] },
}));

const cases = [
  ['tool ausente', { runner: () => machine({ tools: { rtk: null } }) }, 'tool:rtk', 'fail', 'winget|cargo|rtk'],
  ['claude antigo', { runner: () => machine({ claude: { stdout: '2.0.1 (Claude Code)' } }) }, 'claude', 'fail', 'update'],
  ['marketplace faltando', { runner: () => machine({ markets: ['claude-plugins-official', 'aidevkit'] }) }, 'marketplace:openai-codex', 'fail', 'aidevkit install'],
  ['plugin ausente', { runner: () => machine({ edit: (l) => l.filter((p) => !p.id.startsWith('superpowers')) }) }, 'plugin:superpowers@claude-plugins-official', 'fail', 'aidevkit install'],
  ['plugin desabilitado', { runner: () => machine({ edit: (l) => l.map((p) => (p.id === 'codex@openai-codex' ? { ...p, enabled: false } : p)) }) }, 'plugin:codex@openai-codex', 'fail', 'plugin enable'],
  ['retire habilitado', { runner: () => machine({ edit: (l) => [...l, { id: 'prompt-caching@ercan-ermis', enabled: true }] }) }, 'retire:prompt-caching@ercan-ermis', 'fail', 'plugin disable'],
  ['core não instalado', { runner: () => machine({ edit: (l) => l.filter((p) => !p.id.startsWith('aidevkit-core')) }) }, 'mcp:core', 'fail', 'aidevkit install'],
  ['env ausente', { env: {} }, 'env:GEMINI_API_KEY', 'warn', 'export GEMINI_API_KEY'],
  ['hook legado duplicado', { setup: legacySettings }, 'dup-hook:H1', 'fail', 'aidevkit install'],
  ['llm-bridge duplicado', { setup: (h) => write(path.join(h, '.claude.json'), JSON.stringify({ mcpServers: { 'llm-bridge': { command: 'node' } } })) }, 'dup-mcp:llm-bridge', 'warn', 'GEMINI_API_KEY'],
  ['skill duplicada', { setup: (h) => write(path.join(h, '.claude', 'skills', 'codex-review-gate', 'SKILL.md'), '# Acme\n') }, 'dup-skill:codex-review-gate', 'fail', 'aidevkit sync'],
  ['CLAUDE.md > 120 linhas', { setup: (h) => write(path.join(h, '.claude', 'CLAUDE.md'), 'x\n'.repeat(121)) }, 'claude-md', 'warn', 'enxugue'],
  ['CLAUDE.md > 6144 bytes', { setup: (h) => write(path.join(h, '.claude', 'CLAUDE.md'), 'x'.repeat(6145)) }, 'claude-md', 'warn', 'enxugue'],
  ['config inválida', { setup: (h) => write(path.join(h, '.claude', 'aidevkit', 'config.json'), '{ nope') }, 'config', 'fail', 'config.json'],
];
for (const [name, opts, id, status, fixRe] of cases) {
  test(`isolado: ${name} -> ${id} ${status}`, async () => {
    const { runner, ...rest } = opts;
    const r = await doctor({ ...rest, ...(runner && { runner: runner() }), args: ['--json'] });
    const j = JSON.parse(r.text);
    const c = j.checks.find((x) => x.id === id);
    assert.equal(c.status, status);
    assert.match(c.fix, new RegExp(fixRe));
    const others = j.checks.filter((x) => x.id !== id && x.status === 'fail');
    // sem o core instalado, o próprio check de plugin do core também falha
    assert.deepEqual(others.filter((x) => !(id === 'mcp:core' && x.id === 'plugin:aidevkit-core@aidevkit')), []);
    assert.equal(r.code, status === 'fail' ? 1 : 0);
  });
}

test('claude-md: mensagem inclui "imports 500" quando há @RTK.md', async () => {
  const r = await doctor({
    args: ['--json'],
    setup: (h) => {
      write(path.join(h, '.claude', 'CLAUDE.md'), '@RTK.md\n\n# Acme\n');
      write(path.join(h, '.claude', 'RTK.md'), 'x'.repeat(500));
    },
  });
  const c = JSON.parse(r.text).checks.find((x) => x.id === 'claude-md');
  assert.equal(c.status, 'ok');
  assert.match(c.message, /imports 500/);
});

test('hook legado com plugin core desabilitado não é duplicata', async () => {
  const r = await doctor({ runner: machine({ edit: (l) => l.map((p) => (p.id.startsWith('aidevkit-core') ? core(CORE_DIR, false) : p)) }), setup: legacySettings, args: ['--json'] });
  const c = JSON.parse(r.text).checks.find((x) => x.id === 'dup-hook:H1');
  assert.equal(c.status, 'ok');
});

test('tudo falhando: texto ≤ 40 linhas, ✗ presente, exit 1', async () => {
  const r = await doctor({
    runner: fakeRunner({}), env: {},
    setup: (h) => {
      write(path.join(h, '.claude', 'settings.json'), JSON.stringify({
        hooks: { PreToolUse: manifest.legacyHooks.map((l) => ({ matcher: l.matcher, hooks: [{ type: 'command', command: l.command }] })) },
      }));
      write(path.join(h, '.claude', 'CLAUDE.md'), 'x\n'.repeat(500));
    },
  });
  assert.equal(r.code, 1);
  assert.ok(r.out.length <= 40, `${r.out.length} linhas`);
  assert.ok(r.out.every((l) => /^[✓⚠✗] /.test(l)));
  assert.ok(r.out.some((l) => l.startsWith('✗')));
});

test('formatText: >40 checks colapsa os ok em uma linha', () => {
  const checks = Array.from({ length: 45 }, (_, i) => ({ id: `c${i}`, status: 'ok', message: 'm' }));
  checks.push({ id: 'bad', status: 'fail', message: 'm', fix: 'f' });
  const lines = formatText(checks);
  assert.ok(lines.length <= 40);
  assert.equal(lines[0], '✓ 45 checks ok');
  assert.equal(lines.at(-1), '✗ bad — m → f');
});

test('--json parseável e valor de env nunca aparece: vetor real (erro JSON-RPC do servidor MCP)', async () => {
  const plugin = tmp('dk leak ');
  // Servidor que ecoa o valor do segredo na mensagem de erro do initialize.
  write(path.join(plugin, 'leaky.mjs'), [
    "process.stdin.on('data', () => {",
    "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -1, message: 'boom ' + process.env.GEMINI_API_KEY } }) + String.fromCharCode(10));",
    '});',
  ].join(String.fromCharCode(10)));
  write(path.join(plugin, '.mcp.json'), JSON.stringify({ mcpServers: { leaky: {
    command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/leaky.mjs'], env: { GEMINI_API_KEY: '${GEMINI_API_KEY}' },
  } } }));
  for (const args of [[], ['--json']]) {
    const r = await doctor({ runner: machine({ installPath: plugin }), args });
    assert.ok(r.text.includes('boom ***'), r.text);
    assert.ok(!r.text.includes(SECRET));
    if (args.length) assert.ok(Array.isArray(JSON.parse(r.text).checks));
  }
});

test('flag desconhecida -> exit 2', async () => {
  const r = await doctor({ args: ['--bogus'] });
  assert.equal(r.code, 2);
});

test('handshake no server.mjs real do llm-bridge -> ok', async () => {
  const r = await mcpHandshake('node', [path.join(CORE_DIR, 'mcp-servers', 'llm-bridge', 'server.mjs')], {});
  assert.deepEqual(r, { ok: true, serverName: 'llm-bridge' });
});

test('doctor: mcp:core ok via installPath e CLAUDE_PLUGIN_ROOT', async () => {
  const r = await doctor({ args: ['--json'] });
  const c = JSON.parse(r.text).checks.find((x) => x.id === 'mcp:core');
  assert.equal(c.status, 'ok');
  assert.match(c.message, /llm-bridge/);
});

test('servidor que não responde -> fail em ≤ 6 s', async () => {
  const script = path.join(tmp('dk silent '), 'silent.mjs');
  write(script, SILENT);
  const t0 = Date.now();
  const r = await mcpHandshake('node', [script], {});
  assert.equal(r.ok, false);
  assert.ok(Date.now() - t0 <= 6000);
});

test('doctor com core cujo server não responde -> mcp:core fail em ≤ 6,5 s', async () => {
  const plugin = tmp('dk plug ');
  write(path.join(plugin, 'silent.mjs'), SILENT);
  write(path.join(plugin, '.mcp.json'), JSON.stringify({ mcpServers: { quiet: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/silent.mjs'] } } }));
  const t0 = Date.now();
  const r = await doctor({ runner: machine({ installPath: plugin }), args: ['--json'] });
  assert.ok(Date.now() - t0 <= 6500);
  assert.equal(JSON.parse(r.text).checks.find((x) => x.id === 'mcp:core').status, 'fail');
  assert.equal(r.code, 1);
});

test('specify: presente 1.4.3 → ok; ausente → warn (opcional), nunca fail', async () => {
  const ok = JSON.parse((await doctor({ args: ['--json'] })).text);
  assert.equal(ok.checks.find((c) => c.id === 'tool:specify').status, 'ok');
  const r = await doctor({ runner: machine({ tools: { specify: null } }), args: ['--json'] });
  assert.equal(JSON.parse(r.text).checks.find((c) => c.id === 'tool:specify').status, 'warn');
  assert.equal(r.code, 0);
});

// --- T017: minors do ledger ---
import { envHint } from '../src/doctor/checks.mjs';
import { main as installMain } from '../src/install.mjs';

const withPrereqs = (r) => ({ ...r, run: async (cmd, args) => ({ node: { stdout: 'v22.13.0' }, git: { stdout: 'git version 2.45.0' }, python: { stdout: 'Python 3.12.0' } }[cmd] ? { code: 0, stderr: '', notFound: false, stdout: { node: 'v22.13.0', git: 'git version 2.45.0', python: 'Python 3.12.0' }[cmd] } : r.run(cmd, args)) });

test('env: dica de variável é a mesma no doctor e no install (win e unix)', async () => {
  for (const osName of ['win32', 'linux']) {
    const name = manifest.envVars[0].name;
    const home = tmp('dk envhint ');
    const dOut = [];
    await main(['--json', '--home', home], { out: (l) => dOut.push(l), err() {}, runner: machine(), env: {}, os: osName, cwd: home });
    const fix = JSON.parse(dOut.join('\n')).checks.find((c) => c.id === `env:${name}`).fix;
    assert.equal(fix, envHint(osName, name));
    const iOut = [];
    await installMain(['--dry-run', '--home', tmp('dk envhint2 ')], { out: (l) => iOut.push(l), err: (l) => iOut.push(l), runner: withPrereqs(machine()), env: {}, os: osName });
    assert.ok(iOut.join('\n').includes(envHint(osName, name)), iOut.join('\n'));
  }
});

test('mcp-handshake: filho recebe o env passado, não o process.env', async () => {
  const script = path.join(tmp('dk envecho '), 'echo.mjs');
  write(script, [
    "process.stdin.on('data', () => {",
    "  const name = (process.env.DK_PASSED ?? '-') + '|' + (process.env.DK_AMBIENT ?? '-');",
    "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name } } }) + String.fromCharCode(10));",
    '});',
  ].join(String.fromCharCode(10)));
  process.env.DK_AMBIENT = 'vazou';
  try {
    const r = await mcpHandshake('node', [script], { DK_PASSED: 'ok' });
    assert.deepEqual(r, { ok: true, serverName: 'ok|-' });
  } finally { delete process.env.DK_AMBIENT; }
});

test('mcp-handshake: comando .cmd/.bat não-node → erro claro, sem shell', { skip: process.platform !== 'win32' && '.cmd/.bat só existem no Windows' }, async () => {
  for (const cmd of ['server.cmd', 'C:/x/server.BAT']) {
    const r = await mcpHandshake(cmd, [], {});
    assert.deepEqual(r, { ok: false, error: 'comando não suportado no handshake' });
  }
});

test('claude: exit != 0 → "claude falhou (código N)"; ausente → "claude não encontrado"', async () => {
  const bad = machine();
  const orig = bad.run.bind(bad);
  bad.run = async (cmd, args) => (cmd === 'claude' && args.join(' ') === '--version' ? { code: 3, stdout: '', stderr: '', notFound: false } : orig(cmd, args));
  const c1 = JSON.parse((await doctor({ runner: bad, args: ['--json'] })).text).checks.find((c) => c.id === 'claude');
  assert.equal(c1.message, 'claude falhou (código 3)');
  const c2 = JSON.parse((await doctor({ runner: fakeRunner({}), args: ['--json'] })).text).checks.find((c) => c.id === 'claude');
  assert.equal(c2.message, 'claude não encontrado');
});

test('mcp:core: plugin list falhou → "lista de plugins indisponível", não "não instalado"', async () => {
  const r = machine();
  const orig = r.run.bind(r);
  r.run = async (cmd, args) => (args.join(' ') === 'plugin list --json' ? { code: 1, stdout: '', stderr: 'boom', notFound: false } : orig(cmd, args));
  const c = JSON.parse((await doctor({ runner: r, args: ['--json'] })).text).checks.find((x) => x.id === 'mcp:core');
  assert.match(c.message, /lista de plugins indisponível/);
  assert.doesNotMatch(c.message, /não instalado/);
});

test('doctor: main com 60 checks colapsa ok em <= 40 linhas', async () => {
  const kit = tmp('dk kit60 ');
  const m = JSON.parse(fs.readFileSync(path.join(KIT, 'aidevkit.manifest.json'), 'utf8'));
  const names = Array.from({ length: 60 }, (_, i) => `ACME_VAR_${i}`);
  m.envVars = [...m.envVars, ...names.map((name) => ({ name, required: false }))];
  write(path.join(kit, 'aidevkit.manifest.json'), JSON.stringify(m));
  const home = tmp('dk doctor60 ');
  const env = Object.fromEntries([...m.envVars.map((v) => [v.name, 'x'])]);
  const out = [];
  const code = await main(['--home', home], { out: (l) => out.push(l), err() {}, runner: machine(), env, os: 'linux', cwd: home, kitRoot: kit });
  assert.equal(code, 0, out.join('\n'));
  assert.ok(out.length <= 40, `${out.length} linhas`);
  assert.match(out[0], /^✓ \d+ checks ok$/);
});

// --- T018: output-style e statusline (arquivos em HOME temporário) ---
const withSettings = (settings, files = []) => (h) => {
  write(path.join(h, '.claude', 'settings.json'), JSON.stringify(settings));
  for (const f of files) write(path.join(h, '.claude', ...f.split('/')), 'x\n');
};
const KIT_STATUSLINE = { type: 'command', command: 'node "$HOME/.claude/statusline/statusline.mjs"' };
async function checkOf(id, setup) {
  const r = await doctor({ setup, args: ['--json'] });
  return JSON.parse(r.text).checks.find((c) => c.id === id);
}

test('output-style: terse + arquivo existe → ok', async () => {
  assert.equal((await checkOf('output-style', withSettings({ outputStyle: 'terse' }, ['output-styles/terse.md']))).status, 'ok');
});
test('output-style: terse sem arquivo → fail, fix aidevkit sync', async () => {
  const c = await checkOf('output-style', withSettings({ outputStyle: 'terse' }));
  assert.equal(c.status, 'fail');
  assert.match(c.fix, /aidevkit sync/);
});
test('output-style: ausente → warn "nenhum estilo (default)"', async () => {
  const c = await checkOf('output-style', withSettings({}));
  assert.equal(c.status, 'warn');
  assert.match(c.message, /nenhum estilo \(default\)/);
});
test('output-style: outro valor → ok "personalizado: <valor>"', async () => {
  const c = await checkOf('output-style', withSettings({ outputStyle: 'Acme Style' }));
  assert.equal(c.status, 'ok');
  assert.match(c.message, /personalizado: Acme Style/);
});
test('output-style: built-in canônico → ok; caixa diferente → warn case-sensitive', async () => {
  assert.equal((await checkOf('output-style', withSettings({ outputStyle: 'Explanatory' }))).status, 'ok');
  const c = await checkOf('output-style', withSettings({ outputStyle: 'explanatory' }));
  assert.equal(c.status, 'warn');
  assert.match(c.message, /case-sensitive: use Explanatory/);
});

test('statusline: do kit + arquivo existe → ok', async () => {
  assert.equal((await checkOf('statusline', withSettings({ statusLine: KIT_STATUSLINE }, ['statusline/statusline.mjs']))).status, 'ok');
});
test('statusline: do kit sem arquivo → fail, fix aidevkit sync', async () => {
  const c = await checkOf('statusline', withSettings({ statusLine: KIT_STATUSLINE }));
  assert.equal(c.status, 'fail');
  assert.match(c.fix, /aidevkit sync/);
});
test('statusline: ausente → warn; outro comando → ok "personalizada"', async () => {
  assert.equal((await checkOf('statusline', withSettings({}))).status, 'warn');
  const c = await checkOf('statusline', withSettings({ statusLine: { type: 'command', command: 'my.sh' } }));
  assert.equal(c.status, 'ok');
  assert.match(c.message, /personalizada/);
});

test('doctor: máquina pós-install → os 2 checks novos ✓', async () => {
  const setup = withSettings({ outputStyle: 'terse', statusLine: KIT_STATUSLINE }, ['output-styles/terse.md', 'statusline/statusline.mjs']);
  const r = JSON.parse((await doctor({ setup, args: ['--json'] })).text);
  assert.equal(r.checks.find((c) => c.id === 'output-style').status, 'ok');
  assert.equal(r.checks.find((c) => c.id === 'statusline').status, 'ok');
  assert.ok(r.checks.every((c) => c.status !== 'fail'));
});

test('mcp:core: servidor recebe o ambiente do doctor (ctx.env), como no Claude Code', async () => {
  const plugin = tmp('dk plugenv ');
  write(path.join(plugin, 'envsrv.mjs'), [
    "process.stdin.on('data', () => {",
    "  if (process.env.ACME_FROM_CTX !== '1') return;",
    "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'envsrv' } } }) + String.fromCharCode(10));",
    '});',
  ].join(String.fromCharCode(10)));
  write(path.join(plugin, '.mcp.json'), JSON.stringify({ mcpServers: { envsrv: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/envsrv.mjs'] } } }));
  const r = await doctor({ runner: machine({ installPath: plugin }), env: { GEMINI_API_KEY: SECRET, ACME_FROM_CTX: '1' }, args: ['--json'] });
  assert.equal(JSON.parse(r.text).checks.find((x) => x.id === 'mcp:core').status, 'ok');
});

// --- Fase 7 T016: check project:testmap ---
import { testmapChecks } from '../src/doctor/testmap-check.mjs';

const DAY = 86400000;
function stackProject({ testmap, csproj = true } = {}) {
  const root = tmp('dk tm ');
  write(path.join(root, '.aidevkit', 'config.json'), '{}');
  if (csproj) write(path.join(root, 'src', 'Acme.Calc', 'Acme.Calc.csproj'), '<Project />');
  if (testmap !== undefined) write(path.join(root, '.aidevkit', 'testmap.json'), typeof testmap === 'string' ? testmap : JSON.stringify(testmap));
  return root;
}
const tmDoc = (ageDays = 1, extra = {}) => ({
  version: 1, generatedAt: new Date(Date.now() - ageDays * DAY).toISOString(), commit: null, tools: {}, projects: [], tests: [], sources: {}, ...extra,
});
const tmCheck = async (root) => (await testmapChecks({ cwd: root, home: tmp('dk tmh ') })).find((c) => c.id === 'project:testmap');

test('doctor testmap ausente', async () => {
  const c = await tmCheck(stackProject());
  assert.equal(c.status, 'warn');
  assert.match(c.fix, /aidevkit index --tests/);
});

test('doctor testmap velho', async () => {
  const c = await tmCheck(stackProject({ testmap: tmDoc(30) }));
  assert.equal(c.status, 'warn');
  assert.match(c.message, /30/);
});

test('doctor testmap inválido ou versão errada', async () => {
  for (const testmap of ['{', tmDoc(1, { version: 2 })]) {
    const c = await tmCheck(stackProject({ testmap }));
    assert.equal(c.status, 'warn');
    assert.match(c.fix, /aidevkit index --tests/);
  }
});

test('doctor testmap ok', async () => {
  assert.equal((await tmCheck(stackProject({ testmap: tmDoc(1) }))).status, 'ok');
});

test('doctor sem stack: item omitido', async () => {
  assert.deepEqual(await testmapChecks({ cwd: stackProject({ csproj: false }), home: tmp('dk tmh ') }), []);
  assert.deepEqual(await testmapChecks({ cwd: tmp('dk vazio '), home: tmp('dk tmh ') }), []);
});

test('doctor stack TS (package.json + tsconfig.json) detectada', async () => {
  const root = stackProject({ csproj: false });
  write(path.join(root, 'web', 'package.json'), '{}');
  write(path.join(root, 'web', 'tsconfig.json'), '{}');
  assert.equal((await tmCheck(root)).status, 'warn');
});

test('doctor dotnet-coverage: só o check de ferramenta avisa', async () => {
  const root = stackProject();
  const home = tmp('dk doctor ');
  const out = [];
  await main(['--json', '--home', home], { out: (l) => out.push(l), err() {}, runner: machine({ tools: { 'dotnet-coverage': null } }), env: { GEMINI_API_KEY: SECRET }, os: 'linux', cwd: root, handshake });
  const checks = JSON.parse(out.join('\n')).checks;
  const tool = checks.find((c) => c.id === 'tool:dotnet-coverage');
  assert.equal(tool.status, 'warn');
  assert.match(tool.fix, /dotnet tool install -g dotnet-coverage --version 18\.12\.0/);
  const tm = checks.filter((c) => c.id === 'project:testmap');
  assert.equal(tm.length, 1);
  assert.doesNotMatch(`${tm[0].message} ${tm[0].fix ?? ''}`, /dotnet-coverage/);
});

test('doctor ≤ 40 linhas com project:* e testmap presentes', async () => {
  const root = stackProject({ testmap: tmDoc(30) });
  write(path.join(root, '.aidevkit', 'active-dossier'), 'nada');
  const home = tmp('dk doctor ');
  const out = [];
  await main(['--home', home], { out: (l) => out.push(l), err() {}, runner: machine({ tools: { 'dotnet-coverage': null } }), env: { GEMINI_API_KEY: SECRET }, os: 'linux', cwd: root, handshake });
  const text = out.join('\n');
  assert.ok(out.length <= 40, `${out.length} linhas`);
  assert.match(text, /project:testmap/);
  assert.match(text, /project:serena/);
});

test('docs/components/testmap.md documenta comandos, pin e decisões', () => {
  const doc = fs.readFileSync(path.join(KIT, 'docs', 'components', 'testmap.md'), 'utf8');
  for (const s of ['aidevkit index --tests', 'aidevkit tests-for', '18.12.0', 'D1', 'D4', 'D8']) assert.ok(doc.includes(s), s);
});

// ---- Fase 9: doctor por conta (--config-dir) ----
const mkAcct = (home, name) => {
  const dir = path.join(home, name);
  write(path.join(dir, '.credentials.json'), '{}');
  return dir;
};
const claudeCallsOf = (runner) => runner.calls.map((key, i) => ({ key, env: runner.callOpts[i]?.env }))
  .filter((c) => c.key.startsWith('claude '));

test('--config-dir: lê settings, CLAUDE.md, skills, config e .claude.json da conta (não da padrão)', async () => {
  const runner = machine();
  const r = await doctor({
    runner, args: ['--json'],
    setup: (h) => {
      const acme = mkAcct(h, '.claude-acme');
      write(path.join(acme, 'settings.json'), JSON.stringify({ outputStyle: 'terse' }));
      write(path.join(acme, 'CLAUDE.md'), 'x\n'.repeat(121));
      write(path.join(acme, 'skills', 'codex-review-gate', 'SKILL.md'), '# Acme\n');
      write(path.join(acme, 'aidevkit', 'config.json'), '{ nope');
      write(path.join(acme, '.claude.json'), JSON.stringify({ mcpServers: { 'llm-bridge': { command: 'node' } } }));
      // a conta padrão tem um estado "limpo" diferente: nada disso pode vazar para o resultado
      write(path.join(h, '.claude', 'output-styles', 'terse.md'), '# t\n');
    },
  });
  // --config-dir relativo ao home do setup: reexecuta apontando para a pasta criada
  const acme = path.join(r.home, '.claude-acme');
  const out = [];
  const code = await main(['--json', '--home', r.home, '--config-dir', acme], { out: (l) => out.push(l), err() {}, runner, env: { GEMINI_API_KEY: SECRET }, os: 'linux', cwd: r.home, handshake });
  const by = Object.fromEntries(JSON.parse(out.join('\n')).checks.map((c) => [c.id, c]));
  assert.equal(by['claude-md'].status, 'warn');
  assert.equal(by['dup-skill:codex-review-gate'].status, 'fail');
  assert.equal(by.config.status, 'fail');
  assert.equal(by['dup-mcp:llm-bridge'].status, 'warn');
  assert.equal(by['output-style'].status, 'fail'); // terse configurado e output-styles/terse.md ausente em <acme>
  assert.equal(code, 1);
});

test('--config-dir: claude roda com CLAUDE_CONFIG_DIR da conta; conta padrão sem a variável', async () => {
  const home = tmp('dk doctor ');
  const acme = mkAcct(home, '.claude-acme');
  const env = { GEMINI_API_KEY: SECRET, CLAUDE_CONFIG_DIR: 'ignorado' };
  const io = (runner) => ({ out() {}, err() {}, runner, env: { ...env }, os: 'linux', cwd: home, handshake });
  const r1 = machine();
  await main(['--json', '--home', home, '--config-dir', acme], io(r1));
  const calls = claudeCallsOf(r1);
  assert.ok(calls.length >= 3);
  for (const c of calls) assert.equal(c.env?.CLAUDE_CONFIG_DIR, acme, c.key);
  const r2 = machine();
  await main(['--json', '--home', home], io(r2));
  for (const c of claudeCallsOf(r2)) assert.ok(c.env && !('CLAUDE_CONFIG_DIR' in c.env), c.key);
});

test('1 conta com --config-dir: --json no formato atual { checks, ok }', async () => {
  const home = tmp('dk doctor ');
  const acme = mkAcct(home, '.claude-acme');
  const out = [];
  await main(['--json', '--home', home, '--config-dir', acme], { out: (l) => out.push(l), err() {}, runner: machine(), env: { GEMINI_API_KEY: SECRET }, os: 'linux', cwd: home, handshake });
  const j = JSON.parse(out.join('\n'));
  assert.ok(Array.isArray(j.checks));
  assert.equal(typeof j.ok, 'boolean');
  assert.equal('accounts' in j, false);
});

test('2 contas: texto com "conta:" por bloco (≤ 40 linhas cada) e --json { accounts, drift, ok }', async () => {
  const home = tmp('dk doctor ');
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  write(path.join(b, 'CLAUDE.md'), 'x\n'.repeat(121));
  const run = async (args) => {
    const out = [];
    const runner = machine();
    const code = await main([...args, '--home', home, '--config-dir', a, '--config-dir', b], { out: (l) => out.push(l), err() {}, runner, env: { GEMINI_API_KEY: SECRET }, os: 'linux', cwd: home, handshake });
    return { code, out, runner };
  };
  const t = await run([]);
  const heads = t.out.map((l, i) => [l, i]).filter(([l]) => l.startsWith('conta: '));
  assert.equal(heads.length, 2);
  assert.ok(!t.out.join('\n').includes(home), 'caminho cru do tmp');
  for (const [k, [, i]] of heads.entries()) {
    const end = heads[k + 1]?.[1] ?? t.out.length;
    assert.ok(end - i - 1 <= 40, `bloco ${k}: ${end - i - 1} linhas`);
  }
  const j = JSON.parse((await run(['--json'])).out.join('\n'));
  assert.equal(j.accounts.length, 2);
  assert.deepEqual(j.accounts.map((x) => x.configDir), [a, b]);
  for (const x of j.accounts) { assert.ok(Array.isArray(x.checks)); assert.equal(typeof x.ok, 'boolean'); }
  assert.ok(Array.isArray(j.drift));
  assert.equal(typeof j.ok, 'boolean');
  assert.equal(j.accounts[1].checks.find((c) => c.id === 'claude-md').status, 'warn');
  assert.equal(j.accounts[0].checks.find((c) => c.id === 'claude-md').status, 'ok');
});
