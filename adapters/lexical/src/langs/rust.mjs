import { braceBlocks } from '../blocks.mjs';
import { joinUrl, matchClose } from '../expr.mjs';

const FN = /\bfn\s+(\w+)/dg;

function implType(rest) {
  let t = rest;
  for (let prev = ''; prev !== t;) { prev = t; t = t.replace(/<[^<>]*>/g, ''); }
  const f = /\bfor\b([\s\S]*)$/.exec(t);
  if (f) t = f[1];
  t = t.replace(/\bwhere\b[\s\S]*$/, '').trim();
  const m = /([\w:]+)\s*$/.exec(t);
  return m ? m[1].split('::').pop() : null;
}

function classify(header, hs, parent) {
  let last = null;
  for (const m of header.matchAll(FN)) last = m;
  if (last) return { kind: 'fn', name: last[1], cls: parent?.kind === 'class' ? parent.name : undefined, start: hs + last.indices[1][0] };
  const impl = /\bimpl\b([\s\S]*)$/d.exec(header);
  if (impl) {
    const name = implType(impl[1]);
    return name ? { kind: 'class', name, start: hs + impl.indices[0][0] } : null;
  }
  const tr = /\btrait\s+(\w+)/d.exec(header);
  return tr ? { kind: 'class', name: tr[1], start: hs + tr.indices[1][0] } : null;
}

const VERBS = 'get|post|put|delete|patch|head';
const ATTR = new RegExp(`#\\s*\\[\\s*(?:\\w+::)*(${VERBS}|options|route)\\s*\\(`, 'g');
const ROUTE = /\.\s*route\s*\(/g;
const NEST = /\.\s*nest\s*\(/g;
const SCOPE = /\bscope\s*\(/g;
const RESOURCE = /\bresource\s*\(/g;
const ACTIX_TO = new RegExp(`(?:\\w+::)*(${VERBS})\\s*\\(\\s*\\)\\s*\\.\\s*to\\s*\\(\\s*([\\w:]+)\\s*\\)`, 'g');

// Fim da cadeia de métodos que começa após o `)` em `closeIdx` (`.a(...).b(...)`).
function chainEnd(masked, closeIdx) {
  let i = closeIdx + 1;
  for (;;) {
    const m = /^\s*\.\s*\w+\s*(?:::\s*<[^>]*>\s*)?/.exec(masked.slice(i, i + 200));
    if (!m) return i;
    i += m[0].length;
    if (masked[i] === '(') {
      const c = matchClose(masked, i);
      if (c < 0) return i;
      i = c + 1;
    }
  }
}
const CHAIN_VERB = new RegExp(`(?:^|[.\\s:(])(${VERBS})\\s*\\(\\s*([\\w:]+)?`, 'g');
const STATIC_CALL = new RegExp(`\\b(?:reqwest|ureq|surf|isahc)\\s*::\\s*(?:blocking\\s*::\\s*)?(${VERBS})\\s*\\(`, 'g');
const RECV_CALL = new RegExp(`((?:[\\w$]+(?:\\.|::))*[\\w$]+)(?:\\s*\\(\\s*\\))?\\s*\\.\\s*(${VERBS})\\s*\\(`, 'g');

export default {
  name: 'rust',
  scanLang: 'rust',
  prefix: 'rs',
  exts: ['.rs'],
  clients: ['client', 'http', 'reqwest', 'http_client', 'httpclient'],
  classFallback: false,
  blocks: ({ masked }) => braceBlocks(masked, classify),
  analyze(ctx) {
    const { masked } = ctx;
    // #[get("/x")] (actix/rocket)
    for (const m of masked.matchAll(ATTR)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const b = ctx.headerBlock(m.index);
      if (!b || b.kind !== 'fn' || !args[0]) continue;
      const path = ctx.url(args[0].text)?.raw?.replace(/<[^<>]*>/g, '{}');
      let method = m[1].toUpperCase();
      if (m[1] === 'route') {
        const mm = args.map((a) => /^method\s*=\s*([\s\S]+)$/.exec(a.text)?.[1]).find(Boolean);
        method = mm ? ctx.lit(mm)?.toUpperCase() : null;
      }
      if (!path || !method || method === 'OPTIONS') { ctx.unresolved(); continue; }
      ctx.serve(method, path, ctx.ownerOfBlock(b), m.index);
    }
    // .route("/x", get(a).post(b)) (axum)
    // prefixos: axum .nest("/p", fn() | var | Router inline) e actix web::scope("/p")...; resource("/r") dá o caminho
    const nests = []; // { prefix, off, fn?, start?, end? }
    const scopes = []; // { prefix, start, end }
    const resources = []; // { path, start, end }
    for (const m of masked.matchAll(NEST)) {
      const open = m.index + m[0].length - 1;
      const args = ctx.callArgs(open);
      const prefix = args[0] && ctx.lit(args[0].text);
      if (prefix == null || !args[1]) continue;
      const t = args[1].text.trim();
      const call = /^([\w:]+)\s*\(\s*\)$/.exec(t);
      if (call) { nests.push({ prefix, off: m.index, fn: call[1].split('::').pop() }); continue; }
      if (/^\w+$/.test(t)) {
        let decl = null;
        for (const d of masked.matchAll(new RegExp(`\\blet\\s+(?:mut\\s+)?${t}\\b`, 'g'))) if (d.index < m.index) decl = d;
        if (decl) {
          const semi = masked.indexOf(';', decl.index);
          nests.push({ prefix, off: m.index, start: decl.index, end: semi < 0 ? masked.length : semi });
        }
        continue;
      }
      nests.push({ prefix, off: m.index, start: args[1].start, end: args[1].end });
    }
    for (const m of masked.matchAll(SCOPE)) {
      const open = m.index + m[0].length - 1;
      const a = ctx.callArgs(open)[0];
      const prefix = a && ctx.lit(a.text);
      const close = matchClose(masked, open);
      if (prefix != null && close > 0) scopes.push({ prefix, start: m.index, end: chainEnd(masked, close) });
    }
    for (const m of masked.matchAll(RESOURCE)) {
      const open = m.index + m[0].length - 1;
      const a = ctx.callArgs(open)[0];
      const p = a && ctx.lit(a.text);
      const close = matchClose(masked, open);
      if (p != null && close > 0) resources.push({ path: p, start: m.index, end: chainEnd(masked, close) });
    }
    const within = (list, off) => list.filter((r) => r.start !== undefined && r.start <= off && off < r.end).sort((a, b) => (b.end - b.start) - (a.end - a.start));
    const prefixAt = (off, depth = 0) => {
      const parts = [...within(nests, off), ...within(scopes, off)].sort((a, b) => (b.end - b.start) - (a.end - a.start)).map((r) => r.prefix);
      const own = ctx.ownerAt(off).name;
      const viaFn = depth < 5 ? nests.find((n) => n.fn === own) : null;
      return joinUrl(viaFn ? joinUrl(prefixAt(viaFn.off, depth + 1), viaFn.prefix) : '', ...parts);
    };
    for (const m of masked.matchAll(ROUTE)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      let path = args[0] && ctx.lit(args[0].text);
      let handler = args[1];
      let base = '';
      if (path == null) { // web::resource("/r").route(web::get().to(h))
        const res = within(resources, m.index).at(-1);
        if (!res || args.length !== 1) continue;
        path = '';
        base = res.path;
        handler = args[0];
      } else if (!handler) continue;
      const full = joinUrl(prefixAt(m.index), base, path);
      let text = handler.text;
      for (const v of handler.text.matchAll(ACTIX_TO)) { // actix: web::get().to(h)
        ctx.serve(v[1].toUpperCase(), full, ctx.handler(v[2], m.index), m.index);
        text = text.replace(v[0], ' '.repeat(v[0].length));
      }
      for (const v of text.matchAll(CHAIN_VERB)) {
        const owner = v[2] ? ctx.handler(v[2], m.index) : ctx.ownerAt(m.index);
        ctx.serve(v[1].toUpperCase(), full, owner, m.index);
      }
    }
    for (const m of masked.matchAll(STATIC_CALL)) {
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      ctx.call(m[1].toUpperCase(), a ? ctx.url(a.text) : null, 'reqwest', m.index);
    }
    for (const m of masked.matchAll(RECV_CALL)) {
      const client = ctx.matchClient(m[1]);
      if (!client) continue;
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      ctx.call(m[2].toUpperCase(), a ? ctx.url(a.text) : null, client, m.index);
    }
    for (const m of masked.matchAll(/\b(?:std\s*::\s*)?env\s*::\s*var(?:_os)?\s*\(|\b(?:option_)?env\s*!\s*\(/g)) {
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      const name = a && ctx.lit(a.text);
      if (name) ctx.env(name, m.index);
    }
  },
};
