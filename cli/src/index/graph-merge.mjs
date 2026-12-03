// Grafo mesclado = cópia do graph.json do graphify + fronteiras (ADR 0001; data-model §2). Funções puras.
import { routeNodeId, routeLabel } from './routes.mjs';

const CONF = {
  exact: ['INFERRED', 0.9],
  template: ['INFERRED', 0.7],
  guess: ['AMBIGUOUS', 0.4],
};

export const snake = (s) => String(s)
  .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
  .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

const lineOf = (loc) => { const m = /^L(\d+)/.exec(String(loc ?? '')); return m ? Number(m[1]) : null; };

// Cópia com labels de método qualificados pelo tipo (`.Post()` → `ReceiveController.Post()`).
export function qualifyMethodLabels(graph) {
  const g = structuredClone(graph);
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  for (const l of g.links ?? []) {
    if (l.relation !== 'method') continue;
    const owner = byId.get(l.source);
    const m = byId.get(l.target);
    if (!owner || !m || !String(m.label).startsWith('.')) continue;
    m.label = `${owner.label}${m.label}`;
    m.norm_label = m.label.toLowerCase();
  }
  return g;
}

// Label esperado no grafo (qualificado) para um nó de boundaries.
export function expectedLabel(bNode) {
  if (bNode.kind === 'route') return routeLabel(bNode.method, bNode.path);
  if (bNode.kind === 'topic') return `msg ${bNode.name}`;
  if (bNode.kind === 'config') return `cfg ${bNode.name}`;
  if (bNode.kind === 'method') return bNode.owner ? `${bNode.owner}.${bNode.name}()` : `${bNode.name}()`;
  return bNode.name ?? bNode.id;
}

// Nó do graphify que representa o símbolo (mesmo arquivo + nome; empate → linha mais próxima). Espera grafo qualificado.
export function resolveNode(graph, bNode) {
  if (!graph || !bNode?.file || !['type', 'method'].includes(bNode.kind)) return null;
  const want = expectedLabel(bNode);
  const cands = (graph.nodes ?? []).filter((n) => n.source_file === bNode.file && n.label === want);
  if (cands.length === 0) return null;
  if (cands.length === 1 || !bNode.line) return cands[0].id;
  const dist = (n) => { const l = lineOf(n.source_location); return l === null ? Infinity : Math.abs(l - bNode.line); };
  return [...cands].sort((a, b) => dist(a) - dist(b) || (a.id < b.id ? -1 : 1))[0].id;
}

function newNodeId(bNode) {
  if (bNode.kind === 'route') return routeNodeId(bNode.method, bNode.path);
  if (bNode.kind === 'topic') return `msg_${snake(bNode.name)}`;
  if (bNode.kind === 'config') return `cfg_${snake(bNode.name)}`;
  const lang = bNode.lang ?? String(bNode.id).split(':')[0];
  return `deviakit_${snake(lang)}_${snake(String(bNode.id).replace(/^[a-z]+:/, ''))}`;
}

const MAP = {
  http_calls: { relation: 'calls', context: 'http_calls' },
  http_serves: { relation: 'calls', context: 'http_served_by', invert: true },
  publishes: { relation: 'calls', context: 'publishes' },
  consumes: { relation: 'calls', context: 'consumes' },
  reads_config: { relation: 'references', context: 'reads_config' },
};

function linkSpec(edge) {
  if (edge.kind === 'di_binds') return { relation: edge.meta?.member ? 'calls' : 'implements', context: 'di_binds' };
  return MAP[edge.kind];
}

function splitAt(at) {
  const m = /^(.*):(\d+)$/.exec(String(at ?? ''));
  return m ? { source_file: m[1], source_location: `L${m[2]}` } : { source_file: null, source_location: null };
}

export function buildMergedGraph({ graph, boundaries, sourceGraph = null, sourceBuiltAt = null, boundariesSha1 = null }) {
  const base = graph
    ? qualifyMethodLabels(graph)
    : { directed: false, multigraph: false, graph: {}, nodes: [], links: [], hyperedges: [] };
  const merged = { ...base, nodes: [...(base.nodes ?? [])], links: [...(base.links ?? [])], hyperedges: base.hyperedges ?? [] };
  const ids = new Set(merged.nodes.map((n) => n.id));
  const idOf = new Map();
  let addedNodes = 0;
  let addedLinks = 0;
  let unresolved = 0;

  for (const b of boundaries.nodes ?? []) {
    const found = graph ? resolveNode(merged, b) : null;
    if (found) { idOf.set(b.id, found); continue; }
    const isSymbol = b.kind === 'type' || b.kind === 'method';
    if (isSymbol && b.file && !String(b.id).includes('#lambda@')) unresolved++;
    const id = newNodeId(b);
    idOf.set(b.id, id);
    if (ids.has(id)) continue;
    ids.add(id);
    const label = expectedLabel(b);
    merged.nodes.push({
      id, label, norm_label: label.toLowerCase(), file_type: 'code',
      source_file: b.file ?? null, source_location: b.line ? `L${b.line}` : null,
      _origin: 'deviakit', deviakit_kind: b.kind,
    });
    addedNodes++;
  }

  const seen = new Set();
  for (const e of boundaries.edges ?? []) {
    const spec = linkSpec(e);
    const a = idOf.get(e.from);
    const b = idOf.get(e.to);
    if (!spec || !a || !b) continue;
    const [source, target] = spec.invert ? [b, a] : [a, b];
    const key = `${source}\u0000${target}\u0000${spec.relation}\u0000${spec.context}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const orig = e.meta?.confidence;
    const [confidence, confidence_score] = orig ? CONF[orig] : ['EXTRACTED', 1];
    merged.links.push({
      source, target, relation: spec.relation, context: spec.context,
      confidence, confidence_score, deviakit_confidence: orig ?? 'exact',
      ...splitAt(e.meta?.at), weight: 1, _origin: 'deviakit',
    });
    addedLinks++;
  }

  merged.deviakit = { version: 1, sourceGraph, sourceBuiltAt, boundariesSha1, unresolved };
  return { merged, stats: { addedNodes, addedLinks, unresolved } };
}
