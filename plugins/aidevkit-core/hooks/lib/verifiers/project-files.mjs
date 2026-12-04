// Leitura de disco compartilhada pelos verificadores de python, go, rust, java, php e ruby.
// Só lê; quem executa é o núcleo (H10).
import fs from 'node:fs';
import path from 'node:path';

export const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
export const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
export const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };

export function within(dir, top) {
  const rel = path.relative(top, dir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Sobe de `start` até `top` (inclusive) e devolve o primeiro diretório em que `matches(dir)` é verdadeiro.
export function findUpDir(start, top, matches) {
  let dir = path.resolve(start);
  const limit = path.resolve(top);
  while (within(dir, limit)) {
    if (matches(dir)) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

// Diretório que contém algum dos `names` (nome exato ou RegExp), subindo de `start` até `top`.
export function findManifestDir(start, top, names) {
  return findUpDir(start, top, (dir) => hasAny(dir, names));
}

export function hasAny(dir, names) {
  const exact = names.filter((n) => typeof n === 'string');
  if (exact.some((n) => exists(path.join(dir, n)))) return true;
  const patterns = names.filter((n) => n instanceof RegExp);
  if (patterns.length === 0) return false;
  let entries;
  try { entries = fs.readdirSync(dir); } catch { return false; }
  return entries.some((e) => patterns.some((re) => re.test(e)));
}

const IGNORED = new Set(['node_modules', '.git', 'vendor', 'target', '__pycache__', '.venv', 'venv', '.gradle', 'build', 'dist']);

// Algum arquivo sob `dir` (até `maxDepth`) cujo nome satisfaz `test`.
export function anyFile(dir, test, maxDepth = 6) {
  const walk = (current, depth) => {
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (depth < maxDepth && !IGNORED.has(e.name) && walk(path.join(current, e.name), depth + 1)) return true;
      } else if (test(e.name)) return true;
    }
    return false;
  };
  return walk(dir, 0);
}

// Linhas não vazias de stdout+stderr.
export const outputLines = ({ stdout = '', stderr = '' } = {}) => `${stdout}\n${stderr}`.split('\n');

// Seleciona linhas por regex, sem repetir, com até `after` linhas seguintes não vazias.
export function pickLines(lines, patterns, { after = 0, skip = () => false } = {}) {
  const out = [];
  const seen = new Set();
  const push = (l) => { if (!seen.has(l)) { seen.add(l); out.push(l); } };
  lines.forEach((l, i) => {
    if (skip(l) || !patterns.some((re) => re.test(l))) return;
    push(l);
    for (const n of lines.slice(i + 1, i + 1 + after)) if (n.trim() && !skip(n)) push(n);
  });
  return out;
}
