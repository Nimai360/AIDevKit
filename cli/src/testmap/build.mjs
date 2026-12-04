// Orquestrador do testmap: detecta projetos, descobre testes, reaproveita o que não mudou (hash),
// coleta cobertura do resto pelos módulos de stack e grava `.aidevkit/testmap.json` de forma
// atômica, só quando o conteúdo (exceto `generatedAt`) muda. Nunca escreve fora de `.aidevkit/` e do tmp.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { declaredSymbols, referencingTests } from '../../../plugins/aidevkit-core/hooks/lib/test-heuristic.mjs';
import { loadTestmap, validateTestmap } from '../../../plugins/aidevkit-core/hooks/lib/testmap.mjs';
import * as dotnet from './stacks/dotnet.mjs';
import * as ts from './stacks/ts.mjs';
import * as python from './stacks/python.mjs';
import * as go from './stacks/go.mjs';
import * as rust from './stacks/rust.mjs';
import * as java from './stacks/java.mjs';
import * as php from './stacks/php.mjs';
import * as ruby from './stacks/ruby.mjs';
import { defaultRun, readText, toRel, walkFiles } from './stacks/common.mjs';

const CODE_FILE = /\.(cs|ts|tsx|js|jsx|mts|cts|mjs|cjs|py|go|rs|java|kt|php|rb)$/;
export const DEFAULT_STACKS = [dotnet, ts, python, go, rust, java, php, ruby];
const stableJson = (value) => JSON.stringify(value, (_, v) => (
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
    : v
));

function hashFile(file) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return null; }
}

// sha256 dos testes e do código-fonte dos projetos (a base do cache incremental).
function hashSources(root, units) {
  const files = new Set();
  for (const { project, tests } of units) {
    for (const t of tests) for (const f of t.files ?? [t.file]) files.add(f);
    for (const dir of project.sourceRoots ?? []) {
      for (const abs of walkFiles(path.join(root, dir))) if (CODE_FILE.test(abs)) files.add(toRel(root, abs));
    }
  }
  const sources = {};
  for (const rel of [...files].sort()) {
    const hash = hashFile(path.join(root, rel));
    if (hash) sources[rel] = { hash };
  }
  return sources;
}

// Entrada anterior ainda válida: testes e arquivos cobertos com o mesmo hash e as mesmas ferramentas.
function reusable(previous, test, sources, tools) {
  if (!previous) return null;
  // Só as ferramentas do stack do teste: trocar o vitest não invalida a cobertura do .NET.
  if (Object.entries(tools).some(([name, version]) => previous.tools?.[name] !== version)) return null;
  const old = previous.tests.find((t) => t.id === test.id);
  if (!old || old.source !== 'coverage' || old.filter !== test.filter) return null;
  const same = (file) => sources[file] && previous.sources[file]?.hash === sources[file].hash;
  const files = [...(test.files ?? [test.file]), ...old.covers.map((c) => c.file)];
  return files.every(same) ? old : null;
}

// Heurístico de reserva (T004): arquivos de código cujos símbolos o teste cita.
function heuristicCovers(root, test, symbolsByFile) {
  const text = (test.files ?? [test.file]).map((f) => readText(path.join(root, f)) ?? '').join('\n');
  const covers = [];
  for (const [file, symbols] of symbolsByFile) {
    const cited = referencingTests({ symbols, testFiles: [{ file: test.file, text }] });
    if (cited.size > 0) covers.push({ file, methods: [] });
  }
  return covers;
}

function symbolsOf(root, project, sources) {
  const map = new Map();
  for (const dir of project.sourceRoots ?? []) {
    for (const abs of walkFiles(path.join(root, dir))) {
      const rel = toRel(root, abs);
      if (!sources[rel] || !CODE_FILE.test(rel)) continue;
      map.set(rel, declaredSymbols(rel, readText(abs) ?? ''));
    }
  }
  return map;
}

const tidyCovers = (covers, sources) => covers
  .filter((c) => sources[c.file])
  .map((c) => ({ file: c.file, methods: [...new Set(c.methods ?? [])].sort() }))
  .sort((a, b) => a.file.localeCompare(b.file));

function entryOf(test, project, { source, covers, durationMs }) {
  const entry = { id: test.id, project: project.id, file: test.file };
  if ((test.files ?? []).length > 1) entry.files = test.files;
  Object.assign(entry, { filter: test.filter, source });
  if (Number.isFinite(durationMs) && durationMs >= 0) entry.durationMs = Math.round(durationMs);
  entry.covers = covers;
  return entry;
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, text, 'utf8');
    fs.renameSync(temp, file);
  } catch (e) {
    fs.rmSync(temp, { force: true });
    throw new Error(`não foi possível gravar ${path.basename(file)}: ${e.message}`, { cause: e });
  }
}

export async function buildTestmap({
  root, config = {}, stacks = DEFAULT_STACKS, run = defaultRun(), now = new Date(), force = false,
}) {
  const warnings = [];
  const modules = Array.isArray(stacks) ? stacks : Object.values(stacks);
  const units = [];
  for (const module of modules) {
    for (const project of module.detect(root, { config })) {
      units.push({ module, project, tests: module.discoverTests(project, root) });
    }
  }
  const stats = { collected: 0, cached: 0, heuristicOnly: 0 };
  const file = path.join(root, '.aidevkit', 'testmap.json');
  if (units.length === 0) {
    warnings.push('nenhum projeto de teste (.NET, TS, Python, Go, Rust, Java, PHP ou Ruby) encontrado; o testmap não foi gerado');
    return { testmap: null, written: false, warnings, stats };
  }

  const sources = hashSources(root, units);
  const previous = force ? null : loadTestmap({ root }).testmap;
  const tools = {};
  const toolsOf = new Map();
  for (const module of modules) {
    const mine = units.filter((u) => u.module === module).map((u) => u.project);
    // python/go executam a ferramenta via `run` (async) e devolvem {} sem projeto do stack.
    const versions = (await module.toolVersions?.({ projects: mine, root, config, run })) ?? {};
    toolsOf.set(module, versions);
    Object.assign(tools, versions);
  }

  let tmp = null;
  const entries = [];
  try {
    for (const unit of units) {
      const { module, project, tests } = unit;
      const fresh = [];
      for (const test of tests) {
        const old = reusable(previous, test, sources, toolsOf.get(module));
        if (old) { entries.push(old); stats.cached += 1; } else fresh.push(test);
      }
      if (fresh.length === 0) continue;
      tmp ??= fs.mkdtempSync(path.join(os.tmpdir(), 'aidevkit-testmap-'));
      let results;
      try {
        results = await module.collect({ project, tests: fresh, root, config, run, tmp });
      } catch (e) {
        const warning = `coleta de ${project.id} falhou: ${e.message}`;
        const failure = { covers: [], durationMs: 0, ok: false, warning };
        results = new Map(fresh.map((t) => [t.id, failure]));
      }
      stats.collected += fresh.length;
      let symbols = null;
      for (const test of fresh) {
        const got = results.get(test.id);
        if (got?.ok) {
          const covers = tidyCovers(got.covers, sources);
          entries.push(entryOf(test, project, { source: 'coverage', covers, durationMs: got.durationMs }));
          continue;
        }
        if (got?.warning) warnings.push(got.warning);
        symbols ??= symbolsOf(root, project, sources);
        const covers = tidyCovers(heuristicCovers(root, test, symbols), sources);
        entries.push(entryOf(test, project, { source: 'heuristic', covers }));
      }
    }
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }

  entries.sort((a, b) => a.id.localeCompare(b.id));
  stats.heuristicOnly = entries.filter((e) => e.source === 'heuristic').length;
  const testmap = {
    version: 1,
    generatedAt: new Date(now).toISOString(),
    commit: null,
    tools,
    projects: units.map((u) => u.project).sort((a, b) => a.id.localeCompare(b.id)),
    tests: entries,
    sources,
  };
  const valid = validateTestmap(testmap);
  if (!valid.ok) throw new Error(`testmap gerado é inválido (${valid.errors[0]}); isto é um defeito do aidevkit`);

  const unique = [...new Set(warnings)];
  if (previous && stableJson({ ...previous, generatedAt: '' }) === stableJson({ ...testmap, generatedAt: '' })) {
    return { testmap: previous, written: false, warnings: unique, stats };
  }
  writeAtomic(file, `${JSON.stringify(testmap, null, 2)}\n`);
  return { testmap, written: true, warnings: unique, stats };
}
