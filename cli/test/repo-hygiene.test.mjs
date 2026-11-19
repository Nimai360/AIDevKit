import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SELF = 'cli/test/repo-hygiene.test.mjs'; // contém os literais dos próprios padrões

const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && f !== SELF && existsSync(join(root, f)));

function textLines(f) {
  const buf = readFileSync(join(root, f));
  if (buf.includes(0)) return null; // binário
  return buf.toString('utf8').split(/\r?\n/);
}

const RULES = [
  // "Acme" é o placeholder permitido das fixtures
  ['caminho Windows de usuário', /C:[\\/]Users[\\/](?!Acme\b)/i],
  ['caminho home Unix', /\/home\/[A-Za-z0-9._-]+\//],
  // TLD alfabético evita falso positivo em pacote npm versionado (@escopo/pkg@1.2.3)
  ['e-mail', /(?<![A-Za-z0-9._%+-])(?!noreply@)[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/],
];

function scan(matchers) {
  const hits = [];
  for (const f of files) {
    const lines = textLines(f);
    if (!lines) continue;
    lines.forEach((line, i) => {
      for (const [name, test] of matchers) {
        if (test(line)) hits.push(`${f}:${i + 1} ${name}`);
      }
    });
  }
  return hits;
}

test('repo público: sem caminho de usuário nem e-mail', () => {
  const hits = scan(RULES.map(([n, re]) => [n, (l) => re.test(l)]));
  assert.deepEqual(hits, []);
});

const denyPath = join(homedir(), '.claude', 'deviakit', 'denylist.txt');
test('repo público: sem termos da denylist local', (t) => {
  if (!existsSync(denyPath)) return t.skip('denylist.txt ausente');
  const terms = readFileSync(denyPath, 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'))
    .map((s) => s.toLowerCase());
  // nunca imprime o termo: só o número da regra
  const hits = scan(terms.map((term, i) => [`denylist term #${i + 1}`, (l) => l.toLowerCase().includes(term)]));
  assert.deepEqual(hits, []);
});
