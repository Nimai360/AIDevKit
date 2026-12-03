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

// Junção server↔client pelo id da rota (normalizado pelos adapters, research D12).
export function joinRoutes(b) {
  const routes = (b.nodes ?? []).filter((n) => n.kind === 'route').map((n) => n.id).sort(cmp);
  const pairs = [];
  const orphans = { servers: [], clients: [] };
  for (const route of routes) {
    const servers = b.edges.filter((e) => e.kind === 'http_serves' && e.to === route).map((e) => e.from).sort(cmp);
    const clients = b.edges.filter((e) => e.kind === 'http_calls' && e.to === route).map((e) => e.from).sort(cmp);
    if (servers.length && clients.length) pairs.push({ route, servers, clients });
    else if (servers.length) orphans.servers.push(route);
    else if (clients.length) orphans.clients.push(route);
  }
  return { pairs, orphans };
}
