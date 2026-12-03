import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../../src/init.mjs';
import { main as doctorMain } from '../../src/doctor.mjs';
import { loadSteps } from '../../src/init/registry.mjs';
import { createRunner } from '../../src/lib/exec.mjs';
import { run as runPlugins } from '../../src/init/steps/plugins.mjs';
import { run as runGraphify } from '../../src/init/steps/graphify.mjs';
import { effectRunner, fakeKit, makeProject, tmpDir, treeHash, write } from './helpers.mjs';

const ADAPTERS = ['deviakit-dotnet', 'deviakit-ts'];
const HOME = tmpDir('acme-home-');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const settingsOf = (root) => path.join(root, '.claude', 'settings.json');

function mergeSettings(root, patch) {
  const f = settingsOf(root);
  const cur = fs.existsSync(f) ? readJson(f) : {};
  write(f, JSON.stringify({ ...cur, ...patch, ...(patch.enabledPlugins ? { enabledPlugins: { ...cur.enabledPlugins, ...patch.enabledPlugins } } : {}) }, null, 2) + '\n');
}

// Máquina falsa: serena, graphify e claude com efeitos em disco como as ferramentas reais.
function machine(root) {
  const state = { hook: false };
  return effectRunner({
    'serena start-mcp-server --help': { stdout: '  --project-from-cwd\n' },
    serena: { effect: () => write(path.join(root, '.serena', 'project.yml'), 'project_name: acme\n') },
    'graphify install --project': { effect: () => {
      write(path.join(root, '.claude', 'skills', 'graphify', 'SKILL.md'), '# graphify\n');
      mergeSettings(root, { hooks: { PreToolUse: [{ matcher: 'Glob|Grep', hooks: [{ type: 'command', command: 'graphify hook-guard' }] }] } });
    } },
    'graphify extract . --code-only': { effect: () => write(path.join(root, 'graphify-out', 'graph.json'), '{}') },
    'graphify hook status': () => ({ stdout: `post-commit: ${state.hook ? 'installed' : 'not installed'}\n` }),
    'graphify hook install': { effect: () => { state.hook = true; } },
    claude: (args) => {
      if (args[0] === 'plugin' && args[1] === 'install') mergeSettings(root, { enabledPlugins: { [args[2]]: true } });
      return {};
    },
  });
}

async function runInit(root, { runner = machine(root), argv = [], kit = fakeKit({ adapters: ADAPTERS }) } = {}) {
  const out = []; const err = [];
  const code = await main([...argv, '--home', HOME], { out: (l) => out.push(l), err: (l) => err.push(l), cwd: root, runner, kitRoot: kit, env: {}, os: 'linux' });
  return { code, out, err, runner };
}
const WRITES = /(install|create|extract)/;
const fixture = (files = {}) => makeProject({ dotnet: true, ts: true, git: true, files });

test('registro padrão contém os passos da Fase 4 na ordem das tabelas', async () => {
  const ids = (await loadSteps()).map((s) => s.id);
  const want = ['stacks', 'plugins', 'serena', 'graphify', 'dotdir', 'gitignore', 'suggest'];
  let at = -1;
  for (const w of want) { const i = ids.indexOf(w); assert.ok(i > at, `${w} fora de ordem em ${ids.join(',')}`); at = i; }
});

test('init 2×: exit 0, treeHash igual, 2ª execução sem escritas', async () => {
  const root = fixture();
  const first = await runInit(root);
  assert.equal(first.code, 0, first.out.join('\n'));
  assert.equal(first.out.at(-1), '✓ init concluído — 0 falha(s)');
  const h = treeHash(root);
  first.runner.calls.length = 0;
  const second = await runInit(root, { runner: first.runner });
  assert.equal(second.code, 0, second.out.join('\n'));
  assert.equal(treeHash(root), h);
  assert.deepEqual(second.runner.calls.filter((c) => WRITES.test(c)), []);
  assert.ok(second.out.includes('✓ init concluído — 0 falha(s)'));
});

test('1ª execução cria tudo', async () => {
  const root = fixture();
  await runInit(root);
  assert.ok(readJson(path.join(root, '.mcp.json')).mcpServers.serena);
  assert.ok(fs.existsSync(path.join(root, '.serena', 'project.yml')));
  for (const n of ['config.json', 'lessons.md', 'dossiers', 'state']) assert.ok(fs.existsSync(path.join(root, '.deviakit', n)), n);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /# >>> deviakit[\s\S]*# <<< deviakit/);
  const s = readJson(settingsOf(root));
  assert.deepEqual(s.enabledPlugins, { 'deviakit-dotnet@deviakit': true, 'deviakit-ts@deviakit': true });
  assert.ok(s.hooks, 'hooks do graphify coexistem com enabledPlugins');
  assert.ok(fs.existsSync(path.join(root, 'graphify-out', 'graph.json')));
});

test('preserva conteúdo do usuário', async () => {
  const mcp = JSON.stringify({ mcpServers: { asaas: { command: 'asaas-mcp' } } }, null, 2) + '\n';
  const settings = JSON.stringify({ permissions: { allow: ['Bash(ls)'] } }, null, 2) + '\n';
  const root = fixture({ '.gitignore': 'dist/\n', '.mcp.json': mcp, '.claude/settings.json': settings });
  const r = await runInit(root);
  assert.equal(r.code, 0, r.out.join('\n'));
  assert.ok(fs.readFileSync(path.join(root, '.gitignore'), 'utf8').startsWith('dist/\n'));
  assert.deepEqual(readJson(path.join(root, '.mcp.json')).mcpServers.asaas, { command: 'asaas-mcp' });
  assert.deepEqual(readJson(settingsOf(root)).permissions, { allow: ['Bash(ls)'] });
});

test('ordem dos merges de settings.json: plugins→graphify e graphify→plugins coexistem', async () => {
  const hooks = { PreToolUse: [{ matcher: 'Glob|Grep', hooks: [{ type: 'command', command: 'graphify hook-guard' }] }] };
  // ordem real do init (plugins antes de graphify): coberto por 'init 2×'; aqui as duas ordens explícitas.
  for (const order of [['plugins', 'graphify'], ['graphify', 'plugins']]) {
    const root = fixture();
    const runner = machine(root);
    const ctx = { root, stacks: ['dotnet', 'ts'], runner, kitRoot: fakeKit({ adapters: ADAPTERS }), suggestions: [], ignore: [], flags: { dryRun: false } };
    for (const step of order) await (step === 'plugins' ? runPlugins : runGraphify)(ctx);
    const s = readJson(settingsOf(root));
    assert.deepEqual(s.hooks, hooks, order.join('→'));
    assert.equal(s.enabledPlugins['deviakit-ts@deviakit'], true, order.join('→'));
  }
});

test('dry-run: treeHash antes == depois e exit 0', async () => {
  const root = fixture();
  const h = treeHash(root);
  const r = await runInit(root, { argv: ['--dry-run'] });
  assert.equal(r.code, 0, r.out.join('\n'));
  assert.equal(treeHash(root), h);
  assert.match(r.out.at(-1), /\(dry-run\)/);
});

test('doctor depois do init: todos os project:* ok', async () => {
  const root = fixture();
  await runInit(root);
  const out = [];
  await doctorMain(['--json', '--home', HOME], { out: (l) => out.push(l), err() {}, runner: effectRunner({}), env: {}, os: 'linux', cwd: root });
  const project = JSON.parse(out.join('\n')).checks.filter((c) => c.id.startsWith('project:'));
  assert.ok(project.length >= 3);
  // project:testmap é warn por desenho (Fase 7 T016): o init não gera o mapa; ele vem de `deviakit index --tests`.
  for (const c of project) assert.equal(c.status, c.id === 'project:testmap' ? 'warn' : 'ok', JSON.stringify(c));
});

const has = (cmd) => !spawnSync(cmd, ['--version'], { shell: process.platform === 'win32' }).error;
const realSkip = has('serena') && has('graphify') ? false : 'serena ou graphify ausentes';
test('init real: 2× com treeHash igual exceto graphify-out/cache/**', { skip: realSkip, timeout: 600000 }, async () => {
  const root = makeProject({ git: true, files: { 'src/a.ts': 'export function a() { return 1; }\n' } });
  const real = createRunner();
  const fakeClaude = effectRunner({ claude: { code: 0 } });
  const runner = { calls: [], run: (cmd, args, o) => (cmd === 'claude' ? fakeClaude.run(cmd, args, o) : real.run(cmd, args, o)) };
  const snap = () => {
    const m = new Map();
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name); const rel = path.relative(root, f).split(path.sep).join('/');
      if (rel === '.git' || rel.startsWith('.git/')) continue;
      if (e.isDirectory()) walk(f); else m.set(rel, fs.readFileSync(f, 'utf8'));
    } };
    walk(root);
    return m;
  };
  const a = await runInit(root, { runner });
  assert.equal(a.code, 0, a.out.join('\n'));
  const before = snap();
  const b = await runInit(root, { runner });
  assert.equal(b.code, 0, b.out.join('\n'));
  const after = snap();
  const diff = [...new Set([...before.keys(), ...after.keys()])].filter((k) => before.get(k) !== after.get(k));
  assert.ok(diff.every((k) => k.startsWith('graphify-out/cache/')), `diferiu: ${diff.join(', ')}`);
});

test('--config-dir: claude com env da conta e config.json de <dir>/deviakit', async () => {
  const root = fixture();
  const dir = tmpDir('acme-acct-');
  write(path.join(dir, 'deviakit', 'config.json'), '{"mcpHygiene":{"deny":["acme-srv"]}}');
  const { code, runner } = await runInit(root, { argv: ['--config-dir', dir] });
  assert.equal(code, 0);
  const i = runner.calls.findIndex((c) => c.startsWith('claude plugin install'));
  assert.ok(i >= 0);
  assert.equal(runner.callOpts[i].env.CLAUDE_CONFIG_DIR, path.resolve(dir));
  assert.match(fs.readFileSync(settingsOf(root), 'utf8'), /acme-srv/);
});

test('--config-dir 2x → exit 2', async () => {
  const { code } = await runInit(fixture(), { argv: ['--config-dir', HOME, '--config-dir', HOME] });
  assert.equal(code, 2);
});
