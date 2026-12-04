import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel) => readFileSync(join(REPO, rel), 'utf8');

test('home/CLAUDE.md: regras novas da fase 8', () => {
  const text = read('home/CLAUDE.md');
  for (const term of ['find_referencing_symbols', 'graphify path', 'não verificado', 'shim', 'adopt', 'extend', 'compose', 'build', 'registry', '~/.claude/rules/aidevkit/']) {
    assert.ok(text.includes(term), term);
  }
  assert.match(text, /compare o diff com o escopo|compare the diff (to|with) the declared scope/i);
});

test('home/CLAUDE.md: âncoras da migração preservadas', () => {
  const text = read('home/CLAUDE.md');
  for (const term of ['mature, maintained library', 'add no dependency whose cost exceeds', 'inspect the diff, run the smallest']) {
    assert.ok(text.includes(term), term);
  }
});

test('home/CLAUDE.md: fora do escopo (FR-026)', () => {
  const text = read('home/CLAUDE.md');
  for (const term of ['Autonomia', 'longe do PC', 'Meu Drive']) assert.ok(!text.includes(term), term);
});

test('codex-collaboration: fallback /code-review high quando Codex indisponível', () => {
  const text = read('plugins/aidevkit-core/skills/codex-collaboration/SKILL.md');
  const i = text.indexOf('/code-review high');
  assert.ok(i >= 0, '/code-review high');
  const start = text.lastIndexOf('\n## ', i);
  const end = text.indexOf('\n## ', i);
  const section = text.slice(start, end === -1 ? undefined : end);
  assert.match(section, /quota/i);
});

test('claude-md-migration: Novas regras cita as regras da fase 8', () => {
  const text = read('docs/components/claude-md-migration.md');
  const i = text.indexOf('## Novas regras');
  assert.ok(i >= 0);
  const end = text.indexOf('\n## ', i + 1);
  const section = text.slice(i, end === -1 ? undefined : end);
  assert.ok(section.includes('não verificado'));
  assert.ok(section.includes('~/.claude/rules/aidevkit/'));
});
