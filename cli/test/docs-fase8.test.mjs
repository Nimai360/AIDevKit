import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

test('hooks.md documenta os guards da Fase 8', () => {
  const t = read('docs/components/hooks.md');
  assert.match(t, /guard-config-protection/);
  assert.match(t, /guard-git-no-verify/);
  assert.match(t, /[úu]ltimo prompt/i);
});

test('rules.md documenta regras por caminho', () => {
  const t = read('docs/components/rules.md');
  assert.ok(t.includes('~/.claude/rules/aidevkit/'));
  assert.ok(t.includes('paths:'));
  assert.match(t, /junction|symlink/);
  assert.match(t, /uninstall/);
});

test('README cita ECC, licenca e regras', () => {
  const t = read('README.md');
  assert.ok(t.includes('affaan-m/ECC'));
  assert.ok(t.includes('LICENSE-ECC'));
  assert.ok(t.includes('rules/aidevkit'));
});
