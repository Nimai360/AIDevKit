// Utilitários dos módulos de stack e do orquestrador (build.mjs). Os stacks por manifesto
// (python, go, rust, java, php, ruby) partem de ./file-stack.mjs.
//
// Interface do módulo de stack:
//   id                                      'dotnet' | 'ts' | 'python' | 'go' | 'rust' | 'java' | 'php' | 'ruby'
//                                           (rótulo de projects[].stack no testmap)
//   detect(root, {config}) -> projects[]    projetos de teste; cada um com id, stack, root, manifest,
//                                           references, sourceRoots (caminhos relativos a root, com "/")
//   discoverTests(project, root) -> [{id, file, files, filter, ...}]
//   async collect({project, tests, root, config, run, tmp})
//                                        -> Map<testId, {covers, durationMs, ok, warning?}>
//   [async] toolVersions({projects, root, config, run}) -> {nome: versão}  (vai em testmap.tools; invalida o cache)
// `run(argv, {cwd, timeoutMs}) -> {code, stdout, stderr, durationMs}` é injetável; lançar com
// `code: 'ENOENT'` (ou devolver `notFound: true`) significa ferramenta ausente. Nenhum módulo
// escreve fora de `tmp` nem no projeto do usuário.
import fs from 'node:fs';
import path from 'node:path';
import { createRunner } from '../../lib/exec.mjs';

export const SKIPPED_DIRS = new Set([
  'node_modules', '.git', 'bin', 'obj', 'dist', 'coverage', '.aidevkit',
  'vendor', 'target', '__pycache__', '.venv', 'venv', '.gradle', '.pytest_cache',
]);

export const toRel = (root, file) => path.relative(root, file).replace(/\\/g, '/');

// Arquivos (caminhos absolutos, ordenados) sob `dir`, sem pastas de build/dependências.
export function walkFiles(dir, { maxDepth = 8 } = {}) {
  const out = [];
  const walk = (current, depth) => {
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(current, e.name);
      if (e.isDirectory()) {
        if (depth < maxDepth && !SKIPPED_DIRS.has(e.name)) walk(full, depth + 1);
      } else out.push(full);
    }
  };
  walk(dir, 0);
  return out.sort();
}

export const isUnder = (rel, dir) => dir === '.' || dir === '' || rel === dir || rel.startsWith(`${dir}/`);

export const readText = (file) => {
  try { return fs.readFileSync(file, 'utf8').replace(/^﻿/, ''); } catch { return null; }
};

// `fallbackSec` = default da config (`DEFAULTS.testmap.<stack>.coverageTimeoutSec`), passado pelo módulo de stack.
export const timeoutMs = (sec, fallbackSec) => (Number.isFinite(sec) && sec > 0 ? sec : fallbackSec) * 1000;

// Executa via `run` sem lançar: ferramenta ausente vira {missing: true}.
export async function safeRun(run, argv, options) {
  try {
    const r = await run(argv, options);
    if (r?.notFound) return { missing: true, code: null, stdout: '', stderr: '', durationMs: 0 };
    return { code: r?.code ?? null, stdout: r?.stdout ?? '', stderr: r?.stderr ?? '', durationMs: r?.durationMs ?? 0 };
  } catch (e) {
    if (e?.code === 'ENOENT') return { missing: true, code: null, stdout: '', stderr: '', durationMs: 0 };
    return { code: null, stdout: '', stderr: String(e?.message ?? e), durationMs: 0 };
  }
}

// Runner padrão: `createRunner` de lib/exec.mjs (resolve .cmd/.exe no Windows) + duração medida.
// `cwd` vai para o runner (opção da Fase 4): os módulos de stack rodam as ferramentas no diretório do projeto.
export function defaultRun() {
  const runner = createRunner();
  return async (argv, { timeoutMs: limit, cwd } = {}) => {
    const started = Date.now();
    const r = await runner.run(argv[0], argv.slice(1), { timeoutMs: limit, cwd });
    return { ...r, durationMs: Date.now() - started };
  };
}

// Primeira linha útil da saída de uma ferramenta, para mensagens de aviso.
export function firstLine(...texts) {
  for (const t of texts) {
    const line = String(t ?? '').split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '');
    if (line) return line.slice(0, 200);
  }
  return '';
}
