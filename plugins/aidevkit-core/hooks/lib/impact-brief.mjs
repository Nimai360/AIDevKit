// Impact brief (data-model §7; formato da spec §7.4). Compartilhado pelo H8 e pelo `aidevkit impact` (research D9).
// Lê só arquivos de .aidevkit/ (+ graphify-out/graph.json como fallback); nunca roda adapters nem merge.
import fs from 'node:fs';
import path from 'node:path';
import { graphifyAffected, defaultRun } from './graphify.mjs';
import { loadConfig } from './config.mjs';
import { sessionConfigDir } from './paths.mjs';
import { loadTestmap } from './testmap.mjs';
import { selectTests } from './test-selection.mjs';
import { parseLessonEntries, lessonsMentioning, formatLesson } from './lessons.mjs';

const MAX_SYMBOLS = 3;
const MAX_SHOWN = 3;
const BOUNDARY_KINDS = new Set(['route', 'topic', 'config']);

// Contrato da Fase 4 (specs/004-fase-4-contexto-sessao/contracts/session-brief.md). PENDÊNCIA: quando a Fase 4
// integrar `fmtAge` em hooks/lib/session-brief.mjs, importar de lá e apagar esta cópia.
export function fmtAge(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return 'agora';
  if (s < 3600) return `${Math.floor(s / 60)}min`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const WIN = process.platform === 'win32';
const toRel = (root, file) => {
  const abs = path.isAbsolute(file) ? file : path.join(root, file);
  return path.relative(root, abs).split(path.sep).join('/');
};

// Chave estável do arquivo (data-model §5): relativo à raiz, "/", minúsculo no Windows.
export function impactKey(root, file) {
  const rel = toRel(root, file);
  return WIN ? rel.toLowerCase() : rel;
}

const sameFile = (a, b) => (WIN ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);
const mtimeMs = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return null; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const bare = (l) => String(l).replace(/\(\)$/, '');
const shortId = (id) => String(id).replace(/^[a-z]+:/, '').replace(/<.*>/, '').split(/[.#]/).at(-1);

export function graphSource(root) {
  const merged = path.join(root, '.aidevkit', 'graph.merged.json');
  if (fs.existsSync(merged)) return merged;
  const raw = path.join(root, 'graphify-out', 'graph.json');
  return fs.existsSync(raw) ? raw : null;
}

function boundaryLines(b, rel) {
  if (!b) return [];
  const byId = new Map(b.nodes.map((n) => [n.id, n]));
  const inFile = (id) => sameFile(byId.get(id)?.file, rel);
  const name = (id) => byId.get(id)?.name ?? shortId(id);
  const label = (id) => { const n = byId.get(id); return n?.kind === 'route' ? `${n.method} ${n.path}` : name(id); };
  const out = [];
  for (const e of b.edges) {
    const m = e.meta ?? {};
    if (e.kind === 'di_binds' && !m.member && (inFile(e.from) || inFile(e.to))) out.push(`DI ${name(e.from)}->${name(e.to)} (${m.lifetime ?? '?'})`);
    else if (e.kind === 'publishes' && inFile(e.from)) out.push(`publica: ${name(e.to)}`);
    else if (e.kind === 'consumes' && inFile(e.to)) out.push(`consome: ${name(e.from)}`);
    else if (e.kind === 'http_serves' && inFile(e.from)) out.push(`serve: ${label(e.to)}`);
    else if (e.kind === 'http_calls' && inFile(e.from)) out.push(`chama: ${label(e.to)}${m.confidence === 'guess' ? ' (guess)' : ''}`);
    else if (e.kind === 'reads_config' && inFile(e.from)) out.push(`config: ${name(e.to)}`);
  }
  return [...new Set(out)];
}

// Caller → "Nome [HTTP MÉTODO /rota]" quando o símbolo serve uma rota.
function routeOf(b) {
  const m = new Map();
  if (!b) return m;
  const byId = new Map(b.nodes.map((n) => [n.id, n]));
  for (const e of b.edges.filter((x) => x.kind === 'http_serves')) {
    const n = byId.get(e.from);
    const r = byId.get(e.to);
    if (n && r) m.set(n.owner ? `${n.owner}.${n.name}` : n.name, `${r.method} ${r.path}`);
  }
  return m;
}

// Nome curto do teste: classe (.NET) ou arquivo (TS).
const shortTest = (id) => {
  const body = String(id).replace(/^(dotnet|ts):/, '');
  return String(id).startsWith('ts:') ? body.split('/').at(-1) : body.split('.').at(-1);
};

// Testes afetados pelo alvo (mesma `selectTests` do H10 e do `tests-for`). null = sem testmap, desligado, erro ou fallback.
function affectedTests(root, rel, config) {
  try {
    if (!fs.existsSync(path.join(root, '.aidevkit', 'testmap.json'))) return null;
    const cfg = config ?? loadConfig({ cwd: root, configDir: sessionConfigDir(process.env) }).config;
    if (cfg?.testmap?.enabled === false) return null;
    const { testmap } = loadTestmap({ root });
    if (!testmap) return null;
    const sel = selectTests({ root, changedFiles: [path.join(root, rel)], config: cfg, testmap });
    if (sel.mode !== 'testmap' && sel.mode !== 'heuristic') return null;
    const names = [...new Set(sel.tests.map((t) => shortTest(t.id)))];
    if (names.length === 0) return null;
    return names.length > MAX_SHOWN ? [...names.slice(0, MAX_SHOWN), `(+${names.length - MAX_SHOWN})`] : names;
  } catch { return null; }
}

function withBudget(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((res) => { timer = setTimeout(() => res(undefined), ms); })]).finally(() => clearTimeout(timer));
}

// target: caminho de arquivo (relativo ou absoluto) ou label/símbolo do grafo.
export async function buildImpactBrief({ root, target, run = defaultRun, budgetMs = 1200, now = Date.now(), config }) {
  const gFile = graphSource(root);
  const graph = gFile ? readJson(gFile) : null;
  const bFile = path.join(root, '.aidevkit', 'boundaries.json');
  const b = readJson(bFile);
  const nodes = graph?.nodes ?? [];

  let rel = toRel(root, target);
  let symbolNodes = nodes.filter((n) => sameFile(n.source_file, rel) && n.label !== path.posix.basename(rel) && n.file_type === 'code');
  let isFile = symbolNodes.length > 0 || fs.existsSync(path.join(root, rel));
  if (!isFile) {
    const want = String(target).endsWith(')') ? [String(target)] : [String(target), `${target}()`];
    const hit = nodes.find((n) => want.includes(n.label));
    if (hit) { symbolNodes = [hit]; rel = hit.source_file || rel; }
  }
  const degree = new Map();
  for (const l of graph?.links ?? []) for (const id of [l.source, l.target]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const ranked = [...symbolNodes].sort((a, c) => (degree.get(c.id) ?? 0) - (degree.get(a.id) ?? 0) || (a.label < c.label ? -1 : 1));
  const top = ranked.slice(0, MAX_SYMBOLS);

  const gM = gFile ? mtimeMs(gFile) : null;
  const bM = mtimeMs(bFile);
  const fM = mtimeMs(path.join(root, rel));
  const brief = {
    target: path.posix.basename(rel),
    graphAge: gM === null ? null : fmtAge((now - gM) / 1000),
    boundariesAge: bM === null ? null : fmtAge((now - bM) / 1000),
    stale: gM !== null && fM !== null && fM > gM,
    symbols: ranked.filter((n) => !BOUNDARY_KINDS.has(n.aidevkit_kind)).map((n) => n.label).slice(0, 6),
    callers: null,
    boundaries: boundaryLines(b, rel),
    tests: affectedTests(root, rel, config),
    lessons: null,
  };

  if (gFile && top.length) {
    const deadline = Date.now() + budgetMs;
    const results = await Promise.all(top.map((n) => withBudget(
      graphifyAffected({ label: n.label, graph: gFile, depth: 1, run, timeoutMs: budgetMs }),
      Math.max(0, deadline - Date.now()),
    )));
    const done = results.filter((r) => r && r.status !== 'missing' && r.status !== 'timeout');
    if (done.length) {
      const own = new Set(symbolNodes.map((n) => n.label));
      const byLabel = new Map(nodes.map((n) => [n.label, n]));
      const routes = routeOf(b);
      const names = [];
      for (const r of done) {
        for (const c of r.nodes ?? []) {
          const n = byLabel.get(c.label);
          if (own.has(c.label) || BOUNDARY_KINDS.has(n?.aidevkit_kind) || (n && sameFile(n.source_file, rel))) continue;
          const nm = bare(c.label);
          if (!names.includes(nm)) names.push(nm);
        }
      }
      const shown = names.slice(0, MAX_SHOWN).map((nm) => (routes.has(nm) ? `${nm} [HTTP ${routes.get(nm)}]` : nm));
      brief.callers = { total: names.length, shown, more: Math.max(0, names.length - MAX_SHOWN) };
    }
  }

  try {
    const text = fs.readFileSync(path.join(root, '.aidevkit', 'lessons.md'), 'utf8');
    const hits = lessonsMentioning(parseLessonEntries(text), [path.posix.basename(rel), rel]);
    if (hits.length) brief.lessons = hits.map((e) => formatLesson(e));
  } catch { /* sem lessons.md: linha some */ }
  return brief;
}

export function formatImpactBrief(brief) {
  const ages = [brief.graphAge !== null ? `graph: ${brief.graphAge}` : null, brief.boundariesAge !== null ? `boundaries: ${brief.boundariesAge}` : null].filter(Boolean);
  const lines = [`IMPACT ${brief.target}${ages.length ? `  (${ages.join(', ')})` : ''}${brief.stale ? ' (desatualizado)' : ''}`];
  if (brief.symbols?.length) lines.push(`símbolos públicos: ${brief.symbols.map(bare).join(', ')}`);
  if (brief.callers?.total) lines.push(`chamadores (${brief.callers.total}): ${brief.callers.shown.join(', ')}${brief.callers.more ? `, ... (+${brief.callers.more})` : ''}`);
  if (brief.boundaries?.length) lines.push(`fronteiras: ${brief.boundaries.join(' | ')}`);
  if (brief.tests?.length) lines.push(`testes: ${brief.tests.join(', ').replace(', (+', ' (+')}`);
  if (brief.lessons?.length) lines.push(`invariantes/lições: ${brief.lessons.map((l) => `"${l}"`).join('; ')}`);
  return lines.slice(0, 12).join('\n');
}
