// `aidevkit flow <origem> [<destino>]` (contracts/cli.md). Com destino: graphify path sobre o grafo mesclado;
// sem destino: leitura do JSON mesclado até a 1ª fronteira (rota/tópico/config) ou profundidade 6.
import path from 'node:path';
import { parseArgs } from './index.mjs';
import { readIndex, resolveQuery, INDEX_MISSING } from './query/resolve.mjs';
import { expectedLabel } from './index/graph-merge.mjs';
import { graphifyPath, defaultRun } from '../../plugins/aidevkit-core/hooks/lib/graphify.mjs';

const MAX_DEPTH = 6;
const FOLLOW = new Set(['calls', 'dispatches_to', 'indirect_call', 'implements']);
const BOUNDARY_KINDS = new Set(['route', 'topic', 'config']);

// (labelA, labelB) → aresta de boundaries correspondente (http_serves aparece invertida no grafo).
function annotator(b) {
  const label = new Map((b?.nodes ?? []).map((n) => [n.id, expectedLabel(n)]));
  const map = new Map();
  for (const e of b?.edges ?? []) {
    const [s, t] = e.kind === 'http_serves' ? [e.to, e.from] : [e.from, e.to];
    const key = `${label.get(s)}\u0000${label.get(t)}`;
    if (!map.has(key)) map.set(key, e);
  }
  return (from, to, fallback) => {
    const e = map.get(`${from}\u0000${to}`);
    if (!e) return { from, to, relation: fallback.relation, kind: fallback.relation, confidence: fallback.confidence ?? null };
    return {
      from, to, relation: fallback.relation, kind: e.kind,
      confidence: e.meta?.confidence ?? 'exact', ...(e.meta?.lifetime ? { lifetime: e.meta.lifetime } : {}),
    };
  };
}

function expand(merged, startId) {
  const byId = new Map(merged.nodes.map((n) => [n.id, n]));
  const out = new Map();
  for (const l of merged.links ?? []) {
    if (!FOLLOW.has(l.relation)) continue;
    if (!out.has(l.source)) out.set(l.source, []);
    out.get(l.source).push(l);
  }
  for (const list of out.values()) list.sort((a, b) => (byId.get(a.target)?.label ?? '').localeCompare(byId.get(b.target)?.label ?? ''));
  const prev = new Map([[startId, null]]);
  let frontier = [startId];
  for (let depth = 0; depth < MAX_DEPTH && frontier.length; depth++) {
    const next = [];
    for (const id of frontier) {
      for (const l of out.get(id) ?? []) {
        if (prev.has(l.target)) continue;
        prev.set(l.target, l);
        if (BOUNDARY_KINDS.has(byId.get(l.target)?.aidevkit_kind)) {
          const chain = [];
          for (let cur = l; cur; cur = prev.get(cur.source)) chain.unshift(cur);
          return chain.map((c) => ({ from: byId.get(c.source).label, to: byId.get(c.target).label, relation: c.relation, confidence: c.confidence }));
        }
        next.push(l.target);
      }
    }
    frontier = next;
  }
  return null;
}

export async function runFlow({ root, from, to, run = defaultRun }) {
  const merged = readIndex(root, 'graph');
  const b = readIndex(root, 'boundaries');
  if (!merged) return { status: 'no-index' };
  const a = resolveQuery(merged, from);
  if (a.status !== 'ok') return { status: a.status, which: from, candidates: a.candidates };
  let z = null;
  if (to) {
    z = resolveQuery(merged, to);
    if (z.status !== 'ok') return { status: z.status, which: to, candidates: z.candidates };
  }
  const note = annotator(b);
  if (!z) {
    const hops = expand(merged, a.id);
    if (!hops) return { status: 'no-boundary', from: a.label };
    return { status: 'ok', from: a.label, to: hops.at(-1).to, hops: hops.map((h) => note(h.from, h.to, h)) };
  }
  const r = await graphifyPath({ from: a.label, to: z.label, graph: path.join(root, '.aidevkit', 'graph.merged.json'), run });
  if (r.status !== 'ok') return { status: r.status, from: a.label, to: z.label };
  return { status: 'ok', from: a.label, to: z.label, hops: r.hops.map((h) => note(h.from, h.to, h)) };
}

const bare = (l) => String(l).replace(/\(\)$/, '');

export function formatFlow(r) {
  const lines = [`${bare(r.from)} → ${bare(r.to)} (${r.hops.length} ${r.hops.length === 1 ? 'salto' : 'saltos'})`];
  for (const h of r.hops.slice(0, 23)) {
    const tag = `${h.kind}${h.lifetime ? ` (${h.lifetime})` : ''}${h.confidence === 'guess' ? ' (guess)' : ''}`;
    lines.push(`  ${h.from}  --${tag}-->  ${h.to}`);
  }
  if (r.hops.length > 23) lines.push(`  … +${r.hops.length - 23} saltos`);
  return lines.slice(0, 25);
}

const ERR = {
  'no-index': () => INDEX_MISSING,
  none: (r) => `não encontrado no grafo mesclado: ${r.which}`,
  missing: () => 'graphify ausente — instale (uv tool install graphifyy==0.9.65)',
  'no-path': (r) => `sem caminho dirigido de ${r.from} até ${r.to}`,
  'no-match': (r) => `graphify não achou nó único para ${r.from} / ${r.to}`,
  'no-boundary': (r) => `nenhuma fronteira (rota/tópico/config) em até ${MAX_DEPTH} saltos a partir de ${r.from}`,
};

export async function main(args, { run = defaultRun, write = (s) => process.stdout.write(s), writeErr = (s) => process.stderr.write(s) } = {}) {
  let flags;
  let rest;
  try { ({ flags, rest } = parseArgs(args, { bool: ['json'], value: ['root'] })); } catch (e) { rest = []; flags = { err: e.message }; }
  if (flags.err || rest.length < 1 || rest.length > 2) {
    writeErr(`uso: aidevkit flow <origem> [<destino>] [--root <dir>] [--json]${flags.err ? ` (${flags.err})` : ''}\n`);
    return 2;
  }
  const r = await runFlow({ root: path.resolve(flags.root ?? process.cwd()), from: rest[0], to: rest[1], run });
  if (r.status === 'ambiguous') {
    writeErr(`ambíguo: ${r.which} casa ${r.candidates.length} nós:\n${r.candidates.map((c) => `  ${c.label}  ${c.file ?? ''}`).join('\n')}\n`);
    return 2;
  }
  if (r.status !== 'ok') {
    writeErr(`${(ERR[r.status] ?? (() => `flow falhou (${r.status})`))(r)}\n`);
    return 1;
  }
  if (flags.json) {
    write(JSON.stringify({ from: r.from, to: r.to, hops: r.hops.map(({ from, to, relation, kind, confidence }) => ({ from, to, relation, kind, confidence })) }, null, 2) + '\n');
  } else write(formatFlow(r).join('\n') + '\n');
  return 0;
}
