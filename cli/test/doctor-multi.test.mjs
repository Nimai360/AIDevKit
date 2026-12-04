// Doctor multi-conta (Fase 9, FR-025/FR-026): drift entre contas. Tudo em pastas temporárias; nada toca a conta real.
import { toolPins } from './helpers/tool-pins.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from './helpers/fake-runner.mjs';
import { main } from '../src/doctor.mjs';
import { loadManifest } from '../src/lib/manifest.mjs';
import { driftChecks, treeHash, SHARE_LIST } from '../src/doctor/multi-account.mjs';

const KIT = fileURLToPath(new URL('../../', import.meta.url));
const CORE_DIR = path.join(KIT, 'plugins', 'aidevkit-core');
const SECRET = 'sk-acme-secret-value-123';
const manifest = loadManifest(KIT);
const TOOLS = toolPins({ include: ['codex', 'specify', 'markitdown', 'ast-grep', 'dotnet-coverage'] });
const handshake = async () => ({ ok: true });

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk multi '));
const write = (f, c = 'x') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
const mkAcct = (home, name) => { const d = path.join(home, name); write(path.join(d, '.credentials.json'), '{}'); return d; };

// Link de pasta (junction no Windows) ou de arquivo; devolve false se o SO não deixa (sem privilégio).
function link(target, at) {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  try {
    fs.symlinkSync(target, at, fs.statSync(target).isDirectory() ? 'junction' : 'file');
    return true;
  } catch { return false; }
}

// plugins: { [configDir]: ids habilitados }; todo o resto do kit presente e habilitado.
function machine(plugins = {}) {
  const base = manifest.plugins.filter((p) => p.default && !p.enableWhen).map((p) => p.id);
  const table = {
    ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
    claude: (args, opts) => {
      const k = args.join(' ');
      if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
      if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(['claude-plugins-official', 'openai-codex', 'aidevkit'].map((name) => ({ name }))) };
      if (k === 'plugin list --json') {
        const extra = plugins[opts?.env?.CLAUDE_CONFIG_DIR] ?? [];
        return { stdout: JSON.stringify([...base, ...extra].map((id) => (id.startsWith('aidevkit-core') ? { id, enabled: true, installPath: CORE_DIR } : { id, enabled: true }))) };
      }
      return {};
    },
  };
  return fakeRunner(table);
}

async function run(home, dirs, { args = ['--json'], runner = machine() } = {}) {
  const out = [];
  const argv = [...args, '--home', home, ...dirs.flatMap((d) => ['--config-dir', d])];
  const code = await main(argv, { out: (l) => out.push(l), err() {}, runner, env: { GEMINI_API_KEY: SECRET }, os: 'linux', cwd: home, handshake });
  const text = out.join('\n');
  return { code, text, json: args.includes('--json') ? JSON.parse(text) : null };
}
const driftOf = (j) => j.drift.filter((c) => /-drift/.test(c.id));
const warns = (j) => j.drift.filter((c) => c.status === 'warn');

// plugins/ fica fora: o padrão é CLAUDE_CODE_PLUGIN_CACHE_DIR com plugins/ por conta (synced/); plugin-drift compara por nome.
test('SHARE_LIST traz os itens do FR-025, sem plugins/', () => {
  assert.deepEqual(SHARE_LIST, ['CLAUDE.md', 'RTK.md', 'settings.json', 'output-styles', 'statusline', 'hooks', 'skills', 'rules', 'agents', 'commands', 'projects']);
});

test('SC-004b: tudo linkado → 0 warn de drift', async () => {
  const home = tmp();
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  const shared = path.join(home, 'shared');
  for (const item of SHARE_LIST) {
    const isFile = /\.(md|json)$/.test(item);
    const real = path.join(shared, item);
    if (isFile) write(real, item.endsWith('.json') ? '{}' : `# Acme ${item}\n`); else write(path.join(real, 'a.txt'), 'acme');
    const okA = link(real, path.join(a, item));
    const okB = link(real, path.join(b, item));
    if (!(okA && okB)) { fs.rmSync(path.join(a, item), { recursive: true, force: true }); fs.rmSync(path.join(b, item), { recursive: true, force: true }); }
  }
  const { json } = await run(home, [a, b]);
  assert.deepEqual(warns(json), []);
  assert.equal(json.ok, true, JSON.stringify(json.accounts.flatMap((x) => x.checks.filter((c) => c.status === 'fail'))));
});

test('CLAUDE.md cópia igual (realpath diferente) → ok "cópia, não link"; conteúdo diferente → warn citando as contas', async () => {
  const home = tmp();
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  write(path.join(a, 'CLAUDE.md'), '# Acme\n');
  write(path.join(b, 'CLAUDE.md'), '# Acme\n');
  const same = (await run(home, [a, b])).json.drift.find((c) => c.id === 'shared-drift:CLAUDE.md');
  assert.equal(same.status, 'ok');
  assert.match(same.message, /cópia, não link/);
  write(path.join(b, 'CLAUDE.md'), '# Acme outro\n');
  const diff = (await run(home, [a, b])).json.drift.find((c) => c.id === 'shared-drift:CLAUDE.md');
  assert.equal(diff.status, 'warn');
  assert.ok(diff.message.includes('.claude-acme') && diff.message.includes('.claude-acme-alt'), diff.message);
});

test('rules/ com arquivo a mais em B → warn; projects/ só por realpath; árvore > 2000 arquivos só por realpath', async () => {
  const home = tmp();
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  write(path.join(a, 'rules', 'x.md'), 'x');
  write(path.join(b, 'rules', 'x.md'), 'x');
  write(path.join(b, 'rules', 'y.md'), 'y');
  write(path.join(a, 'projects', 'p', 's.jsonl'), 'a');
  write(path.join(b, 'projects', 'p', 's.jsonl'), 'b');
  const { json } = await run(home, [a, b]);
  assert.equal(json.drift.find((c) => c.id === 'shared-drift:rules').status, 'warn');
  const proj = json.drift.find((c) => c.id === 'shared-drift:projects');
  assert.equal(proj.status, 'warn');
  assert.match(proj.message, /realpath/);

  const big = path.join(tmp(), 'big');
  for (let i = 0; i < 5; i++) write(path.join(big, `f${i}.txt`), String(i));
  assert.equal(treeHash(big, { max: 4 }).tooBig, true);
  assert.equal(typeof treeHash(big, { max: 5 }).hash, 'string');
});

test('treeHash: estável, sensível a conteúdo e a nome; ausente → missing', () => {
  const d1 = path.join(tmp(), 't'); const d2 = path.join(tmp(), 't');
  write(path.join(d1, 'a', 'f.txt'), '1'); write(path.join(d2, 'a', 'f.txt'), '1');
  assert.equal(treeHash(d1).hash, treeHash(d2).hash);
  write(path.join(d2, 'a', 'f.txt'), '2');
  assert.notEqual(treeHash(d1).hash, treeHash(d2).hash);
  assert.equal(treeHash(path.join(d1, 'nao-existe')).missing, true);
});

test('plugin-drift: habilitado em A e ausente em B → warn plugin-drift:x@m', async () => {
  const home = tmp();
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  const { json, code } = await run(home, [a, b], { runner: machine({ [a]: ['x@m'] }) });
  const c = json.drift.find((x) => x.id === 'plugin-drift:x@m');
  assert.equal(c.status, 'warn');
  assert.equal(code, 0);
  assert.equal(driftOf(json).filter((x) => x.id.startsWith('plugin-drift:')).length, 1);
});

test('mcp-drift: mcpServers.acme só em A → warn com fix de mcp sync; valores nunca na saída', async () => {
  const home = tmp();
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  write(path.join(a, '.claude.json'), JSON.stringify({ mcpServers: { acme: { command: 'node', env: { ACME_TOKEN: 'valor-literal-secreto' } } } }));
  write(path.join(b, '.claude.json'), JSON.stringify({ mcpServers: {} }));
  const r = await run(home, [a, b]);
  const c = r.json.drift.find((x) => x.id === 'mcp-drift:acme');
  assert.equal(c.status, 'warn');
  assert.match(c.fix, /aidevkit mcp sync --from ~\/\.claude-acme --to ~\/\.claude-acme-alt/);
  assert.ok(!r.text.includes('valor-literal-secreto'));
  // O JSON traz configDir por conta (intencional); o que não pode vazar é o caminho cru no aviso de drift.
  assert.ok(!c.message.includes(home) && !c.fix.includes(home), 'caminho cru do tmp no drift');
});

test('uma conta → nenhum check *-drift; drift nunca vira fail', async () => {
  const home = tmp();
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  write(path.join(a, 'CLAUDE.md'), 'a'); write(path.join(b, 'CLAUDE.md'), 'b');
  write(path.join(a, '.claude.json'), JSON.stringify({ mcpServers: { acme: { command: 'node' } } }));
  const one = await run(home, [a]);
  assert.equal(JSON.stringify(one.json).includes('-drift'), false);
  const two = await run(home, [a, b], { runner: machine({ [a]: ['x@m'] }) });
  assert.ok(driftOf(two.json).length >= 3);
  assert.ok(two.json.drift.every((c) => c.status !== 'fail'));
  assert.deepEqual(driftChecks([{ configDir: a, label: '~/a', items: {}, plugins: [], mcp: [] }]), []);
});

test('texto: bloco "contas:" após as contas', async () => {
  const home = tmp();
  const a = mkAcct(home, '.claude-acme');
  const b = mkAcct(home, '.claude-acme-alt');
  write(path.join(a, 'CLAUDE.md'), 'a'); write(path.join(b, 'CLAUDE.md'), 'b');
  const { text } = await run(home, [a, b], { args: [] });
  const lines = text.split('\n');
  const i = lines.indexOf('contas:');
  assert.ok(i > lines.lastIndexOf('conta: ~/.claude-acme-alt'), text);
  assert.ok(lines.slice(i).some((l) => l.includes('shared-drift:CLAUDE.md')));
});
