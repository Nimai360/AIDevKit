// Módulo de stack .NET do testmap. Interface documentada em ./common.mjs.
// Granularidade: uma execução de cobertura por CLASSE de teste (research.md D1), com
// `dotnet-coverage collect -f cobertura` (D2) sobre `dotnet test --no-build --filter`.
import path from 'node:path';
import { stripComments } from '../../../../plugins/deviakit-core/hooks/lib/test-heuristic.mjs';
import { DEFAULTS } from '../../../../plugins/deviakit-core/hooks/lib/config.mjs';
import { parseCobertura } from '../cobertura.mjs';
import {
  firstLine, isUnder, readText, safeRun, timeoutMs, toRel, walkFiles,
} from './common.mjs';

export const id = 'dotnet';
export const COVERAGE_TOOL = 'dotnet-coverage';
export const COVERAGE_VERSION = '18.12.0';
export const INSTALL_HINT = `dotnet tool install -g ${COVERAGE_TOOL} --version ${COVERAGE_VERSION}`;

const TEST_SDK = 'Microsoft.NET.Test.Sdk';
const TEST_ATTRIBUTE = /\[\s*(?:[\w.]+\.)?(?:Fact|Theory|Test|TestMethod|TestCase|TestCaseSource)\b/;
const TOOL_NAME = /^[A-Za-z0-9._-]+$/;
const FILTER_PREFIX = 'FullyQualifiedName~';

const posix = (p) => p.replace(/\\/g, '/');
const sameFile = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function projectReferences(csproj) {
  const text = readText(csproj) ?? '';
  const out = [];
  for (const m of text.matchAll(/<ProjectReference\s+[^>]*Include\s*=\s*"([^"]+)"/g)) {
    out.push(path.resolve(path.dirname(csproj), posix(m[1])));
  }
  return out;
}

// Fecho transitivo: o teste cobre código da biblioteca que a biblioteca referenciada usa.
function transitiveReferences(csproj, known) {
  const seen = new Map();
  const visit = (file) => {
    for (const ref of projectReferences(file)) {
      const hit = known.find((k) => sameFile(k, ref));
      if (!hit || seen.has(hit)) continue;
      seen.set(hit, true);
      visit(hit);
    }
  };
  visit(csproj);
  return [...seen.keys()].sort();
}

export function detect(root) {
  const csprojs = walkFiles(root).filter((f) => f.toLowerCase().endsWith('.csproj'));
  const projects = [];
  for (const csproj of csprojs) {
    if (!(readText(csproj) ?? '').includes(TEST_SDK)) continue;
    const refs = transitiveReferences(csproj, csprojs).map((r) => toRel(root, r));
    const manifest = toRel(root, csproj);
    projects.push({
      id: `dotnet:${manifest}`,
      stack: 'dotnet',
      root: toRel(root, path.dirname(csproj)),
      manifest,
      references: refs,
      sourceRoots: [...new Set(refs.map((r) => path.posix.dirname(r)))],
    });
  }
  return projects.sort((a, b) => a.id.localeCompare(b.id));
}

// Troca o conteúdo de strings por "" para que chaves e palavras-chave dentro delas não atrapalhem.
const maskStrings = (text) => text
  .replace(/@"(?:[^"]|"")*"/g, '""')
  .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
  .replace(/'(?:[^'\\\n]|\\.)'/g, "''");

function matchingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return text.length;
}

// Classes de topo com ao menos um método de teste: [{fqn, name}]. Classe aninhada pertence à de fora
// (o filtro `~Ns.Externa` já a alcança).
export function testClassesIn(text) {
  const clean = maskStrings(stripComments(text));
  const namespaces = [...clean.matchAll(/\bnamespace\s+([\w.]+)/g)].map((m) => ({ at: m.index, name: m[1] }));
  const found = [];
  let until = -1;
  for (const m of clean.matchAll(/\bclass\s+([A-Za-z_]\w*)/g)) {
    if (m.index < until) continue;
    const open = clean.indexOf('{', m.index);
    if (open === -1) continue;
    until = matchingBrace(clean, open);
    if (!TEST_ATTRIBUTE.test(clean.slice(open, until))) continue;
    const ns = namespaces.filter((n) => n.at < m.index).at(-1)?.name;
    found.push({ name: m[1], fqn: ns ? `${ns}.${m[1]}` : m[1] });
  }
  return found;
}

export function discoverTests(project, root) {
  const byFqn = new Map();
  for (const file of walkFiles(path.join(root, project.root))) {
    if (!file.endsWith('.cs')) continue;
    const rel = toRel(root, file);
    for (const { name, fqn } of testClassesIn(readText(file) ?? '')) {
      const entry = byFqn.get(fqn) ?? {
        id: `dotnet:${fqn}`, className: name, files: [], filter: `${FILTER_PREFIX}${fqn}`,
      };
      entry.files.push(rel);
      byFqn.set(fqn, entry);
    }
  }
  return [...byFqn.values()]
    .map((e) => ({ ...e, file: e.files[0] }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

const quote = (arg) => (/\s/.test(arg) ? `"${arg}"` : arg);

function failAll(tests, warning) {
  return new Map(tests.map((t) => [t.id, { covers: [], durationMs: 0, ok: false, warning }]));
}

const fileSafe = (name) => name.replace(/[^A-Za-z0-9_.-]/g, '_');

export async function collect({ project, tests, root, config, run, tmp }) {
  const settings = config?.testmap?.dotnet ?? {};
  const tool = TOOL_NAME.test(settings.coverageTool ?? '') ? settings.coverageTool : DEFAULTS.testmap.dotnet.coverageTool;
  const limit = timeoutMs(settings.coverageTimeoutSec, DEFAULTS.testmap.dotnet.coverageTimeoutSec);
  const cwd = path.join(root, project.root);
  const testProject = path.join(root, project.manifest);
  const artifacts = path.join(tmp, 'dotnet-artifacts');

  const buildArgv = [
    'dotnet', 'build', testProject, '-nologo', '-v', 'q', '-clp:ErrorsOnly', '--artifacts-path', artifacts,
  ];
  const build = await safeRun(run, buildArgv, { cwd, timeoutMs: limit });
  if (build.missing) return failAll(tests, 'dotnet não encontrado no PATH; sem ele o testmap usa só o heurístico');
  if (build.code !== 0) {
    const why = firstLine(build.stdout, build.stderr);
    return failAll(tests, `build do projeto de teste falhou (${project.manifest}): ${why || `código ${build.code}`}`);
  }

  const out = new Map();
  // Só código das bibliotecas referenciadas; sem referências, tudo que não é do próprio projeto de teste.
  const roots = project.sourceRoots ?? [];
  const keep = (rel) => (roots.length > 0 ? roots.some((d) => isUnder(rel, d)) : !isUnder(rel, project.root));
  for (const test of tests) {
    const report = path.join(tmp, 'cobertura', `${fileSafe(test.id.replace(/^dotnet:/, ''))}.xml`);
    const inner = ['dotnet', 'test', testProject, '--no-build', '--artifacts-path', artifacts, '--filter', test.filter]
      .map(quote).join(' ');
    const r = await safeRun(run, [tool, 'collect', '-f', 'cobertura', '-o', report, inner], { cwd, timeoutMs: limit });
    if (r.missing) {
      const warning = `${tool} não encontrado; instale com: ${INSTALL_HINT}`;
      for (const [k, v] of failAll(tests.filter((t) => !out.has(t.id)), warning)) out.set(k, v);
      break;
    }
    const fail = (warning) => out.set(test.id, { covers: [], durationMs: r.durationMs, ok: false, warning });
    if (r.code !== 0) {
      fail(`testes de ${test.className} falharam (código ${r.code ?? 'timeout'}); usando o heurístico`);
      continue;
    }
    const xml = readText(report);
    if (xml === null) { fail(`${tool} não gerou a cobertura de ${test.className}; usando o heurístico`); continue; }
    try {
      const covers = parseCobertura(xml, { root }).filter((c) => keep(c.file));
      out.set(test.id, { covers, durationMs: r.durationMs, ok: true });
    } catch (e) {
      fail(`${e.message} (${test.className})`);
    }
  }
  return out;
}

export function toolVersions() {
  return { [COVERAGE_TOOL]: COVERAGE_VERSION };
}
