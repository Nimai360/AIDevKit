// T025: skill S3 impact-analysis + comandos /dk-flow e /dk-impact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { PRIVATE, loadDenylist } from './helpers/privacy.mjs';

const plugin = fileURLToPath(new URL('../../plugins/aidevkit-core/', import.meta.url));
const read = (...p) => readFileSync(join(plugin, ...p), 'utf8').replace(/\r\n/g, '\n');
const split = (text) => { const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/); assert.ok(m, 'frontmatter ausente'); return { fm: m[1], body: m[2] }; };

test('skill S3', () => {
  const { fm, body } = split(read('skills', 'impact-analysis', 'SKILL.md'));
  assert.ok(fm.split('\n').includes('name: impact-analysis'));
  assert.match(fm, /^description:\s*\S/m);
  assert.match(fm, /assinatura|contrato/);
  assert.ok(body.split('\n').length <= 200);
  for (const s of ['aidevkit impact', 'aidevkit flow', 'find_referencing_symbols']) assert.ok(body.includes(s), s);
});

test('comandos finos', () => {
  for (const [name, cmd] of [['dk-flow', 'aidevkit flow $ARGUMENTS'], ['dk-impact', 'aidevkit impact $ARGUMENTS']]) {
    const text = read('commands', `${name}.md`);
    const { fm } = split(text);
    assert.match(fm, /^description:\s*\S/m, name);
    assert.match(fm, /^argument-hint:\s*\S/m, name);
    assert.ok(text.includes(cmd), `${name}: ${cmd}`);
    assert.ok(text.split('\n').length <= 20, `${name} ≤ 20 linhas`);
  }
});

test('fallback do comando aponta para o CLI que existe no repo', () => {
  for (const name of ['dk-flow', 'dk-impact']) assert.ok(read('commands', `${name}.md`).includes('${CLAUDE_PLUGIN_ROOT}/../../cli/bin/aidevkit.mjs'));
  assert.ok(existsSync(resolve(plugin, '../../cli/bin/aidevkit.mjs')));
});

test('higiene', () => {
  const deny = loadDenylist();
  for (const f of [['skills', 'impact-analysis', 'SKILL.md'], ['commands', 'dk-flow.md'], ['commands', 'dk-impact.md']]) {
    const text = read(...f);
    for (const [re, label] of PRIVATE) assert.doesNotMatch(text, re, `${f.join('/')}: ${label}`);
    for (const term of deny) assert.ok(!text.toLowerCase().includes(term.toLowerCase()), 'termo da denylist local');
  }
});
