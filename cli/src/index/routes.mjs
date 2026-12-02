// Normalização de rota HTTP (research D12). Fonte única: adapter TS importa daqui; o adapter .NET espelha
// (o teste do adapter compara os ids com routeId).
const RANK = { exact: 0, template: 1, guess: 2 };
const worst = (a, b) => (RANK[b] > RANK[a] ? b : a);

export function normalizeRoute(method, rawPath, { confidence: hint = 'exact' } = {}) {
  if (typeof rawPath !== 'string') return null;
  let p = rawPath.trim();
  let confidence = RANK[hint] !== undefined ? hint : 'exact';
  // Prefixo não literal (${BASE}/api/x): descarta até o 1º "/".
  if (p.startsWith('${')) {
    const end = p.indexOf('}');
    const rest = end < 0 ? '' : p.slice(end + 1);
    const slash = rest.indexOf('/');
    if (slash < 0) return null;
    p = rest.slice(slash);
    confidence = worst(confidence, 'template');
  }
  p = p.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, ''); // esquema + host
  p = p.replace(/[?#].*$/, '');
  if (/\$\{[^}]*\}/.test(p)) {
    confidence = worst(confidence, 'template');
    p = p.replace(/\$\{[^}]*\}/g, '{}');
  }
  p = p.replace(/\{[^}]*\}/g, '{}').replace(/(^|\/):[A-Za-z_]\w*/g, '$1{}');
  if (!p.replace(/[/{}]/g, '').length && !/^\/+$/.test(p)) return null;
  if (!p.startsWith('/')) p = '/' + p;
  p = p.replace(/\/{2,}/g, '/').toLowerCase();
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return { method: String(method || 'GET').toUpperCase(), path: p, confidence };
}

export const routeId = (method, path) => `http:${String(method).toUpperCase()} ${path}`;
export const routeLabel = (method, path) => `${String(method).toUpperCase()} ${path}`;
export function routeNodeId(method, path) {
  const tail = String(path).toLowerCase().replace(/\{\}/g, 'p').replace(/^\/+/, '').replace(/[^a-z0-9]+/g, '_').replace(/_+$/, '');
  return `http_${String(method).toLowerCase()}_${tail}`;
}
