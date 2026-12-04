import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from './helpers/fake-runner.mjs';
import { toolPins } from './helpers/tool-pins.mjs';
import { projectChecks } from '../src/doctor/project-checks.mjs';
import { main } from '../src/doctor.mjs';
import { loadManifest } from '../src/lib/manifest.mjs';

const KIT = fileURLToPath(new URL('../../', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'acme-dp-'));
const write = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
const MCP = JSON.stringify({ mcpServers: { serena: { command: 'serena' } } });

function project({ mcp = MCP, config = '{}', yml = true, graph = true, mtime = new Date() } = {}) {
  const root = tmp();
  write(path.join(root, '.aidevkit', 'config.json'), config);
  if (mcp !== null) write(path.join(root, '.mcp.json'), mcp);
  if (yml) write(path.join(root, '.serena', 'project.yml'), 'project_name: acme\n');
  if (graph) {
    const g = path.join(root, 'graphify-out', 'graph.json');
    write(g, '{}');
    fs.utimesSync(g, mtime, mtime);
  }
  return root;
}
const gitAt = (epoch) => fakeRunner({ git: { stdout: `${epoch}\n` } });
const byId = (checks) => Object.fromEntries(checks.map((c) => [c.id, c]));

test('sem .aidevkit: 1 check project:init warn com fix aidevkit init', async () => {
  const checks = await projectChecks({ runner: fakeRunner(), cwd: tmp() });
  assert.equal(checks.length, 1);
  assert.equal(checks[0].id, 'project:init');
  assert.equal(checks[0].status, 'warn');
  assert.match(checks[0].fix, /aidevkit init/);
});

test('projeto completo: init, serena e graph ok; sem project:dossier', async () => {
  const mtime = new Date();
  const root = project({ mtime });
  const checks = await projectChecks({ runner: gitAt(Math.floor(mtime.getTime() / 1000) - 3600), cwd: root });
  assert.deepEqual(checks.map((c) => [c.id, c.status]), [['project:init', 'ok'], ['project:serena', 'ok'], ['project:graph', 'ok']]);
});

test('serena: .mcp.json sem serena ou project.yml ausente → warn com aidevkit init', async () => {
  for (const root of [project({ mcp: '{"mcpServers":{}}' }), project({ yml: false }), project({ mcp: null })]) {
    const c = byId(await projectChecks({ runner: gitAt(0), cwd: root }))['project:serena'];
    assert.equal(c.status, 'warn');
    assert.match(c.fix, /aidevkit init/);
  }
});

test('grafo mais antigo que HEAD → warn desatualizado, fix graphify update .', async () => {
  const t0 = new Date(Math.floor(Date.now() / 1000) * 1000);
  const root = project({ mtime: t0 });
  const c = byId(await projectChecks({ runner: gitAt(t0.getTime() / 1000 + 3600), cwd: root }))['project:graph'];
  assert.equal(c.status, 'warn');
  assert.match(c.message, /desatualizado/);
  assert.equal(c.fix, 'graphify update .');
});

test('grafo ausente → warn com graphify extract . --code-only', async () => {
  const c = byId(await projectChecks({ runner: gitAt(1), cwd: project({ graph: false }) }))['project:graph'];
  assert.equal(c.status, 'warn');
  assert.equal(c.fix, 'graphify extract . --code-only');
});

test('git indisponível → graph ok "presente"', async () => {
  const c = byId(await projectChecks({ runner: fakeRunner({}), cwd: project() }))['project:graph'];
  assert.equal(c.status, 'ok');
  assert.match(c.message, /presente/);
});

test('git roda com cwd = raiz do projeto', async () => {
  const root = project();
  const runner = gitAt(1);
  await projectChecks({ runner, cwd: path.join(root, '.aidevkit') });
  const i = runner.calls.indexOf('git log -1 --format=%ct');
  assert.ok(i >= 0);
  assert.equal(runner.callOpts[i].cwd, root);
});

test('active-dossier: sem arquivo → warn; com arquivo → ok', async () => {
  const root = project();
  write(path.join(root, '.aidevkit', 'active-dossier'), 'x\n');
  let c = byId(await projectChecks({ runner: gitAt(1), cwd: root }))['project:dossier'];
  assert.equal(c.status, 'warn');
  write(path.join(root, '.aidevkit', 'dossiers', 'x.md'), '# Dossiê: x\n');
  c = byId(await projectChecks({ runner: gitAt(1), cwd: root }))['project:dossier'];
  assert.equal(c.status, 'ok');
});

test('nunca fail: arquivos ausentes ou corrompidos', async () => {
  const combos = [
    project({ mcp: '{nope' }), project({ config: '{nope' }), project({ mcp: '[]' }), project({ mcp: 'null' }),
    project({ yml: false, graph: false, mcp: null }), project({ config: '{nope', mcp: '{nope', yml: false, graph: false }),
  ];
  for (const root of combos) {
    const checks = await projectChecks({ runner: fakeRunner({}), cwd: root });
    assert.ok(checks.length >= 1);
    assert.ok(checks.every((c) => c.status !== 'fail'), JSON.stringify(checks));
  }
});

test('doctor main em projeto completo: project:* ok, ≤ 40 linhas no texto', async () => {
  const mtime = new Date();
  const root = project({ mtime });
  const manifest = loadManifest(KIT);
  const tools = toolPins({ include: ['codex', 'specify'] });
  const plugins = manifest.plugins.filter((p) => p.default && !p.enableWhen).map((p) => ({
    id: p.id, enabled: true, ...(p.id.startsWith('aidevkit-core') ? { installPath: path.join(KIT, 'plugins', 'aidevkit-core') } : {}),
  }));
  const mk = () => fakeRunner({
    ...Object.fromEntries(Object.entries(tools).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
    git: { stdout: `${Math.floor(mtime.getTime() / 1000) - 3600}\n` },
    claude: (args) => {
      const k = args.join(' ');
      if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
      if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(['claude-plugins-official', 'openai-codex', 'aidevkit'].map((name) => ({ name }))) };
      if (k === 'plugin list --json') return { stdout: JSON.stringify(plugins) };
      return {};
    },
  });
  const home = tmp();
  const env = { GEMINI_API_KEY: 'x' };
  const run = async (args) => {
    const out = [];
    const code = await main([...args, '--home', home], { out: (l) => out.push(l), err() {}, runner: mk(), env, os: 'linux', cwd: root });
    return { code, out };
  };
  const json = await run(['--json']);
  const j = JSON.parse(json.out.join('\n'));
  assert.equal(j.ok, true);
  for (const id of ['project:init', 'project:serena', 'project:graph']) assert.equal(j.checks.find((c) => c.id === id).status, 'ok', id);
  const text = await run([]);
  assert.ok(text.out.length <= 40, `${text.out.length} linhas`);
});
