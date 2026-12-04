import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadManifest } from '../src/lib/manifest.mjs';

const kitRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('manifest real carrega', () => {
  const m = loadManifest(kitRoot);
  assert.equal(m.prereqs.claudeCode, '>=2.1.278');
  assert.deepEqual(m.tools.map((t) => t.name).slice(0, 9), ['rtk', 'uv', 'serena', 'graphify', 'codex', 'ccusage', 'specify', 'markitdown', 'ast-grep']);
  assert.equal(m.tools.find((t) => t.name === 'codex').optional, true);
  assert.equal(m.legacyHooks.length, 5);
  assert.equal(m.skillsMigrated.length, 4);
});

test('specify fixado na 1.4.3 e opcional', () => {
  const t = loadManifest(kitRoot).tools.find((x) => x.name === 'specify');
  assert.equal(t.pin, '1.4.3');
  assert.equal(t.optional, true);
  assert.equal(t.check, 'specify --version');
  assert.ok(t.install.any.includes('specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3'));
});

test('ferramentas da fase 6 fixadas', () => {
  const m = loadManifest(kitRoot);
  const md = m.tools.find((x) => x.name === 'markitdown');
  const ag = m.tools.find((x) => x.name === 'ast-grep');
  assert.equal(md.pin, '0.1.9');
  assert.equal(ag.pin, '0.51.3');
  assert.equal(md.optional, true);
  assert.equal(ag.optional, true);
  assert.deepEqual(md.install.any, 'uv tool install "markitdown[docx,pdf,pptx,xlsx]==0.1.9"');
  assert.deepEqual(ag.install.any, 'npm i -g @ast-grep/cli@0.51.3');
  assert.equal(md.check, 'markitdown --version');
  assert.equal(ag.check, 'ast-grep --version');
});

test('envVars da fase 6', () => {
  const m = loadManifest(kitRoot);
  const c7 = m.envVars.find((e) => e.name === 'CONTEXT7_API_KEY');
  const db = m.envVars.find((e) => e.name === 'AIDEVKIT_DB_DSN');
  assert.equal(c7.required, false);
  assert.equal(c7.usedBy, 'context7');
  assert.equal(db.required, false);
  assert.equal(db.onlyWhenPlugin, 'aidevkit-db@aidevkit');
  for (const e of m.envVars) assert.ok(!('value' in e), e.name);
});

test('retire ∩ plugins = vazio', () => {
  const m = loadManifest(kitRoot);
  const ids = new Set(m.plugins.map((p) => p.id));
  for (const r of m.retire) assert.ok(!ids.has(r), r);
  assert.ok(!m.plugins.some((p) => p.id.includes('ercan-ermis')));
});

test('settings.fragment.json é o do contrato statusline', () => {
  assert.deepEqual(JSON.parse(readFileSync(join(kitRoot, 'home', 'settings.fragment.json'), 'utf8')), {
    statusLine: { type: 'command', command: 'node "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/statusline/statusline.mjs"' },
    outputStyle: 'terse',
  });
});

test('campo obrigatório ausente lança com caminho', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acme-manifest-'));
  try {
    writeFileSync(join(dir, 'aidevkit.manifest.json'), JSON.stringify({ kitVersion: '0.1.0', prereqs: {}, tools: [{ name: 'x' }] }));
    assert.throws(() => loadManifest(dir), /tools\[0\]\.check/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pin inválido lança com campo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acme-manifest-'));
  try {
    const t = { name: 'x', check: 'x --version', install: null, pin: 'latest' };
    writeFileSync(join(dir, 'aidevkit.manifest.json'), JSON.stringify({ kitVersion: '0.1.0', prereqs: {}, tools: [t] }));
    assert.throws(() => loadManifest(dir), /tools\[0\]\.pin/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('arquivo ausente lança', () => {
  assert.throws(() => loadManifest(join(tmpdir(), 'acme-inexistente-dir')), /manifest/i);
});

test('manifest: graphify fixado', () => {
  const t = loadManifest(kitRoot).tools.find((x) => x.name === 'graphify');
  assert.equal(t.pin, '0.9.65');
  assert.ok(t.install.any.includes('graphifyy==0.9.65'));
});

test('manifest: serena fixado', () => {
  const t = loadManifest(kitRoot).tools.find((x) => x.name === 'serena');
  assert.equal(t.pin, '2.1.0');
  assert.equal(t.install.any, 'uv tool install --python 3.13 serena-agent==2.1.0');
  assert.ok(!t.install.any.includes('--prerelease'));
});

test('manifest dotnet-coverage: último, fixado e opcional', () => {
  const m = loadManifest(kitRoot);
  const names = m.tools.map((t) => t.name);
  assert.deepEqual(names, ['rtk', 'uv', 'serena', 'graphify', 'codex', 'ccusage', 'specify', 'markitdown', 'ast-grep', 'dotnet-coverage']);
  const t = m.tools.at(-1);
  assert.equal(t.pin, '18.12.0');
  assert.equal(t.optional, true);
  assert.equal(t.check, 'dotnet-coverage --version');
  assert.equal(t.install.any, 'dotnet tool install -g dotnet-coverage --version 18.12.0');
});

// Claude Code >= 2.1.335 só traz `anthropic-plugin-directory` embutido: `claude-plugins-official`
// precisa de `marketplace add`, senão o install de superpowers dá "not found" num HOME novo.
test('claude-plugins-official é registrado pelo GitHub, não tratado como embutido', () => {
  const m = loadManifest(kitRoot).marketplaces.find((x) => x.name === 'claude-plugins-official');
  assert.equal(m.source, 'github:anthropics/claude-plugins-official');
});

// Linux/macOS limpo não tem cargo: o install do rtk usa o binário da release, fixado na versão do pin.
test('rtk no Unix instala pela release fixada, sem cargo', () => {
  const t = loadManifest(kitRoot).tools.find((x) => x.name === 'rtk');
  assert.doesNotMatch(t.install.unix, /cargo/);
  assert.ok(t.install.unix.includes(`RTK_VERSION=v${t.pin}`), t.install.unix);
  assert.ok(t.install.unix.includes(`rtk-ai/rtk/v${t.pin}/install.sh`), t.install.unix);
});

// winget sem as flags de acordo sai com 0x8A150042 num Windows que nunca rodou winget (achado no Windows Sandbox).
test('comandos winget aceitam acordos e são não interativos', () => {
  const cmds = loadManifest(kitRoot).tools.map((t) => t.install?.win).filter((c) => c?.startsWith('winget '));
  assert.ok(cmds.length >= 2);
  for (const c of cmds) {
    assert.match(c, /--accept-source-agreements/, c);
    assert.match(c, /--accept-package-agreements/, c);
    assert.match(c, /--disable-interactivity/, c);
    assert.match(c, / -e /, c);
  }
});

// Sem Python no sistema o uv baixa o CPython mais novo (3.15), onde o tiktoken da serena não tem wheel e o build falha
// (achado no Windows Sandbox; no container, --python 3.15 falha e 3.13 instala).
test('serena instala com Python fixado (3.13)', () => {
  const t = loadManifest(kitRoot).tools.find((x) => x.name === 'serena');
  assert.match(t.install.any, /^uv tool install --python 3\.13 serena-agent==/);
});

// O kit só usa git básico; o recurso mais novo é `git branch --show-current` (2.22, session-brief).
// O mínimo não pode barrar as distros LTS correntes.
test('prereq git: 2.22 (branch --show-current) e aceita Debian 12 / Ubuntu 22.04 / 20.04', async () => {
  const { compareVersions } = await import('../src/install/tools.mjs');
  const m = loadManifest(kitRoot);
  assert.equal(m.prereqs.git, '>=2.22');
  const min = m.prereqs.git.replace(/^>=/, '') + '.0';
  for (const v of ['2.25.1', '2.34.1', '2.39.5']) assert.ok(compareVersions(v, min) >= 0, v);
});
