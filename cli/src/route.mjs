// `aidevkit route <MÉTODO> <path>`: servidor, DTO e clientes de uma rota (lê só .aidevkit/boundaries.json).
import path from 'node:path';
import { parseArgs } from './index.mjs';
import { normalizeRoute, routeId, routeLabel } from './index/routes.mjs';
import { servingRouteIds } from './index/merge.mjs';
import { readIndex, INDEX_MISSING } from './query/resolve.mjs';

const shortType = (t) => (t ? String(t).split('.').at(-1) : null);
const display = (n) => (n?.owner ? `${n.owner}.${n.name}` : n?.name ?? '?');
const splitAt = (at) => { const m = /^(.*):(\d+)$/.exec(String(at ?? '')); return m ? { file: m[1], line: Number(m[2]) } : { file: null, line: null }; };

export function lookupRoute(b, method, rawPath) {
  const r = normalizeRoute(method, rawPath);
  if (!r) return null;
  const id = routeId(r.method, r.path);
  if (!b.nodes.some((n) => servingRouteIds(id).includes(n.id))) return null;
  const byId = new Map(b.nodes.map((n) => [n.id, n]));
  const servers = b.edges.filter((e) => e.kind === 'http_serves' && servingRouteIds(id).includes(e.to)).map((e) => {
    const n = byId.get(e.from);
    return { id: e.from, name: display(n), file: n?.file ?? null, line: n?.line ?? null, request: e.meta?.request ?? null, response: e.meta?.response ?? null };
  });
  const clients = b.edges.filter((e) => e.kind === 'http_calls' && e.to === id).map((e) => {
    const n = byId.get(e.from);
    const at = splitAt(e.meta?.at);
    return { id: e.from, name: display(n), file: at.file ?? n?.file ?? null, line: at.line ?? n?.line ?? null, client: e.meta?.client ?? null, confidence: e.meta?.confidence ?? 'exact' };
  });
  return { route: id, label: routeLabel(r.method, r.path), servers, clients };
}

export function formatRoute(r) {
  const lines = [r.label];
  if (!r.servers.length) lines.push('servidor: nenhum no índice');
  for (const s of r.servers) lines.push(`servidor: ${s.name}  ${s.file ?? '?'}:${s.line ?? '?'}${s.request ? `  DTO: ${shortType(s.request)}` : ''}`);
  lines.push(`clientes (${r.clients.length}):`);
  const w = Math.max(0, ...r.clients.map((c) => c.name.length));
  for (const c of r.clients.slice(0, 20)) lines.push(`  ${c.name.padEnd(w)}  ${c.file}:${c.line}  [${c.client}, ${c.confidence}]`);
  if (r.clients.length > 20) lines.push(`  … +${r.clients.length - 20}`);
  return lines.slice(0, 25);
}

export async function main(args, { write = (s) => process.stdout.write(s), writeErr = (s) => process.stderr.write(s) } = {}) {
  let flags;
  let rest;
  try { ({ flags, rest } = parseArgs(args, { bool: ['json'], value: ['root'] })); } catch (e) { rest = []; flags = { err: e.message }; }
  if (flags.err || rest.length !== 2) {
    writeErr(`uso: aidevkit route <MÉTODO> <path> [--root <dir>] [--json]${flags.err ? ` (${flags.err})` : ''}\n`);
    return 2;
  }
  const b = readIndex(path.resolve(flags.root ?? process.cwd()), 'boundaries');
  if (!b) { writeErr(`${INDEX_MISSING}\n`); return 1; }
  const r = lookupRoute(b, rest[0], rest[1]);
  if (!r) { writeErr(`rota não encontrada: ${rest[0].toUpperCase()} ${rest[1]}\n`); return 1; }
  if (flags.json) {
    const strip = ({ name, ...x }) => x;
    write(JSON.stringify({ route: r.route, servers: r.servers.map(strip), clients: r.clients.map(strip) }, null, 2) + '\n');
  } else write(formatRoute(r).join('\n') + '\n');
  return 0;
}
