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
  assert.deepEqual(m.tools.map((t) => t.name), ['rtk', 'uv', 'serena', 'graphify', 'codex', 'ccusage', 'specify']);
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

test('retire ∩ plugins = vazio', () => {
  const m = loadManifest(kitRoot);
  const ids = new Set(m.plugins.map((p) => p.id));
  for (const r of m.retire) assert.ok(!ids.has(r), r);
  assert.ok(!m.plugins.some((p) => p.id.includes('ercan-ermis')));
});

test('settings.fragment.json é o do contrato statusline', () => {
  assert.deepEqual(JSON.parse(readFileSync(join(kitRoot, 'home', 'settings.fragment.json'), 'utf8')), {
    statusLine: { type: 'command', command: 'node "$HOME/.claude/statusline/statusline.mjs"' },
    outputStyle: 'terse',
  });
});

test('campo obrigatório ausente lança com caminho', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acme-manifest-'));
  try {
    writeFileSync(join(dir, 'deviakit.manifest.json'), JSON.stringify({ kitVersion: '0.1.0', prereqs: {}, tools: [{ name: 'x' }] }));
    assert.throws(() => loadManifest(dir), /tools\[0\]\.check/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pin inválido lança com campo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acme-manifest-'));
  try {
    const t = { name: 'x', check: 'x --version', install: null, pin: 'latest' };
    writeFileSync(join(dir, 'deviakit.manifest.json'), JSON.stringify({ kitVersion: '0.1.0', prereqs: {}, tools: [t] }));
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
  assert.equal(t.install.any, 'uv tool install serena-agent==2.1.0');
  assert.ok(!t.install.any.includes('--prerelease'));
});
