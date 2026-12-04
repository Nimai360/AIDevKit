// Merge dos boundaries de cada adapter (data-model.md §1).
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const edgeKey = (e) => `${e.kind}\u0000${e.from}\u0000${e.to}`;

export function sortBoundaries(doc) {
  doc.nodes.sort((a, b) => cmp(a.id, b.id));
  doc.edges.sort((a, b) => cmp(a.kind, b.kind) || cmp(a.from, b.from) || cmp(a.to, b.to));
  return doc;
}

export function mergeBoundaries(list) {
  const docs = [...list].sort((a, b) => cmp(String(a.lang ?? ''), String(b.lang ?? '')));
  const nodes = new Map();
  const edges = new Map();
  let generatedAt = null;
  let commit = null;
  const stats = { files: 0, unresolved: 0 };
  for (const d of docs) {
    if (d.generatedAt && (!generatedAt || d.generatedAt > generatedAt)) generatedAt = d.generatedAt;
    if (commit === null && d.commit) commit = d.commit;
    for (const n of d.nodes ?? []) {
      const prev = nodes.get(n.id);
      if (!prev || (!prev.file && n.file)) nodes.set(n.id, structuredClone(n));
    }
    for (const e of d.edges ?? []) if (!edges.has(edgeKey(e))) edges.set(edgeKey(e), structuredClone(e));
    stats.files += d.stats?.files ?? 0;
    stats.unresolved += d.stats?.unresolved ?? 0;
  }
  return sortBoundaries({
    version: 1,
    generatedAt,
    commit,
    adapters: [...new Set(docs.map((d) => d.lang).filter(Boolean))],
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    stats,
  });
}

// `http:ANY /p` (servidor que aceita qualquer verbo) atende clientes de qualquer verbo no mesmo path.
const ROUTE_ID = /^http:(\S+) (.*)$/;
export const ANY_METHOD = 'ANY';
export function anyRouteId(id) {
  const m = ROUTE_ID.exec(String(id));
  return m && m[1] !== ANY_METHOD ? `http:${ANY_METHOD} ${m[2]}` : null;
}
// Ids de rota cujos servidores atendem `id`: ele mesmo e, para verbo concreto, o ANY do mesmo path.
export const servingRouteIds = (id) => [id, anyRouteId(id)].filter(Boolean);

// Junção server↔client pelo id da rota (normalizado pelos adapters, research D12).
export function joinRoutes(b) {
  const routes = (b.nodes ?? []).filter((n) => n.kind === 'route').map((n) => n.id).sort(cmp);
  const ends = (kind, ids) => b.edges.filter((e) => e.kind === kind && ids.includes(e.to)).map((e) => e.from);
  const uniq = (l) => [...new Set(l)].sort(cmp);
  const pairs = [];
  const orphans = { servers: [], clients: [] };
  for (const route of routes) {
    const m = ROUTE_ID.exec(route);
    const isAny = m?.[1] === ANY_METHOD;
    const own = uniq(ends('http_serves', [route]));
    const servers = uniq(ends('http_serves', servingRouteIds(route)));
    const clients = uniq(ends('http_calls', [route]));
    if (servers.length && clients.length) pairs.push({ route, servers, clients });
    else if (clients.length) orphans.clients.push(route);
    else if (own.length) {
      // ANY só é órfã se nenhum cliente, de qualquer verbo, bate no path.
      const anyClient = isAny && routes.some((r) => r !== route && ROUTE_ID.exec(r)?.[2] === m[2] && ends('http_calls', [r]).length);
      if (!anyClient) orphans.servers.push(route);
    }
  }
  return { pairs, orphans };
}
