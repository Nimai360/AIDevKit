// Módulo de stack TypeScript/JavaScript do testmap. Interface documentada em ./common.mjs.
// Granularidade: uma execução de cobertura por ARQUIVO de teste (research.md D1/D3), com vitest
// (preferido) ou jest. Nada é instalado no projeto do usuário: runner e pacote de cobertura precisam
// estar em node_modules; do contrário a entrada cai no heurístico, com aviso.
import fs from 'node:fs';
import path from 'node:path';
import { localBin } from '../../../../plugins/aidevkit-core/hooks/lib/verifiers/node.mjs';
import { DEFAULTS } from '../../../../plugins/aidevkit-core/hooks/lib/config.mjs';
import { parseIstanbul } from '../istanbul.mjs';
import {
  firstLine, readText, safeRun, timeoutMs, toRel, walkFiles,
} from './common.mjs';

export const id = 'ts';

const RUNNERS = ['vitest', 'jest'];
const TEST_FILE = /\.(test|spec)\.(ts|tsx|js|jsx|mts)$/;
const MISSING_COVERAGE = new RegExp(
  "Cannot find dependency '@vitest/coverage-[\\w-]+'|MISSING DEPENDENCY|Failed to load url @vitest/coverage",
);

function readPackage(dir) {
  try { return JSON.parse(readText(path.join(dir, 'package.json')) ?? ''); } catch { return null; }
}

// Runner do projeto: `ts.runner` explícito vence; `auto` = vitest, senão jest (dependências ou script test).
// Sem nenhum → {runner: null, warning}.
export function detectRunner(dir, { config } = {}) {
  const wanted = config?.testmap?.ts?.runner;
  if (RUNNERS.includes(wanted)) return { runner: wanted };
  const pkg = readPackage(dir);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const script = typeof pkg?.scripts?.test === 'string' ? pkg.scripts.test : '';
  const runner = RUNNERS.find((r) => r in deps || new RegExp(`\\b${r}\\b`).test(script));
  if (runner) return { runner };
  return { runner: null, warning: `nenhum runner de testes (vitest ou jest) encontrado em ${dir}` };
}

export function detect(root, { config } = {}) {
  const projects = [];
  for (const file of walkFiles(root)) {
    if (path.basename(file) !== 'package.json') continue;
    const dir = path.dirname(file);
    const { runner } = detectRunner(dir, { config });
    if (!runner) continue;
    const rel = toRel(root, dir) || '.';
    const src = fs.existsSync(path.join(dir, 'src')) ? (rel === '.' ? 'src' : `${rel}/src`) : rel;
    projects.push({
      id: `ts:${rel}`, stack: 'ts', root: rel, manifest: toRel(root, file), references: [], sourceRoots: [src], runner,
    });
  }
  return projects.sort((a, b) => a.id.localeCompare(b.id));
}

export function discoverTests(project, root) {
  return walkFiles(path.join(root, project.root))
    .map((f) => toRel(root, f))
    .filter((rel) => TEST_FILE.test(rel))
    .map((rel) => ({ id: `ts:${rel}`, file: rel, files: [rel], filter: rel }));
}

// Versão instalada de um pacote (subindo a partir de `dir`), ou null.
function installedVersion(dir, name) {
  let current = path.resolve(dir);
  for (;;) {
    const version = readPackage(path.join(current, 'node_modules', name))?.version;
    if (typeof version === 'string') return version;
    const up = path.dirname(current);
    if (up === current) return null;
    current = up;
  }
}

const escapePattern = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// O processo roda com cwd = diretório do projeto (runner da Fase 4): vitest e jest comparam o filtro ao
// caminho relativo a ele, então o arquivo de teste vai relativo ao projeto e `--root`/`--rootDir` são dispensáveis.
function collectArgv({ runner, bin, test, root, projectDir, outDir }) {
  const file = path.relative(projectDir, path.join(root, test.file)).split(path.sep).join('/');
  if (runner === 'vitest') {
    return [
      process.execPath, bin, 'run', file,
      '--coverage.enabled', '--coverage.provider=v8', '--coverage.reporter=json',
      `--coverage.reportsDirectory=${outDir}`, '--coverage.all=false',
    ];
  }
  return [
    process.execPath, bin, escapePattern(file),
    '--coverage', '--coverageReporters=json', `--coverageDirectory=${outDir}`, '--ci',
  ];
}

const failed = (warning, durationMs = 0) => ({ covers: [], durationMs, ok: false, warning });

export async function collect({ project, tests, root, config, run, tmp }) {
  const projectDir = path.join(root, project.root);
  const { runner } = detectRunner(projectDir, { config });
  const bin = runner ? localBin(projectDir, runner) : null;
  const out = new Map();
  if (!bin) {
    const name = runner ?? 'vitest/jest';
    const warning = `${name} não instalado em ${project.root}; rode npm install (o testmap usa o heurístico)`;
    for (const t of tests) out.set(t.id, failed(warning));
    return out;
  }
  const limit = timeoutMs(config?.testmap?.ts?.coverageTimeoutSec, DEFAULTS.testmap.ts.coverageTimeoutSec);
  for (const [n, test] of tests.entries()) {
    const outDir = path.join(tmp, 'ts', String(n));
    const argv = collectArgv({ runner, bin, test, root, projectDir, outDir });
    const r = await safeRun(run, argv, { cwd: projectDir, timeoutMs: limit });
    const log = `${r.stdout}\n${r.stderr}`;
    if (MISSING_COVERAGE.test(log)) {
      const version = installedVersion(projectDir, 'vitest') ?? 'a mesma versão do vitest';
      const warning = `instale @vitest/coverage-v8@${version} no projeto (devDependency); `
        + 'sem ele o testmap usa o heurístico';
      out.set(test.id, failed(warning, r.durationMs));
      continue;
    }
    if (r.missing || r.code !== 0) {
      const code = `código ${r.code ?? 'timeout'}: ${firstLine(r.stderr, r.stdout)}`;
      const why = r.missing ? 'executável não encontrado' : code;
      out.set(test.id, failed(`${runner} falhou em ${test.file} (${why}); usando o heurístico`, r.durationMs));
      continue;
    }
    const report = readText(path.join(outDir, 'coverage-final.json'));
    if (report === null) {
      out.set(test.id, failed(`${runner} não gerou a cobertura de ${test.file}; usando o heurístico`, r.durationMs));
      continue;
    }
    try {
      const covers = parseIstanbul(report, { root }).filter((c) => !TEST_FILE.test(c.file));
      out.set(test.id, { covers, durationMs: r.durationMs, ok: true });
    } catch (e) {
      out.set(test.id, failed(`${e.message} (${test.file})`, r.durationMs));
    }
  }
  return out;
}

export function toolVersions({ projects = [], root }) {
  const versions = {};
  for (const p of projects) {
    const dir = path.join(root, p.root);
    const runner = p.runner ?? detectRunner(dir).runner;
    const version = runner ? installedVersion(dir, runner) : null;
    if (version) versions[runner] = version;
  }
  return versions;
}
