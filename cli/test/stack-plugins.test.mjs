import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRIVATE, loadDenylist } from './helpers/privacy.mjs';
import { STACKS, STACK_ORDER, ADAPTER_STACKS } from '../src/init/stacks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));
const denylist = loadDenylist();

// Stacks novos: cada um ganha plugin com uma skill de verificação (build/teste/lint).
// O comando de teste característico precisa aparecer na skill (prova de conteúdo, não de casca).
const NEW = {
  python: { skill: 'python-stack', mustMention: ['pytest', 'ruff', 'pyproject.toml'] },
  go: { skill: 'go-stack', mustMention: ['go test', 'go vet', 'go.mod'] },
  rust: { skill: 'rust-stack', mustMention: ['cargo test', 'clippy', 'Cargo.toml'] },
  java: { skill: 'java-stack', mustMention: ['mvn', 'gradle', 'pom.xml'] },
  php: { skill: 'php-stack', mustMention: ['phpunit', 'composer', 'composer.json'] },
  ruby: { skill: 'ruby-stack', mustMention: ['rspec', 'rubocop', 'Gemfile'] },
};

test('todo stack do STACK_ORDER tem plugin e está em ADAPTER_STACKS', () => {
  assert.deepEqual(ADAPTER_STACKS, STACK_ORDER);
  for (const s of STACK_ORDER) {
    assert.ok(STACKS[s], s);
    assert.ok(fs.existsSync(path.join(ROOT, 'plugins', `aidevkit-${s}`, '.claude-plugin', 'plugin.json')), `aidevkit-${s}`);
  }
  for (const s of Object.keys(NEW)) assert.ok(STACK_ORDER.includes(s), `${s} fora do STACK_ORDER`);
});

const market = readJson('.claude-plugin', 'marketplace.json');
const manifest = readJson('aidevkit.manifest.json');

for (const [stack, spec] of Object.entries(NEW)) {
  const name = `aidevkit-${stack}`;
  test(`${name}: marketplace, manifest (enableWhen) e plugin.json`, () => {
    const m = market.plugins.find((p) => p.name === name);
    assert.ok(m, `${name} fora do marketplace`);
    assert.equal(m.source, `./plugins/${name}`);
    const entry = manifest.plugins.find((p) => p.id === `${name}@aidevkit`);
    assert.ok(entry, `${name} fora do manifest`);
    assert.equal(entry.default, false);
    assert.equal(entry.enableWhen, `stack:${stack}`);
    const pj = readJson('plugins', name, '.claude-plugin', 'plugin.json');
    assert.equal(pj.name, name);
    assert.match(pj.version, /^\d+\.\d+\.\d+$/);
    assert.equal(pj.license, 'MIT');
    assert.deepEqual(pj.author, { name: 'AIDevKit contributors' });
    assert.ok(pj.description?.length > 0);
  });

  test(`${name}: skill ${spec.skill} com frontmatter, conteúdo e higiene`, () => {
    const file = path.join(ROOT, 'plugins', name, 'skills', spec.skill, 'SKILL.md');
    assert.ok(fs.existsSync(file), file);
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const fm = text.match(/^---\n([\s\S]*?)\n---\n?/);
    assert.ok(fm, 'frontmatter ausente');
    assert.ok(fm[1].split('\n').includes(`name: ${spec.skill}`));
    assert.match(fm[1], /^description:\s*\S/m);
    const body = text.slice(fm[0].length);
    assert.ok(body.split('\n').length <= 150, 'corpo > 150 linhas');
    for (const word of spec.mustMention) assert.ok(text.includes(word), `não cita ${word}`);
    for (const [re, label] of PRIVATE) assert.doesNotMatch(text, re, label);
    for (const term of denylist) assert.ok(!text.toLowerCase().includes(term.toLowerCase()), 'termo da denylist local');
  });
}
