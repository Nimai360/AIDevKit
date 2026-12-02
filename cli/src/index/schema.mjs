// Validador zero-deps do formato boundaries (data-model.md §1). Espelha cli/schema/boundaries.schema.json.
export const NODE_KINDS = Object.freeze(['type', 'method', 'route', 'topic', 'config']);
export const EDGE_KINDS = Object.freeze(['di_binds', 'http_serves', 'http_calls', 'publishes', 'consumes', 'reads_config']);
export const CONFIDENCE = Object.freeze(['exact', 'template', 'guess']);
export const LIFETIMES = Object.freeze(['Singleton', 'Scoped', 'Transient']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;

export function validateBoundaries(doc) {
  const errors = [];
  const err = (at, msg) => errors.push(`${at}: ${msg}`);
  if (!isObj(doc)) return { ok: false, errors: ['(raiz): deve ser objeto'] };
  if (doc.version !== 1) err('version', 'deve ser 1');
  if (doc.generatedAt !== undefined && typeof doc.generatedAt !== 'string') err('generatedAt', 'deve ser string');
  if (doc.commit !== undefined && doc.commit !== null && typeof doc.commit !== 'string') err('commit', 'deve ser string ou null');
  if (doc.lang !== undefined && !isStr(doc.lang)) err('lang', 'deve ser string');
  if (doc.adapters !== undefined && !(Array.isArray(doc.adapters) && doc.adapters.every(isStr))) err('adapters', 'deve ser array de string');
  const ids = new Set();
  if (!Array.isArray(doc.nodes)) err('nodes', 'deve ser array');
  else doc.nodes.forEach((n, i) => {
    const at = `nodes[${i}]`;
    if (!isObj(n)) return err(at, 'deve ser objeto');
    if (!isStr(n.id)) err(`${at}.id`, 'obrigatório');
    else if (ids.has(n.id)) err(`${at}.id`, `duplicado (${n.id})`);
    else ids.add(n.id);
    if (!NODE_KINDS.includes(n.kind)) err(`${at}.kind`, `deve ser um de ${NODE_KINDS.join('|')}`);
    if (n.file !== undefined && !isStr(n.file)) err(`${at}.file`, 'deve ser string');
    if (n.line !== undefined && !(Number.isInteger(n.line) && n.line >= 1)) err(`${at}.line`, 'deve ser inteiro >= 1');
    if (n.kind === 'route' && (!isStr(n.method) || !isStr(n.path))) err(`${at}.method`, 'rota exige method e path');
  });
  if (!Array.isArray(doc.edges)) err('edges', 'deve ser array');
  else doc.edges.forEach((e, i) => {
    const at = `edges[${i}]`;
    if (!isObj(e)) return err(at, 'deve ser objeto');
    if (!EDGE_KINDS.includes(e.kind)) err(`${at}.kind`, `deve ser um de ${EDGE_KINDS.join('|')}`);
    for (const k of ['from', 'to']) {
      if (!isStr(e[k])) err(`${at}.${k}`, 'obrigatório');
      else if (!ids.has(e[k])) err(`${at}.${k}`, `nó inexistente (${e[k]})`);
    }
    if (e.meta !== undefined && !isObj(e.meta)) return err(`${at}.meta`, 'deve ser objeto');
    const meta = e.meta ?? {};
    if (e.kind === 'http_calls' && meta.confidence === undefined) err(`${at}.meta.confidence`, 'obrigatório em http_calls');
    if (meta.confidence !== undefined && !CONFIDENCE.includes(meta.confidence)) err(`${at}.meta.confidence`, `deve ser um de ${CONFIDENCE.join('|')}`);
    if (meta.lifetime !== undefined && !LIFETIMES.includes(meta.lifetime)) err(`${at}.meta.lifetime`, `deve ser um de ${LIFETIMES.join('|')}`);
  });
  if (doc.stats !== undefined) {
    if (!isObj(doc.stats)) err('stats', 'deve ser objeto');
    else for (const k of ['files', 'unresolved']) {
      if (doc.stats[k] !== undefined && !(Number.isInteger(doc.stats[k]) && doc.stats[k] >= 0)) err(`stats.${k}`, 'deve ser inteiro >= 0');
    }
  }
  return { ok: errors.length === 0, errors };
}
