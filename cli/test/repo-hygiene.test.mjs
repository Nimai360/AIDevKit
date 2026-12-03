import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SELF = 'cli/test/repo-hygiene.test.mjs'; // contém os literais dos próprios padrões

// Saída de `git ls-files -s -z` ("<modo> <sha> <estágio>\t<caminho>"); ignora gitlink/submódulo (160000).
export function parseTracked(lsFilesStaged) {
  return lsFilesStaged.split('\0').filter(Boolean)
    .map((entry) => {
      const tab = entry.indexOf('\t');
      return { mode: entry.slice(0, entry.indexOf(' ')), file: entry.slice(tab + 1) };
    })
    .filter((e) => e.file && e.mode !== '160000')
    .map((e) => e.file);
}

const files = parseTracked(execFileSync('git', ['ls-files', '-s', '-z'], { cwd: root, encoding: 'utf8' }))
  .filter((f) => f !== SELF && existsSync(join(root, f)));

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

// Varre os NOMES dos arquivos versionados com as mesmas regras do conteúdo.
export function scanPaths(paths) {
  return paths.flatMap((f) => RULES.filter(([, re]) => re.test(f)).map(([name]) => `${f} (nome) ${name}`));
}

test('repo público: sem caminho de usuário nem e-mail', () => {
  const hits = scan(RULES.map(([n, re]) => [n, (l) => re.test(l)]));
  assert.deepEqual(hits, []);
});

test('hygiene: caminhos versionados também são varridos', () => {
  assert.deepEqual(scanPaths(files), []);
  assert.equal(scanPaths(['docs/a@b.com.txt']).length, 1);
  assert.deepEqual(scanPaths(['docs/acme.txt']), []);
});

test('hygiene: gitlink/submódulo não derruba a varredura', () => {
  const ls = ['100644 aaa 0\tREADME.md', '160000 bbb 0\tvendor/sub', '100644 ccc 0\tdocs/a b.md'].join('\0') + '\0';
  assert.deepEqual(parseTracked(ls), ['README.md', 'docs/a b.md']);
});

test('ci: push só em main e pull_request presente', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const on = ci.match(/^on:\r?\n((?:[ \t]+.*\r?\n|\r?\n)*)/m)?.[1] ?? '';
  assert.match(on, /^ {2}push:\r?\n {4}branches:\s*\[\s*main\s*\]/m);
  assert.match(on, /^ {2}pull_request:/m);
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
