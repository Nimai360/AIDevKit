// Apoio dos testes do testmap: cópia das fixtures para um diretório temporário e um runner falso
// que imita a ferramenta real (dotnet build, dotnet-coverage collect, vitest run --coverage) gravando
// os arquivos de cobertura da fixture onde a ferramenta gravaria. Os arquivos gravados citam
// `/work/<caminho>`; aqui `/work` vira a raiz temporária.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES = path.dirname(fileURLToPath(import.meta.url));
export const DOTNET = path.join(FIXTURES, 'dotnet');
export const TS = path.join(FIXTURES, 'ts');

export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(source, target);
    else fs.copyFileSync(source, target);
  }
}

// Pacote falso em node_modules: o suficiente para `localBin` achar o bin.
export function stubPackage(dir, name, version, bin) {
  const pkgDir = path.join(dir, 'node_modules', name);
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name, version, bin: { [name]: bin } }));
  fs.writeFileSync(path.join(pkgDir, bin), '');
  return path.join(pkgDir, bin);
}

// Raiz temporária com src/ e tests/ (.NET) e web/ (TS) lado a lado, como no testmap.
export function makeRoot({ dotnet = true, ts = true, vitest = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-testmap-'));
  if (dotnet) {
    copyTree(path.join(DOTNET, 'src'), path.join(root, 'src'));
    copyTree(path.join(DOTNET, 'tests'), path.join(root, 'tests'));
  }
  if (ts) {
    copyTree(path.join(TS, 'web'), path.join(root, 'web'));
    if (vitest) stubPackage(path.join(root, 'web'), 'vitest', '5.1.1', 'vitest.mjs');
  }
  return root;
}

export const slash = (p) => p.replace(/\\/g, '/');

function coverageText(file, root) {
  return fs.readFileSync(file, 'utf8').split('/work').join(slash(root));
}

function argOf(argv, prefix) {
  const hit = argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

// Runner falso. `calls` acumula os argv recebidos; `missing` simula ferramenta ausente (ENOENT);
// `failing` lista trechos de nome de teste cuja execução devolve código 1.
export function fakeRunner(root, { missing = [], failing = [], durationMs = 100, onCall } = {}) {
  const calls = [];
  const run = async (argv, options = {}) => {
    calls.push({ argv, cwd: options.cwd ?? null });
    if (onCall) onCall(argv);
    const exe = path.basename(argv[0]).replace(/\.exe$/, '');
    if (missing.includes(exe)) {
      const error = new Error(`spawn ${exe} ENOENT`);
      error.code = 'ENOENT';
      throw error;
    }
    const joined = argv.join(' ');
    const bad = failing.some((part) => joined.includes(part));
    if (exe === 'dotnet') return { code: 0, stdout: '', stderr: '', durationMs };
    if (exe === 'dotnet-coverage') {
      const out = argv[argv.indexOf('-o') + 1];
      const fqn = path.basename(out, '.xml');
      const cls = fqn.split('.').pop();
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, coverageText(path.join(DOTNET, 'coverage', `${cls}.cobertura.xml`), root));
      return { code: bad ? 1 : 0, stdout: '', stderr: '', durationMs };
    }
    const dir = argOf(argv, '--coverage.reportsDirectory=') ?? argOf(argv, '--coverageDirectory=');
    if (dir) {
      const testFile = argv.find((a) => /\.test\.ts$/.test(a));
      const name = path.basename(testFile, '.ts');
      fs.mkdirSync(dir, { recursive: true });
      const text = coverageText(path.join(TS, 'coverage', `${name}.json`), root);
      fs.writeFileSync(path.join(dir, 'coverage-final.json'), text);
      return { code: bad ? 1 : 0, stdout: '', stderr: '', durationMs };
    }
    return { code: 0, stdout: '', stderr: '', durationMs };
  };
  return { run, calls };
}
