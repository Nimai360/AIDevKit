// `aidevkit index`: roda os adapters aplicáveis, mescla os boundaries e gera o grafo mesclado (contracts/cli.md).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../plugins/aidevkit-core/hooks/lib/config.mjs';
import { kitDir, sessionConfigDir } from '../../plugins/aidevkit-core/hooks/lib/paths.mjs';
import { createRunner } from './lib/exec.mjs';
import { discoverAdapters, detectAdapters, runAdapter, fingerprint } from './index/adapters.mjs';
import { readCache, writeCache, writeAtomic } from './index/cache.mjs';
import { mergeBoundaries, joinRoutes } from './index/merge.mjs';
import { buildMergedGraph } from './index/graph-merge.mjs';
import { runTestmapIndex } from './testmap/cli.mjs';

export const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const stable = (doc) => JSON.stringify({ ...doc, generatedAt: null });

export const paths = (root) => ({
  dir: path.join(root, '.aidevkit'),
  state: path.join(root, '.aidevkit', 'state'),
  boundaries: path.join(root, '.aidevkit', 'boundaries.json'),
  merged: path.join(root, '.aidevkit', 'graph.merged.json'),
  graph: path.join(root, 'graphify-out', 'graph.json'),
  adapterOut: (lang) => path.join(root, '.aidevkit', 'state', `boundaries.${lang}.json`),
});

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function graphBuiltAt(file) {
  try {
    const st = fs.statSync(file);
    const g = readJson(file);
    return g?.built_at_commit ?? g?.graph?.built_at_commit ?? new Date(st.mtimeMs).toISOString();
  } catch { return null; }
}

export async function runIndex({
  root, kitRoot = KIT_ROOT, home, configDir: configDirIn, env = process.env,
  runner = createRunner(), force = false, adaptersDir,
} = {}) {
  const report = { adapters: [], merged: { written: false, addedNodes: 0, addedLinks: 0, unresolved: 0 }, routes: null, warnings: [] };
  const configDir = configDirIn ?? (home ? path.join(home, '.claude') : sessionConfigDir(env));
  const { config, errors } = loadConfig({ cwd: root, configDir });
  for (const e of errors) report.warnings.push(`aviso: config: ${e}`);
  const descriptors = discoverAdapters(adaptersDir ?? path.join(kitRoot, 'adapters'), { warnings: report.warnings });
  const applicable = detectAdapters(root, descriptors);
  if (applicable.length === 0) return report;

  const P = paths(root);
  const cache = readCache(root);
  const timeoutMs = (config.index?.adapterTimeoutSec ?? 300) * 1000;
  const docs = [];
  for (const d of applicable) {
    const fp = sha1(fingerprint(root, d.inputs, d.exclude) + JSON.stringify(config.boundaries?.[d.lang] ?? {}) + JSON.stringify(config.guards?.syncedPaths ?? []));
    const out = P.adapterOut(d.lang);
    const prev = cache.adapters[d.lang];
    const cachedDoc = !force && prev?.fingerprint === fp ? readJson(out) : null;
    if (cachedDoc) {
      docs.push(cachedDoc);
      report.adapters.push({ lang: d.lang, status: 'cached', files: cachedDoc.stats?.files ?? 0, edges: cachedDoc.edges.length, warnings: [] });
      continue;
    }
    const r = await runAdapter({ descriptor: d, root, config, out, runner, timeoutMs, kitHome: kitDir(configDir) });
    report.adapters.push({ lang: d.lang, status: r.status, files: r.doc?.stats?.files ?? 0, edges: r.doc?.edges.length ?? 0, warnings: r.warnings });
    if (r.status === 'ok') {
      docs.push(r.doc);
      cache.adapters[d.lang] = { fingerprint: fp, outputSha1: sha1(stable(r.doc)) };
    } else {
      delete cache.adapters[d.lang];
    }
  }

  const merged = mergeBoundaries(docs);
  const bText = JSON.stringify(merged, null, 2) + '\n';
  const bSha = sha1(stable(merged));
  if (fs.existsSync(P.boundaries) ? fs.readFileSync(P.boundaries, 'utf8') !== bText : true) writeAtomic(P.boundaries, bText);
  const j = joinRoutes(merged);
  report.routes = {
    pairs: j.pairs.length,
    calls: j.pairs.reduce((s, p) => s + p.clients.length, 0),
    orphans: j.orphans.servers.length + j.orphans.clients.length,
  };

  const hasGraph = fs.existsSync(P.graph);
  if (!hasGraph) report.warnings.push('aviso: graphify-out/graph.json ausente — rode `graphify update .`');
  const builtAt = hasGraph ? graphBuiltAt(P.graph) : null;
  const upToDate = !force && cache.merge?.boundariesSha1 === bSha && cache.merge?.graphBuiltAt === builtAt && fs.existsSync(P.merged);
  if (!upToDate) {
    const { merged: g, stats } = buildMergedGraph({
      graph: hasGraph ? readJson(P.graph) : null, boundaries: merged,
      sourceGraph: hasGraph ? 'graphify-out/graph.json' : null, sourceBuiltAt: builtAt, boundariesSha1: bSha,
    });
    writeAtomic(P.merged, JSON.stringify(g) + '\n');
    report.merged = { written: true, ...stats };
    cache.merge = { boundariesSha1: bSha, graphBuiltAt: builtAt, stats };
  } else {
    report.merged = { written: false, ...(cache.merge.stats ?? { addedNodes: 0, addedLinks: 0, unresolved: 0 }) };
  }
  writeCache(root, cache);
  return report;
}

const MARK = { ok: '✓', cached: '(cache)', skipped: '–', failed: '✗' };

export function formatIndex(r) {
  if (r.adapters.length === 0) return ['index: nenhum adapter aplicável', ...r.warnings].slice(0, 25);
  if (r.adapters.every((a) => a.status === 'cached') && !r.merged.written) return ['index: sem mudanças (cache)', ...r.warnings.slice(0, 5)];
  const lines = [
    'index: ' + r.adapters.map((a) => `${a.lang} ${MARK[a.status]}${a.status === 'ok' || a.status === 'cached' ? ` (${a.files} arquivos, ${a.edges} arestas)` : ''}`).join(' | '),
  ];
  if (r.routes) lines.push(`rotas ligadas: ${r.routes.pairs} server↔client (${r.routes.calls} chamadas) | sem par: ${r.routes.orphans}`);
  const m = r.merged;
  lines.push(`grafo mesclado: .aidevkit/graph.merged.json (+${m.addedNodes} nós, +${m.addedLinks} arestas, ${m.unresolved} sem nó no graphify)${m.written ? '' : ' (cache)'}`);
  const warns = [...r.adapters.flatMap((a) => a.warnings), ...r.warnings];
  return [...lines, ...warns.slice(0, 5)].slice(0, 25);
}

export function parseArgs(args, { bool = [], value = [] } = {}) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--') && bool.includes(a.slice(2))) flags[a.slice(2)] = true;
    else if (a.startsWith('--') && value.includes(a.slice(2))) {
      if (i + 1 >= args.length) throw new Error(`${a} exige valor`);
      flags[a.slice(2)] = args[++i];
    } else if (a.startsWith('--')) throw new Error(`opção desconhecida: ${a}`);
    else rest.push(a);
  }
  return { flags, rest };
}

export async function main(args, deps = {}) {
  let flags;
  try { ({ flags } = parseArgs(args, { bool: ['json', 'force', 'tests'], value: ['root'] })); } catch (e) {
    console.error(`uso: aidevkit index [--root <dir>] [--json] [--force] [--tests] (${e.message})`);
    return 2;
  }
  const { write = (s) => process.stdout.write(s), testmapRun, now, ...rest } = deps;
  const root = path.resolve(flags.root ?? process.cwd());
  if (flags.tests) {
    return runTestmapIndex({ root, args: { force: !!flags.force, json: !!flags.json }, io: { write, run: testmapRun, home: rest.home, env: rest.env, now } });
  }
  const r = await runIndex({ root, force: !!flags.force, ...rest });
  write(flags.json ? JSON.stringify(r, null, 2) + '\n' : formatIndex(r).join('\n') + '\n');
  return 0;
}
