// Consulta do usuário → um label do grafo mesclado (research D4) + leitura do índice em .aidevkit/.
import fs from 'node:fs';
import path from 'node:path';

export const INDEX_MISSING = 'índice ausente — rode aidevkit index';

export function readIndex(root, which) {
  const file = path.join(root, '.aidevkit', which === 'graph' ? 'graph.merged.json' : 'boundaries.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

const norm = (s) => String(s ?? '').toLowerCase();
const slash = (s) => String(s).replace(/\\/g, '/').replace(/^\.\//, '');

// Variantes de label que a consulta pode significar, em ordem de preferência.
function wanted(q) {
  let s = String(q).trim();
  if (/^cs:/.test(s)) {
    const parts = s.slice(3).replace(/<.*>/g, '').split('.');
    s = parts.length >= 2 ? parts.slice(-2).join('.') : parts[0];
    return { exact: [s, `${s}()`, `${parts.at(-1)}`] };
  }
  const ts = /^ts:(.+)#(.+)$/.exec(s);
  if (ts) return { exact: [`${ts[2]}()`, ts[2]], file: ts[1] };
  return { exact: s.endsWith(')') ? [s] : [s, `${s}()`], simple: !s.includes('.') && !s.includes('/') ? s.replace(/\(\)$/, '') : null };
}

const candidate = (n) => ({ label: n.label, id: n.id, file: n.source_file || null });

function pick(list) {
  const uniq = new Map(list.map((n) => [n.id, n]));
  const nodes = [...uniq.values()];
  if (nodes.length === 1) return { status: 'ok', label: nodes[0].label, id: nodes[0].id };
  if (nodes.length === 0) return null;
  return { status: 'ambiguous', candidates: nodes.map(candidate).sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)) };
}

export function resolveQuery(merged, q) {
  const nodes = (merged?.nodes ?? []).filter((n) => n.label && (n.source_file || n._origin === 'aidevkit'));
  const asPath = slash(q);
  if (/[\\/]/.test(String(q)) && !/^(cs|ts):/.test(String(q))) {
    const files = nodes.filter((n) => norm(n.source_file) === norm(asPath) && norm(n.label) === norm(path.posix.basename(asPath)));
    const r = pick(files);
    if (r) return r;
  }
  const w = wanted(q);
  for (const label of w.exact) {
    let hits = nodes.filter((n) => n.label === label);
    if (!hits.length) hits = nodes.filter((n) => norm(n.label) === norm(label));
    if (w.file) hits = hits.filter((n) => n.source_file === w.file);
    const r = pick(hits);
    if (r) return r;
  }
  if (w.simple) {
    const s = norm(w.simple);
    const r = pick(nodes.filter((n) => norm(n.label).endsWith(`.${s}()`)));
    if (r) return r;
  }
  return { status: 'none' };
}
