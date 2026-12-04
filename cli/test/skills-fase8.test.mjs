import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { PRIVATE, loadDenylist } from './helpers/privacy.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const LICENSE_SHA = '326146379f01bb137c0a5d3c54770c1aa31076705c8b88a7f6b26a460f6221b2';
const CJK = /[一-鿿぀-ヿ]/;

const SKILLS = [
  ['aidevkit-core', 'inherit-legacy-style'],
  ['aidevkit-core', 'loop-design-check'],
  ['aidevkit-core', 'mcp-dependency-review'],
  ['aidevkit-core', 'config-gc'],
  ['aidevkit-dotnet', 'windows-desktop-e2e'],
];

const dir = (plugin, name) => join(REPO, 'plugins', plugin, 'skills', name);
const skillText = (plugin, name) => readFileSync(join(dir(plugin, name), 'SKILL.md'), 'utf8');

for (const [plugin, name] of SKILLS) {
  test(`${name}: SKILL.md e frontmatter`, () => {
    const text = skillText(plugin, name).replace(/\r\n/g, '\n');
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
    assert.ok(fm, 'frontmatter');
    assert.match(fm[1], new RegExp(`^name: ${name}\\s*$`, 'm'));
    assert.match(fm[1], /^description:\s*\S/m);
    const desc = /^description:([\s\S]*?)(?=^\S|$(?![\s\S]))/m.exec(fm[1])[1];
    assert.ok(!CJK.test(desc), 'description sem CJK');
  });

  test(`${name}: atribuição ECC`, () => {
    const text = skillText(plugin, name);
    assert.ok(text.includes('affaan-m/ECC@4adeee67'));
    assert.ok(!text.includes('autonomous-loops'));
  });

  test(`${name}: LICENSE-ECC idêntico ao original`, () => {
    const p = join(dir(plugin, name), 'LICENSE-ECC');
    assert.ok(existsSync(p), 'LICENSE-ECC existe');
    const text = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    assert.equal(createHash('sha256').update(text).digest('hex'), LICENSE_SHA);
    assert.ok(text.includes('Affaan Mustafa'));
  });

  test(`${name}: higiene`, () => {
    const deny = loadDenylist();
    for (const f of ['SKILL.md', 'LICENSE-ECC']) {
      const text = readFileSync(join(dir(plugin, name), f), 'utf8');
      for (const [re, why] of PRIVATE) assert.ok(!re.test(text), `${f}: ${why}`);
      for (const term of deny) assert.ok(!text.includes(term), `${f}: denylist`);
    }
  });
}

test('config-gc exige confirmação', () => {
  assert.match(skillText('aidevkit-core', 'config-gc'), /confirm/i);
});

test('windows-desktop-e2e: pywinauto e sem CJK', () => {
  const text = skillText('aidevkit-dotnet', 'windows-desktop-e2e');
  assert.ok(text.includes('pywinauto'));
  assert.ok(!CJK.test(text));
});

test('module-regression não existe (FR-026)', () => {
  const plugins = join(REPO, 'plugins');
  for (const p of readdirSync(plugins)) {
    assert.ok(!existsSync(join(plugins, p, 'skills', 'module-regression')), p);
  }
});
