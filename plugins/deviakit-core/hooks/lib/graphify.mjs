// Execução do graphify e parsers da saída texto de `path`/`affected` (research D3, graphify 0.9.65).
// Compartilhado entre o H8 (impact-brief) e o CLI (flow/impact) — research D9.
import { execFile } from 'node:child_process';

export const graphifyCmd = () => process.env.DEVIAKIT_GRAPHIFY || 'graphify';

// execFile sem shell. ENOENT → { notFound: true }. Nunca lança.
export function defaultRun(cmd, args = [], { timeoutMs = 10000 } = {}) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
        if (err && err.code === 'ENOENT') return resolve({ code: null, stdout: '', stderr: '', notFound: true });
        if (err && err.killed) return resolve({ code: null, stdout: stdout ?? '', stderr: stderr ?? '', timedOut: true });
        resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: stdout ?? '', stderr: stderr ?? '' });
      });
    } catch (e) {
      resolve({ code: null, stdout: '', stderr: String(e?.message ?? e), notFound: e?.code === 'ENOENT' });
    }
  });
}

const lines = (text) => String(text ?? '').replace(/\r\n/g, '\n').split('\n');
const HOP_SEP = / --([^\s\[]+?)(?: \[([A-Z_/]+)\])?--> /g;

// "A --calls [INFERRED]--> B --calls/dispatches_to [INFERRED]--> C" → hops.
function parseChain(line) {
  const hops = [];
  const parts = [];
  let last = 0;
  let m;
  HOP_SEP.lastIndex = 0;
  while ((m = HOP_SEP.exec(line))) {
    parts.push({ label: line.slice(last, m.index), rel: m[1], conf: m[2] ?? null });
    last = HOP_SEP.lastIndex;
  }
  if (parts.length === 0) return hops;
  const labels = [...parts.map((p) => p.label), line.slice(last)].map((s) => s.trim());
  parts.forEach((p, i) => {
    const [relation, context = null] = p.rel.split('/');
    // "[EXTRACTED/INFERRED]" (aresta colapsada, research D5) → 1ª confiança.
    hops.push({ from: labels[i], to: labels[i + 1], relation, context, confidence: p.conf ? p.conf.split('/')[0] : null });
  });
  return hops;
}

export function parsePath(text) {
  const ls = lines(text);
  const warnings = ls.filter((l) => /^warning:/i.test(l.trim())).map((l) => l.trim());
  const out = (status, hops = []) => ({ status, hops, warnings });
  if (ls.some((l) => /^No unique node match/i.test(l.trim()))) return out('no-match');
  if (ls.some((l) => /^No (directed )?path found/i.test(l.trim()))) return out('no-path');
  const h = ls.findIndex((l) => /^Shortest path \(\d+ hops?\):/.test(l.trim()));
  if (h < 0) return out('unknown');
  const chain = ls.slice(h + 1).map((l) => l.trim()).filter((l) => l && !/^warning:/i.test(l)).join(' ');
  const hops = parseChain(chain);
  return hops.length ? out('ok', hops) : out('unknown');
}

export function parseAffected(text) {
  const ls = lines(text).map((l) => l.trimEnd());
  const base = { target: null, relations: [], depth: null, nodes: [] };
  if (ls.some((l) => /^No unique node match/i.test(l.trim()))) return { status: 'no-match', ...base };
  const t = ls.findIndex((l) => /^Affected nodes for /.test(l));
  if (t < 0) return { status: 'unknown', ...base };
  const r = { status: 'ok', ...base, target: ls[t].slice('Affected nodes for '.length).trim() };
  for (const l of ls.slice(t + 1)) {
    let m;
    if ((m = /^Relations:\s*(.*)$/.exec(l))) r.relations = m[1].split(',').map((s) => s.trim()).filter((s) => s && s !== '...');
    else if ((m = /^Depth:\s*(\d+)/.exec(l))) r.depth = Number(m[1]);
    else if ((m = /^- (.+) \[([^\]]+)\] (.+)$/.exec(l))) {
      const loc = m[3].trim();
      const fl = /^(.+):L(\d+)$/.exec(loc);
      r.nodes.push({
        label: m[1].trim(), relation: m[2],
        file: loc === '-' ? null : (fl ? fl[1] : loc),
        line: fl ? Number(fl[2]) : null,
      });
    }
  }
  if (r.nodes.length === 0) r.status = 'none';
  return r;
}

export async function graphifyPath({ from, to, graph, run = defaultRun, timeoutMs = 10000 }) {
  const args = ['path', from, to];
  if (graph) args.push('--graph', graph);
  const res = await run(graphifyCmd(), args, { timeoutMs });
  if (res?.notFound) return { status: 'missing' };
  if (res?.timedOut) return { status: 'timeout' };
  return parsePath(`${res?.stdout ?? ''}\n${res?.stderr ?? ''}`);
}

export async function graphifyAffected({ label, graph, depth, run = defaultRun, timeoutMs = 10000 }) {
  const args = ['affected', label];
  if (graph) args.push('--graph', graph);
  if (depth !== undefined) args.push('--depth', String(depth));
  const res = await run(graphifyCmd(), args, { timeoutMs });
  if (res?.notFound) return { status: 'missing' };
  if (res?.timedOut) return { status: 'timeout' };
  return parseAffected(`${res?.stdout ?? ''}\n${res?.stderr ?? ''}`);
}

// "graphify 0.9.65" → "0.9.65"; ausente/erro → null.
export async function graphifyVersion(run = defaultRun) {
  const res = await run(graphifyCmd(), ['--version'], { timeoutMs: 10000 });
  if (!res || res.notFound || res.code !== 0) return null;
  const m = /(\d+\.\d+\.\d+)/.exec(`${res.stdout ?? ''}`);
  return m ? m[1] : null;
}
