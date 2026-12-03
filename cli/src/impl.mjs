// `deviakit impl <interface>`: implementações registradas em DI (lê só .deviakit/boundaries.json).
import path from 'node:path';
import { parseArgs } from './index.mjs';
import { readIndex, INDEX_MISSING } from './query/resolve.mjs';

const bare = (id) => String(id).replace(/^cs:/, '');

export function lookupImpl(b, q) {
  const query = bare(q);
  const byId = new Map(b.nodes.map((n) => [n.id, n]));
  const typeEdges = b.edges.filter((e) => e.kind === 'di_binds' && !e.meta?.member);
  const matches = (id) => {
    const full = bare(id);
    const plain = full.replace(/<.*>$/, '');
    return full === query || plain === query || byId.get(id)?.name === query || plain.endsWith(`.${query}`);
  };
  const ifaces = [...new Set(typeEdges.filter((e) => matches(e.from)).map((e) => e.from))].sort();
  if (ifaces.length === 0) return { status: 'none' };
  if (ifaces.length > 1) return { status: 'ambiguous', candidates: ifaces.map(bare) };
  const iface = ifaces[0];
  const impls = typeEdges.filter((e) => e.from === iface).map((e) => ({
    id: e.to, name: byId.get(e.to)?.name ?? bare(e.to).split('.').at(-1),
    lifetime: e.meta?.lifetime ?? null, at: e.meta?.at ?? null, registration: e.meta?.registration ?? null,
  }));
  return { status: 'ok', iface, name: byId.get(iface)?.name ?? bare(iface), impls };
}

export function formatImpl(r) {
  const n = r.impls.length;
  const lines = [`${r.name} (${n} ${n === 1 ? 'implementação' : 'implementações'})`];
  for (const i of r.impls.slice(0, 23)) {
    lines.push(`  ${i.name}  ${i.lifetime ?? '?'}  registrado em ${i.at ?? '?'}${i.registration ? ` (${i.registration})` : ''}`);
  }
  return lines.slice(0, 25);
}

export async function main(args, { write = (s) => process.stdout.write(s), writeErr = (s) => process.stderr.write(s) } = {}) {
  let flags;
  let rest;
  try { ({ flags, rest } = parseArgs(args, { bool: ['json'], value: ['root'] })); } catch (e) { rest = []; flags = { err: e.message }; }
  if (flags.err || rest.length !== 1) {
    writeErr(`uso: deviakit impl <interface> [--root <dir>] [--json]${flags.err ? ` (${flags.err})` : ''}\n`);
    return 2;
  }
  const b = readIndex(path.resolve(flags.root ?? process.cwd()), 'boundaries');
  if (!b) { writeErr(`${INDEX_MISSING}\n`); return 1; }
  const r = lookupImpl(b, rest[0]);
  if (r.status === 'none') { writeErr(`interface não encontrada no índice de DI: ${rest[0]}\n`); return 1; }
  if (r.status === 'ambiguous') {
    writeErr(`ambíguo: ${rest[0]} casa ${r.candidates.length} interfaces:\n${r.candidates.map((c) => `  ${c}`).join('\n')}\n`);
    return 2;
  }
  write(flags.json ? JSON.stringify(r, null, 2) + '\n' : formatImpl(r).join('\n') + '\n');
  return 0;
}
