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
  assert.deepEqual(m.tools.map((t) => t.name), ['rtk', 'uv', 'serena', 'graphify', 'codex', 'ccusage']);
  assert.equal(m.tools.find((t) => t.name === 'codex').optional, true);
  assert.equal(m.legacyHooks.length, 5);
  assert.equal(m.skillsMigrated.length, 4);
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
