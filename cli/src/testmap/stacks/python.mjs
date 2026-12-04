// Módulo de stack Python do testmap. Interface documentada em ./common.mjs.
// Cobertura real por ARQUIVO de teste: `coverage run -m pytest <arquivo>` + `coverage json`, no ambiente do
// projeto (`uv run`/`poetry run` pelo lockfile, senão `python -m coverage`). Dados e relatório vão para o
// tmp; `-p no:cacheprovider` evita o .pytest_cache. Sem python/coverage → heurístico, com aviso.
import { DEFAULTS } from '../../../../plugins/aidevkit-core/hooks/lib/config.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { MANIFESTS, pythonRunner } from '../../../../plugins/aidevkit-core/hooks/lib/verifiers/python.mjs';
import { stackTestEntries } from '../../../../plugins/aidevkit-core/hooks/lib/test-commands.mjs';
import { parseCoveragePy } from '../coveragepy.mjs';
import {
  firstLine, readText, safeRun, timeoutMs,
} from './common.mjs';
import { createFileStack, versionIn } from './file-stack.mjs';

export const id = 'python';
// Sem chave de config própria (o schema da config não a tem): mesmo teto das coletas .NET/TS.
export const COVERAGE_TIMEOUT_SEC = DEFAULTS.testmap.python.coverageTimeoutSec;
const NO_COVERAGE = /No module named '?coverage'?|coverage: (command )?not found|Failed to spawn: `?coverage`?/i;

const base = createFileStack({ id, manifests: MANIFESTS });
export const { detect, discoverTests } = base;

// argv que roda o coverage no ambiente do projeto.
export function coverageArgv(projectDir) {
  const { kind, prefix } = pythonRunner(projectDir);
  return kind === 'python' ? ['python', '-m', 'coverage'] : [...prefix, 'coverage'];
}

const failed = (warning, durationMs = 0) => ({ covers: [], durationMs, ok: false, warning });
const isTestFile = (rel) => stackTestEntries(id, { rel, projectRoot: '.' }).length > 0;

export async function collect({ project, tests, root, config, run, tmp }) {
  const projectDir = path.join(root, project.root);
  const cov = coverageArgv(projectDir);
  const limit = timeoutMs(config?.testmap?.python?.coverageTimeoutSec, COVERAGE_TIMEOUT_SEC);
  const outDir = path.join(tmp, 'python', project.id.replace(/[^\w.-]/g, '_'));
  fs.mkdirSync(outDir, { recursive: true });
  const out = new Map();
  let fatal = null;
  for (const [n, test] of tests.entries()) {
    if (fatal) { out.set(test.id, failed(fatal)); continue; }
    const data = path.join(outDir, `${n}.coverage`);
    const report = path.join(outDir, `${n}.json`);
    const file = path.relative(projectDir, path.join(root, test.file)).split(path.sep).join('/');
    const r = await safeRun(run, [...cov, 'run', `--data-file=${data}`, '-m', 'pytest', '-q', '-p', 'no:cacheprovider', file], { cwd: projectDir, timeoutMs: limit });
    const log = `${r.stdout}\n${r.stderr}`;
    if (r.missing) {
      fatal = `${cov[0]} não encontrado; instale Python${cov[0] === 'python' ? '' : ` e ${cov[0]}`} (o testmap de ${project.root} usa o heurístico)`;
      out.set(test.id, failed(fatal));
      continue;
    }
    if (NO_COVERAGE.test(log)) {
      fatal = `instale coverage no ambiente de ${project.root} (pip install coverage); sem ele o testmap usa o heurístico`;
      out.set(test.id, failed(fatal, r.durationMs));
      continue;
    }
    if (r.code !== 0) {
      out.set(test.id, failed(`pytest falhou em ${test.file} (código ${r.code ?? 'timeout'}: ${firstLine(r.stderr, r.stdout)}); usando o heurístico`, r.durationMs));
      continue;
    }
    const j = await safeRun(run, [...cov, 'json', `--data-file=${data}`, '-o', report, '-q'], { cwd: projectDir, timeoutMs: limit });
    const text = j.code === 0 ? readText(report) : null;
    if (text === null) {
      out.set(test.id, failed(`coverage json não gerou o relatório de ${test.file}; usando o heurístico`, r.durationMs));
      continue;
    }
    try {
      const covers = parseCoveragePy(text, { root, projectDir }).filter((c) => !isTestFile(c.file));
      out.set(test.id, { covers, durationMs: r.durationMs, ok: true });
    } catch (e) {
      out.set(test.id, failed(`${e.message} (${test.file})`, r.durationMs));
    }
  }
  return out;
}

// Versões do python e do coverage do primeiro projeto (vão em testmap.tools e invalidam o cache).
export async function toolVersions({ projects = [], root, run }) {
  if (projects.length === 0 || typeof run !== 'function') return {};
  const projectDir = path.join(root, projects[0].root);
  const { kind, prefix } = pythonRunner(projectDir);
  const py = kind === 'python' ? ['python', '--version'] : [...prefix, 'python', '--version'];
  const versions = {};
  const p = await safeRun(run, py, { cwd: projectDir, timeoutMs: 30000 });
  const pv = p.code === 0 ? versionIn(`${p.stdout} ${p.stderr}`) : null;
  if (pv) versions.python = pv;
  const c = await safeRun(run, [...coverageArgv(projectDir), '--version'], { cwd: projectDir, timeoutMs: 30000 });
  const cv = c.code === 0 ? versionIn(c.stdout) : null;
  if (cv) versions.coverage = cv;
  return versions;
}
