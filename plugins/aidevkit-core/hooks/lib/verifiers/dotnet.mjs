// Verificador .NET (research.md D6; contrato: contracts/verifier.md).
// detect/typecheck/tests só leem o disco; quem executa é o núcleo (H10).
import fs from 'node:fs';
import path from 'node:path';

const EXTENSIONS = ['.cs', '.csproj', '.razor', '.cshtml'];
const IGNORED_DIRS = new Set(['bin', 'obj', 'node_modules', '.git']);
const MAX_DEPTH = 6;
const IS_WIN = process.platform === 'win32';

const same = (a, b) => (IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b);

function within(dir, top) {
  const rel = path.relative(top, dir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function csprojIn(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.csproj')).sort().map((f) => path.join(dir, f));
  } catch { return []; }
}

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const isTestProject = (csproj) => read(csproj).includes('Microsoft.NET.Test.Sdk');

function projectRefs(csproj) {
  const out = [];
  for (const m of read(csproj).matchAll(/<ProjectReference\s+[^>]*Include\s*=\s*"([^"]+)"/g)) {
    out.push(path.resolve(path.dirname(csproj), m[1].replace(/\\/g, '/')));
  }
  return out;
}

function findCsprojs(root) {
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH && !IGNORED_DIRS.has(e.name)) walk(path.join(dir, e.name), depth + 1);
      } else if (e.name.toLowerCase().endsWith('.csproj')) out.push(path.join(dir, e.name));
    }
  };
  walk(root, 0);
  return out.sort();
}

// argv base de `dotnet test`. Contrato público (Fase 7 monta o filtro de testes a partir dele).
export function testArgv(testProject, artifactsDir) {
  return ['dotnet', 'test', testProject, '-nologo', '--artifacts-path', artifactsDir, '--logger', 'console;verbosity=minimal'];
}

function detect(file, { root }) {
  const top = path.resolve(root);
  let dir = path.dirname(path.resolve(file));
  while (within(dir, top)) {
    if (csprojIn(dir).length > 0) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function typecheck({ projectDir, artifactsDir }) {
  const [csproj] = csprojIn(projectDir);
  if (!csproj) return [];
  return [{
    cwd: projectDir,
    argv: ['dotnet', 'build', csproj, '-nologo', '-v', 'q', '-clp:ErrorsOnly', '--artifacts-path', artifactsDir],
    label: 'dotnet build', reason: 'fallback: build do csproj afetado',
  }];
}

function tests({ projectDir, root, artifactsDir }) {
  const [csproj] = csprojIn(projectDir);
  if (!csproj) return [];
  let targets;
  if (isTestProject(csproj)) targets = [csproj];
  else {
    targets = findCsprojs(path.resolve(root ?? projectDir))
      .filter((p) => isTestProject(p) && projectRefs(p).some((r) => same(r, csproj)));
  }
  return targets.map((t) => ({
    cwd: path.dirname(t), argv: testArgv(t, artifactsDir),
    label: 'dotnet test', reason: same(t, csproj) ? 'fallback: projeto de teste alterado' : 'fallback: projeto de teste referencia o alterado',
  }));
}

// Nome do teste que falhou: "Failed X" (en), "Com falha X" (pt-BR) ou "X [FAIL]" (xUnit).
const FAILED_RE = /^\s*(Failed|Com falha)\s+\S/;

function failures(command, { stdout = '', stderr = '' } = {}) {
  const lines = `${stdout}\n${stderr}`.split('\n');
  const out = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/error (CS|MSB)\d+/.test(l)) {
      if (!seen.has(l)) { seen.add(l); out.push(l); }
    } else if (FAILED_RE.test(l)) {
      out.push(l);
      for (const n of lines.slice(i + 1, i + 4)) if (n.trim() && !/^\s+at /.test(n)) out.push(n);
    }
  }
  return out;
}

export default { id: 'dotnet', extensions: EXTENSIONS, detect, typecheck, tests, failures };
