import { braceBlocks } from '../blocks.mjs';
import { joinUrl, matchClose } from '../expr.mjs';

const CLASS = /\b(?:class|trait|interface|enum)\s+(\w+)/d;
const FN = /\bfunction\s*&?\s*(\w+)\s*\(/dg;

function classify(header, hs, parent) {
  let last = null;
  for (const m of header.matchAll(FN)) last = m;
  if (last) return { kind: 'fn', name: last[1], cls: parent?.kind === 'class' ? parent.name : undefined, start: hs + last.indices[1][0] };
  const c = CLASS.exec(header);
  return c ? { kind: 'class', name: c[1], start: hs + c.indices[1][0] } : null;
}

const LARAVEL = /\bRoute\s*::\s*(get|post|put|patch|delete|options|any)\s*\(/gi;
const GROUP_CALL = /->\s*group\s*\(|\bRoute\s*::\s*group\s*\(/g;
const MATCH = /\bRoute\s*::\s*match\s*\(/g;
const RESOURCE = /\bRoute\s*::\s*(resource|apiResource)\s*\(/g;
const RESOURCE_ACTIONS = [
  ['index', 'GET', ''], ['create', 'GET', '/create'], ['store', 'POST', ''], ['show', 'GET', '/{id}'],
  ['edit', 'GET', '/{id}/edit'], ['update', 'PUT', '/{id}'], ['update', 'PATCH', '/{id}'], ['destroy', 'DELETE', '/{id}'],
];
const SYMFONY =/#\[\s*(?:\\?[\w\\]*\\)?Route\s*\(/g;
const HTTP_FACADE = /\bHttp\s*::\s*(?:\w+\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*->\s*)*(get|post|put|patch|delete|head)\s*\(/g;
const RECV_CALL = /(\$?\w+(?:\s*(?:->|\?->|::)\s*\w+(?:\(\s*\))?)*)\s*(?:->|\?->)\s*(get|post|put|patch|delete|head|request|getAsync|postAsync|putAsync|deleteAsync|requestAsync)\s*\(/g;
const lastSeg = (s) => s.split('\\').pop();
const joinPath = joinUrl;

function laravelHandler(ctx, text, off) {
  const t = text.trim();
  const arr = /^\[\s*([\w\\]+)::class\s*,\s*['"](\w+)['"]\s*\]$/.exec(t);
  if (arr) return { name: `${lastSeg(arr[1])}.${arr[2]}`, line: ctx.lineOf(off), kind: 'method' };
  const str = ctx.lit(t);
  if (str && /^[\w\\]+@\w+$/.test(str)) { const [c, m] = str.split('@'); return { name: `${lastSeg(c)}.${m}`, line: ctx.lineOf(off), kind: 'method' }; }
  const inv = /^([\w\\]+)::class$/.exec(t);
  if (inv) return { name: lastSeg(inv[1]), line: ctx.lineOf(off), kind: 'method' };
  return ctx.ownerAt(off);
}

export default {
  name: 'php',
  scanLang: 'php',
  prefix: 'php',
  exts: ['.php'],
  clients: ['client', 'http', 'guzzle', 'httpclient'],
  classFallback: false,
  blocks: ({ masked }) => braceBlocks(masked, classify),
  analyze(ctx) {
    const { masked } = ctx;
    // grupos Laravel: Route::prefix('x')->group(fn) e Route::group(['prefix' => 'x'], fn); o prefixo vale no corpo
    const groups = [];
    for (const m of masked.matchAll(GROUP_CALL)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const body = args.at(-1);
      if (!body) continue;
      let prefix = '';
      if (m[0].startsWith('Route')) {
        prefix = (args.length > 1 && /['"]prefix['"]\s*=>\s*['"]([^'"]*)['"]/.exec(args[0].text)?.[1]) || '';
      } else {
        const from = Math.max(masked.lastIndexOf(';', m.index), masked.lastIndexOf('}', m.index), masked.lastIndexOf('{', m.index)) + 1;
        prefix = /(?:->|::)\s*prefix\s*\(\s*['"]([^'"]*)['"]/.exec(ctx.clean.slice(from, m.index))?.[1] ?? '';
      }
      if (prefix) groups.push({ prefix, start: body.start, end: body.end });
    }
    const prefixAt = (off) => joinPath(...groups.filter((g) => g.start <= off && off < g.end).sort((a, b) => (b.end - b.start) - (a.end - a.start)).map((g) => g.prefix));
    const handlerAt = (cls, action, off) => ({ name: `${lastSeg(cls)}.${action}`, line: ctx.lineOf(off), kind: 'method' });
    for (const m of masked.matchAll(LARAVEL)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const path = args[0] && ctx.url(args[0].text)?.raw;
      if (path == null || !args[1]) continue;
      ctx.serve(m[1].toUpperCase() === 'ANY' ? 'ANY' : m[1].toUpperCase(), joinPath(prefixAt(m.index), path), laravelHandler(ctx, args[1].text, m.index), m.index);
    }
    for (const m of masked.matchAll(MATCH)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const path = args[1] && ctx.url(args[1].text)?.raw;
      if (path == null || !args[2]) continue;
      for (const v of args[0].text.matchAll(/['"](\w+)['"]/g)) ctx.serve(v[1].toUpperCase(), joinPath(prefixAt(m.index), path), laravelHandler(ctx, args[2].text, m.index), m.index);
    }
    for (const m of masked.matchAll(RESOURCE)) {
      const open = m.index + m[0].length - 1;
      const args = ctx.callArgs(open);
      const name = args[0] && ctx.lit(args[0].text);
      const cls = args[1] && /([\w\\]+)::class/.exec(args[1].text)?.[1];
      if (!name || !cls) continue;
      const tail = /^\s*->\s*(only|except)\s*\(\s*\[([^\]]*)\]/.exec(ctx.clean.slice(matchClose(masked, open) + 1, matchClose(masked, open) + 200));
      const listed = tail ? [...tail[2].matchAll(/['"](\w+)['"]/g)].map((x) => x[1]) : null;
      const base = joinPath(prefixAt(m.index), name.replace(/\./g, '/{id}/'));
      for (const [action, method, suffix] of m[1] === 'resource' ? RESOURCE_ACTIONS : RESOURCE_ACTIONS.filter(([a]) => a !== 'create' && a !== 'edit')) {
        if (listed && (tail[1] === 'only') !== listed.includes(action)) continue;
        ctx.serve(method, joinPath(base, suffix), handlerAt(cls, action, m.index), m.index);
      }
    }
    // #[Route('/x', methods: ['POST'])] — classe dá o prefixo, método dá o resto
    const routes = new Map();
    for (const m of masked.matchAll(SYMFONY)) {
      const b = ctx.headerBlock(m.index);
      if (!b) continue;
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const named = (n) => args.map((a) => new RegExp(`^${n}\\s*:\\s*([\\s\\S]+)$`).exec(a.text)?.[1]).find(Boolean);
      const pt = named('path') ?? args.find((a) => !/^\w+\s*:(?!:)/.test(a.text))?.text;
      const ms = named('methods');
      routes.set(b, { path: pt ? ctx.url(pt)?.raw ?? '' : '', methods: ms ? [...ms.matchAll(/['"]([A-Za-z]+)['"]/g)].map((x) => x[1].toUpperCase()) : ['GET'], off: m.index });
    }
    for (const [b, r] of routes) {
      if (b.kind !== 'fn') continue;
      const prefix = b.parent?.kind === 'class' ? routes.get(b.parent)?.path ?? '' : '';
      for (const method of r.methods.length ? r.methods : ['GET']) ctx.serve(method, joinPath(prefix, r.path), ctx.ownerOfBlock(b), r.off);
    }
    for (const m of masked.matchAll(HTTP_FACADE)) {
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      ctx.call(m[1].toUpperCase(), a ? ctx.url(a.text) : null, 'Http', m.index);
    }
    for (const m of masked.matchAll(RECV_CALL)) {
      const client = ctx.matchClient(m[1]);
      if (!client) continue;
      const args = ctx.callArgs(m.index + m[0].length - 1);
      if (/^request/.test(m[2])) {
        ctx.call(args[0] && ctx.lit(args[0].text)?.toUpperCase(), args[1] && ctx.url(args[1].text), client, m.index);
      } else {
        ctx.call(m[2].replace(/Async$/, '').toUpperCase(), args[0] ? ctx.url(args[0].text) : null, client, m.index);
      }
    }
    for (const m of masked.matchAll(/(?<![\w$>:\\])(?:getenv|env)\s*\(|\$_ENV\s*\[/g)) {
      const a = ctx.argsAfter(m)[0];
      const name = a && ctx.lit(a.text);
      if (name) ctx.env(name, m.index);
    }
  },
};
