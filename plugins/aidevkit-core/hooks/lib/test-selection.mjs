// Seleção dos testes afetados por arquivos alterados (research.md D6). Pura: só lê o disco
// (arquivos de teste, para o heurístico), nunca spawna nem escreve. Mesma função do H10,
// do `aidevkit tests-for` e do impact brief.
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULTS } from './config.mjs';
import { ageDays, indexTestmap, validateTestmap } from './testmap.mjs';
import { declaredSymbols, referencingTests, stripComments } from './test-heuristic.mjs';
import {
  FILE_STACKS, STACK_TEST_LABEL, buildDotnetTestArgv, buildStackTestArgv, buildTsTestArgv, pickTsRunner,
  stackTestEntries, toCommand,
} from './test-commands.mjs';
import { testArgv } from './verifiers/dotnet.mjs';
import {
  VERIFIERS, artifactsDirFor, fallbackTestCommands, resolveGroups,
} from './verifiers/index.mjs';

const FILTER_PREFIX = 'FullyQualifiedName~';
const SKIPPED_DIRS = new Set([
  'node_modules', '.git', 'bin', 'obj', 'dist', 'coverage', 'vendor', 'target', '__pycache__', '.venv', 'venv', '.gradle',
]);
const CODE_EXT = new Set([
  '.cs', '.razor', '.cshtml', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts',
  '.py', '.go', '.rs', '.java', '.kt', '.php', '.rb',
]);
const PROJECT_CONFIG = new RegExp(
  '(\\.(csproj|props|targets|sln|slnx|runsettings)|^(global|nuget)\\.(json|config)'
  + '|^(package|package-lock|tsconfig[\\w.-]*|packages\\.lock)\\.json|^(pnpm-lock\\.yaml|yarn\\.lock)'
  + '|^(vitest|vite|jest)\\.config\\.[\\w]+)$'
  // python, go, rust, java/kotlin, php e ruby.
  + '|^(pyproject\\.toml|setup\\.cfg|requirements[\\w.-]*\\.txt|uv\\.lock|poetry\\.lock|pytest\\.ini|tox\\.ini'
  + '|go\\.(mod|sum)|Cargo\\.(toml|lock)|pom\\.xml|(build|settings)\\.gradle(\\.kts)?|gradle\\.properties'
  + '|composer\\.(json|lock)|phpunit\\.xml(\\.dist)?|Gemfile(\\.lock)?|Rakefile|\\.rspec)$',
  'i',
);
const TS_TEST_FILE = /\.(test|spec)\.(ts|tsx|js|jsx|mts)$/;
const CS_TEST_ATTRIBUTE = /\[\s*(?:[\w.]+\.)?(?:Fact|Theory|Test|TestMethod|TestCase|TestCaseSource)\b/;
const ORIGIN_RANK = { changed: 0, coverage: 1, new: 2, heuristic: 3, project: 4 };

const toRel = (p) => p.replace(/\\/g, '/');
const under = (rel, dir) => dir === '.' || dir === '' || rel === dir || rel.startsWith(`${dir}/`);
const isArgv = (v) => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function defaultReadText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

// Arquivos (caminhos relativos a `dir`, com "/") sob `dir`, recursivo.
function defaultReaddir(dir) {
  const out = [];
  const walk = (abs, prefix) => {
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIPPED_DIRS.has(e.name)) walk(path.join(abs, e.name), `${prefix}${e.name}/`);
      } else out.push(`${prefix}${e.name}`);
    }
  };
  walk(dir, '');
  return out.sort();
}

function fallbackSelection(root, changedFiles, ctx, warnings) {
  const commands = fallbackTestCommands(resolveGroups(changedFiles, { root }), ctx);
  return { mode: 'fallback', commands, tests: [], perFile: {}, warnings };
}

const verifierIdOf = (rel) => VERIFIERS.find((v) => v.extensions.includes(path.extname(rel).toLowerCase()))?.id;
const stackId = (project) => (project.stack === 'ts' ? 'node' : project.stack);

// Classes de teste declaradas num .cs novo: `namespace` (de arquivo ou bloco) + `class X`.
function dotnetClasses(text) {
  const clean = stripComments(text);
  const ns = /^\s*namespace\s+([\w.]+)/m.exec(clean)?.[1] ?? '';
  const names = [...new Set([...clean.matchAll(/\bclass\s+([A-Za-z_]\w*)/g)].map((m) => m[1]))];
  return names.map((n) => (ns ? `${ns}.${n}` : n));
}

// Testes que um arquivo ainda fora do testmap declara (.NET: classes com atributo de teste; TS: *.test.*).
function newTestsIn(project, rel, read) {
  if (FILE_STACKS.includes(project.stack)) {
    return stackTestEntries(project.stack, { rel, projectRoot: project.root, read: () => read(rel) });
  }
  if (project.stack === 'ts') return TS_TEST_FILE.test(rel) ? [{ id: `ts:${rel}`, filter: rel }] : [];
  if (!rel.endsWith('.cs') || !CS_TEST_ATTRIBUTE.test(stripComments(read(rel)))) return [];
  return dotnetClasses(read(rel)).map((fqn) => ({ id: `dotnet:${fqn}`, filter: `${FILTER_PREFIX}${fqn}` }));
}

const classOf = (t) => (
  t.filter.startsWith(FILTER_PREFIX) ? t.filter.slice(FILTER_PREFIX.length) : t.id.replace(/^dotnet:/, '')
);

// Comando dos testes selecionados de um projeto. `widened`: virou projeto inteiro (por regra ou por limite);
// `warning`: o runner TS não está instalado e o chamador usa o fallback da Fase 3.
function projectCommand(project, tests, { whole, root, config, artifactsDir }) {
  const cwd = path.join(root, project.root);
  const estimatedMs = tests.reduce((sum, t) => sum + (t.durationMs ?? 0), 0) || undefined;
  if (project.stack === 'dotnet') {
    const manifest = path.join(root, project.manifest);
    const classes = tests.map(classOf);
    const filtered = whole ? null : buildDotnetTestArgv({ testProject: manifest, classes, config, artifactsDir });
    const argv = filtered ?? testArgv(manifest, artifactsDir);
    const reason = filtered ? plural(tests.length, 'classe', 'classes') : 'projeto inteiro';
    return { command: toCommand({ stack: 'dotnet', cwd, argv, reason, estimatedMs }), widened: !filtered };
  }
  if (FILE_STACKS.includes(project.stack)) return fileStackCommand(project, tests, { whole, cwd, root, estimatedMs });
  const runner = pickTsRunner(cwd, config?.testmap?.ts?.runner ?? DEFAULTS.testmap.ts.runner);
  // O runner roda com cwd = raiz do projeto e compara o filtro ao caminho relativo a ela.
  const files = whole ? [] : tests.map((t) => path.posix.relative(project.root, t.filter));
  const argv = runner ? buildTsTestArgv({ runner, projectDir: cwd, files }) : null;
  if (!argv) return { warning: `runner de testes não instalado em ${project.root}; usando o fallback da Fase 3` };
  const reason = whole ? 'projeto inteiro' : plural(tests.length, 'arquivo', 'arquivos');
  return { command: toCommand({ stack: 'ts', cwd, argv, reason, estimatedMs }), widened: whole };
}

// python/go/rust/java/php/ruby: filtro do testmap → argumento do runner (arquivo relativo ao projeto,
// pacote go ou FQN java). Sem runner no projeto → aviso e fallback, como no TS.
const PATH_FILTER_STACKS = new Set(['python', 'php', 'ruby', 'rust']);

function fileStackCommand(project, tests, { whole, cwd, root, estimatedMs }) {
  const filters = tests.map((t) => (PATH_FILTER_STACKS.has(project.stack) ? path.posix.relative(project.root, t.filter) : t.filter));
  const built = buildStackTestArgv({ stack: project.stack, projectDir: cwd, root, filters, whole });
  if (!built) return { warning: `runner de testes de ${project.stack} indisponível em ${project.root}; usando o fallback da Fase 3` };
  const reason = built.whole ? 'projeto inteiro' : plural(tests.length, 'teste', 'testes');
  const label = STACK_TEST_LABEL[project.stack];
  return { command: toCommand({ stack: project.stack, cwd, argv: built.argv, reason, estimatedMs, label }), widened: built.whole };
}

export function selectTests({
  root, changedFiles = [], config = {}, testmap, artifactsDir = artifactsDirFor(root),
  readText = defaultReadText, readdir = defaultReaddir, now = new Date(),
}) {
  const ctx = { root, artifactsDir, config };
  const warnings = [];
  if (config?.testmap?.enabled === false || !testmap) return fallbackSelection(root, changedFiles, ctx, warnings);
  const valid = validateTestmap(testmap);
  if (!valid.ok) {
    warnings.push(`testmap inválido (${valid.errors[0]}); usando o fallback. Rode aidevkit index --tests`);
    return fallbackSelection(root, changedFiles, ctx, warnings);
  }

  const rootAbs = path.resolve(root);
  const settings = config?.testmap ?? {};
  const index = indexTestmap(testmap);
  const projects = [...testmap.projects].sort((a, b) => a.id.localeCompare(b.id));
  const abs = (rel) => path.join(rootAbs, rel);
  const text = new Map();
  const read = (rel) => {
    if (!text.has(rel)) {
      let content = '';
      try { content = readText(abs(rel)) ?? ''; } catch { /* ilegível: sem texto, sem referência */ }
      text.set(rel, content);
    }
    return text.get(rel);
  };

  const age = ageDays(testmap, now);
  const limit = settings.staleAfterDays ?? DEFAULTS.testmap.staleAfterDays;
  if (!Number.isFinite(age)) warnings.push('testmap com data de geração ilegível; rode aidevkit index --tests');
  else if (age > limit) warnings.push(`testmap com ${age} dias (limite ${limit}); rode aidevkit index --tests`);

  const rels = [...new Set(changedFiles.map((f) => toRel(path.relative(rootAbs, path.resolve(rootAbs, f)))))]
    .filter((r) => r !== '' && r !== '..' && !r.startsWith('../') && !path.isAbsolute(r))
    .sort();

  // Diretórios cujo conteúdo afeta os testes do projeto: raiz de teste, código-fonte e referências.
  const reach = (p) => [p.root, ...(p.sourceRoots ?? []), ...(p.references ?? []).map((r) => path.posix.dirname(r))];
  const projectsFor = (rel) => projects.filter((p) => reach(p).some((d) => under(rel, d)));

  const overridden = (id) => {
    const cfg = config?.verifyGate?.commands?.[id];
    if (!cfg || !Object.hasOwn(cfg, 'tests')) return false;
    return cfg.tests === null || isArgv(cfg.tests);
  };

  const selected = new Map();
  const perFile = {};
  const wholeProjects = new Map();
  const add = (test, origin, via) => {
    const prev = selected.get(test.id);
    const rank = ORIGIN_RANK[origin];
    if (!prev) selected.set(test.id, { id: test.id, origin, via: new Set([via]) });
    else {
      prev.via.add(via);
      if (rank < ORIGIN_RANK[prev.origin]) prev.origin = origin;
    }
  };
  const originOf = (test) => (test.source === 'heuristic' ? 'heuristic' : 'coverage');

  // Testes novos no disco (ausentes do testmap), só nos projetos que as alterações alcançam.
  const newById = new Map();
  const newByFile = new Map();
  const affected = new Map();
  for (const rel of rels) for (const p of projectsFor(rel)) affected.set(p.id, p);
  for (const p of affected.values()) {
    const prefix = p.root === '.' ? '' : p.root;
    const candidates = new Set(readdir(abs(p.root)).map((f) => toRel(path.posix.join(prefix, f))));
    for (const rel of rels) if (under(rel, p.root)) candidates.add(rel);
    for (const rel of [...candidates].sort()) {
      if (index.byTestFile.has(rel) || Object.hasOwn(testmap.sources, rel)) continue;
      if (rel.split('/').some((seg) => SKIPPED_DIRS.has(seg))) continue;
      for (const found of newTestsIn(p, rel, read)) {
        const entry = { ...found, project: p.id, file: rel, files: [rel], source: 'heuristic', covers: [] };
        newById.set(entry.id, entry);
        newByFile.set(rel, [...(newByFile.get(rel) ?? []), entry]);
      }
    }
  }
  const allNew = [...newById.values()];
  for (const t of allNew) add(t, 'new', t.file);

  // Testes do projeto que citam algum símbolo declarado em `rel` (heurístico, D4).
  const heuristicHits = (rel, projs) => {
    if (settings.heuristicFallback === false || projs.length === 0) return [];
    const symbols = declaredSymbols(rel, read(rel));
    if (symbols.length === 0) return [];
    const hits = [];
    for (const p of projs) {
      // Um arquivo de teste costuma declarar várias classes: lê e analisa cada arquivo uma vez só.
      // A chave é o arquivo: a extensão decide como o heurístico lê o texto (namespace do C#).
      const byFile = new Map();
      for (const t of [...testmap.tests, ...allNew]) {
        if (t.project === p.id) byFile.set(t.file, [...(byFile.get(t.file) ?? []), t]);
      }
      const testFiles = [...byFile].map(([file, group]) => ({
        file, text: (group[0].files ?? [file]).map(read).join('\n'),
      }));
      for (const file of referencingTests({ symbols, testFiles }).keys()) hits.push(...byFile.get(file));
    }
    return hits;
  };

  const overriddenFiles = [];
  for (const rel of rels) {
    const projs = projectsFor(rel);
    const owner = verifierIdOf(rel) ?? (projs[0] ? stackId(projs[0]) : undefined);
    if (owner && overridden(owner)) {
      overriddenFiles.push(abs(rel));
      perFile[rel] = 'config';
      continue;
    }
    const known = index.byTestFile.get(rel);
    if (known) {
      add(known, 'changed', rel);
      perFile[rel] = 'changed';
      continue;
    }
    if (newByFile.has(rel)) {
      for (const t of newByFile.get(rel)) add(t, 'new', rel);
      perFile[rel] = 'new';
      continue;
    }
    const covered = index.byCoveredFile.get(rel) ?? [];
    if (covered.length > 0) {
      for (const t of covered) add(t, originOf(t), rel);
      for (const t of heuristicHits(rel, projs)) add(t, 'heuristic', rel);
      perFile[rel] = 'coverage';
      continue;
    }
    if (projs.length === 0) {
      perFile[rel] = 'none';
      continue;
    }
    const ext = path.extname(rel).toLowerCase();
    if (!CODE_EXT.has(ext)) {
      if (PROJECT_CONFIG.test(path.posix.basename(rel))) {
        for (const p of projs) wholeProjects.set(p.id, p);
        perFile[rel] = 'project';
      } else perFile[rel] = 'none';
      continue;
    }
    const hits = heuristicHits(rel, projs);
    if (hits.length > 0) {
      for (const t of hits) add(t, 'heuristic', rel);
      perFile[rel] = 'heuristic';
    } else if (Object.hasOwn(testmap.sources, rel)) {
      perFile[rel] = 'none';
    } else {
      for (const p of projs) wholeProjects.set(p.id, p);
      perFile[rel] = 'project';
    }
  }

  // Projeto inteiro: todos os seus testes entram como origem `project`.
  for (const p of wholeProjects.values()) {
    const via = rels.find((r) => perFile[r] === 'project' && projectsFor(r).some((x) => x.id === p.id));
    for (const t of [...testmap.tests, ...allNew]) if (t.project === p.id) add(t, 'project', via);
  }

  const testsByProject = new Map();
  for (const t of [...testmap.tests, ...allNew]) {
    if (!selected.has(t.id)) continue;
    testsByProject.set(t.project, [...(testsByProject.get(t.project) ?? []), t]);
  }

  const commands = [];
  let widened = false;
  for (const p of projects) {
    const tests = (testsByProject.get(p.id) ?? []).sort((a, b) => a.id.localeCompare(b.id));
    if (tests.length === 0) continue;
    const built = projectCommand(p, tests, { whole: wholeProjects.has(p.id), root: rootAbs, config, artifactsDir });
    if (built.warning) {
      warnings.push(built.warning);
      const files = rels.filter((r) => perFile[r] !== 'config' && under(r, p.root)).map(abs);
      commands.push(...fallbackTestCommands(resolveGroups(files, { root }), ctx));
      continue;
    }
    widened ||= built.widened;
    commands.push(built.command);
  }
  if (overriddenFiles.length > 0) {
    commands.push(...fallbackTestCommands(resolveGroups(overriddenFiles, { root }), ctx));
  }

  const tests = [...selected.values()]
    .map((t) => ({ id: t.id, origin: t.origin, via: [...t.via].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  let mode = 'testmap';
  if (rels.length > 0 && rels.every((r) => perFile[r] === 'config')) mode = 'fallback';
  else if (wholeProjects.size > 0 || widened) mode = 'project';
  else if (tests.length > 0 && tests.every((t) => t.origin === 'heuristic' || t.origin === 'new')) mode = 'heuristic';
  return { mode, commands, tests, perFile, warnings };
}
