// Verificador Node/TS (research.md D5; contrato: contracts/verifier.md).
// detect/typecheck/tests só leem o disco; quem executa é o núcleo (H10).
import fs from 'node:fs';
import path from 'node:path';

const EXTENSIONS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'];
const CHECKABLE = new Set(['.js', '.mjs', '.cjs']);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return null; }
}

const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };

function within(dir, top) {
  const rel = path.relative(top, dir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Sobe de `start` até `top` (inclusive) procurando `name`; devolve o diretório que o contém.
function findUp(start, top, name) {
  let dir = start;
  while (within(dir, top)) {
    if (exists(path.join(dir, name))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

// Bin local de um pacote em node_modules (subindo a partir de projectDir, cobre hoisting de workspace).
// `bin` string → ele; objeto → chave `binName` (default: nome do pacote). Contrato público (Fase 7).
export function localBin(projectDir, pkgName, binName = pkgName) {
  let dir = path.resolve(projectDir);
  for (;;) {
    const pkgDir = path.join(dir, 'node_modules', pkgName);
    const pkg = readJson(path.join(pkgDir, 'package.json'));
    if (pkg) {
      const rel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.[binName];
      return typeof rel === 'string' ? path.join(pkgDir, rel) : null;
    }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

function detect(file, { root }) {
  return findUp(path.dirname(path.resolve(file)), path.resolve(root), 'package.json');
}

function typecheck({ projectDir, files }) {
  const tsc = localBin(projectDir, 'typescript', 'tsc');
  if (tsc) {
    const configs = new Set();
    for (const f of files) {
      const d = findUp(path.dirname(f), projectDir, 'tsconfig.json');
      if (d) configs.add(path.join(d, 'tsconfig.json'));
    }
    if (configs.size > 0) {
      return [...configs].map((cfg) => ({
        cwd: projectDir, argv: [process.execPath, tsc, '--noEmit', '-p', cfg],
        label: 'tsc --noEmit', reason: 'fallback: tsconfig + typescript local',
      }));
    }
  }
  return files.filter((f) => CHECKABLE.has(path.extname(f).toLowerCase())).map((f) => ({
    cwd: projectDir, argv: [process.execPath, '--check', f],
    label: 'node --check', reason: 'fallback: checagem de sintaxe',
  }));
}

function tests({ projectDir, files }) {
  const vitest = localBin(projectDir, 'vitest');
  if (vitest) {
    return [{ cwd: projectDir, argv: [process.execPath, vitest, 'related', ...files, '--run'], label: 'vitest related', reason: 'fallback: vitest local' }];
  }
  const jest = localBin(projectDir, 'jest');
  if (jest) {
    return [{ cwd: projectDir, argv: [process.execPath, jest, '--findRelatedTests', ...files, '--ci'], label: 'jest --findRelatedTests', reason: 'fallback: jest local' }];
  }
  const script = readJson(path.join(projectDir, 'package.json'))?.scripts?.test;
  if (typeof script === 'string' && /^node --test(\s|$)/.test(script.trim())) {
    return [{ cwd: projectDir, argv: [process.execPath, '--test', '--test-reporter=spec'], label: 'node --test', reason: 'fallback: scripts.test usa node --test' }];
  }
  return [];
}

// Linhas úteis da saída do node --test (reporter spec): sem stack frames, sem bloco { … } do erro, sem vazias.
function nodeTestFailures(lines) {
  const start = lines.findIndex((l) => /✖ failing tests:/.test(l));
  let picked;
  if (start >= 0) picked = lines.slice(start);
  else {
    picked = [];
    lines.forEach((l, i) => { if (/^\s*✖ /.test(l)) picked.push(...lines.slice(i, i + 4)); });
  }
  const out = [];
  let inProps = false;
  for (const l of picked) {
    if (inProps) { if (/^\s*}\s*$/.test(l)) inProps = false; continue; }
    if (/^\s+at /.test(l)) { if (/\{\s*$/.test(l)) inProps = true; continue; }
    if (/\{\s*$/.test(l) && !/^\s*✖/.test(l)) { inProps = true; const head = l.replace(/\s*\{\s*$/, ''); if (head.trim()) out.push(head); continue; }
    if (!l.trim()) continue;
    out.push(l);
  }
  return out;
}

function failures(command, { stdout = '', stderr = '' } = {}) {
  const lines = `${stdout}\n${stderr}`.split('\n');
  const argv = command?.argv ?? [];
  if (argv.includes('--test')) return nodeTestFailures(lines);
  if (argv.includes('--noEmit')) return lines.filter((l) => /error TS\d+/.test(l));
  if (argv.includes('--check')) {
    const out = [];
    lines.forEach((l, i) => {
      if (/SyntaxError/.test(l)) { if (i > 0 && lines[i - 1].trim()) out.push(lines[i - 1]); out.push(l); }
    });
    return out;
  }
  return lines.filter((l) => l.trim()).slice(-30);
}

export default { id: 'node', extensions: EXTENSIONS, detect, typecheck, tests, failures };
