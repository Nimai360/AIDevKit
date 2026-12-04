// Módulo de stack Go do testmap. Interface documentada em ./common.mjs.
// Teste = arquivo `*_test.go` (filtro = pacote). A cobertura é por PACOTE: `go test -coverprofile=<tmp>
// -coverpkg=./... <pacote>` roda uma vez por pacote e vale para todos os arquivos de teste dele;
// `-coverpkg=./...` conta também o código de outros pacotes do módulo que o teste exercita.
import { DEFAULTS } from '../../../../plugins/aidevkit-core/hooks/lib/config.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { MANIFESTS } from '../../../../plugins/aidevkit-core/hooks/lib/verifiers/go.mjs';
import { goModulePath, parseCoverprofile } from '../gocover.mjs';
import {
  firstLine, readText, safeRun, timeoutMs,
} from './common.mjs';
import { createFileStack, versionIn } from './file-stack.mjs';

export const id = 'go';
// Sem chave de config própria (o schema da config não a tem): mesmo teto das coletas .NET/TS.
export const COVERAGE_TIMEOUT_SEC = DEFAULTS.testmap.go.coverageTimeoutSec;

const base = createFileStack({ id, manifests: MANIFESTS });
export const { detect, discoverTests } = base;

const failed = (warning, durationMs = 0) => ({ covers: [], durationMs, ok: false, warning });

export async function collect({ project, tests, root, config, run, tmp }) {
  const projectDir = path.join(root, project.root);
  const modulePath = goModulePath(readText(path.join(projectDir, 'go.mod')));
  const limit = timeoutMs(config?.testmap?.go?.coverageTimeoutSec, COVERAGE_TIMEOUT_SEC);
  const outDir = path.join(tmp, 'go', project.id.replace(/[^\w.-]/g, '_'));
  fs.mkdirSync(outDir, { recursive: true });
  const byPackage = new Map();
  for (const t of tests) byPackage.set(t.filter, [...(byPackage.get(t.filter) ?? []), t]);
  const out = new Map();
  let fatal = null;
  for (const [n, [pkg, group]] of [...byPackage].entries()) {
    const setAll = (result) => { for (const t of group) out.set(t.id, result); };
    if (fatal) { setAll(failed(fatal)); continue; }
    const profile = path.join(outDir, `${n}.out`);
    const r = await safeRun(run, ['go', 'test', `-coverprofile=${profile}`, '-coverpkg=./...', pkg], { cwd: projectDir, timeoutMs: limit });
    const share = Math.round(r.durationMs / group.length);
    if (r.missing) {
      fatal = `go não encontrado; o testmap de ${project.root} usa o heurístico`;
      setAll(failed(fatal));
      continue;
    }
    if (r.code !== 0) {
      setAll(failed(`go test falhou em ${pkg} (código ${r.code ?? 'timeout'}: ${firstLine(r.stderr, r.stdout)}); usando o heurístico`, share));
      continue;
    }
    const text = readText(profile);
    if (text === null) {
      setAll(failed(`go test não gerou o coverprofile de ${pkg}; usando o heurístico`, share));
      continue;
    }
    try {
      const covers = parseCoverprofile(text, { modulePath, moduleRoot: project.root, root }).filter((c) => !c.file.endsWith('_test.go'));
      setAll({ covers, durationMs: share, ok: true });
    } catch (e) {
      setAll(failed(`${e.message} (${pkg})`, share));
    }
  }
  return out;
}

export async function toolVersions({ projects = [], root, run }) {
  if (projects.length === 0 || typeof run !== 'function') return {};
  const r = await safeRun(run, ['go', 'version'], { cwd: path.join(root, projects[0].root), timeoutMs: 30000 });
  const v = r.code === 0 ? versionIn(r.stdout) : null;
  return v ? { go: v } : {};
}
