import { braceBlocks } from '../blocks.mjs';
import { joinUrl, matchClose } from '../expr.mjs';

const FN = /\bfunc\s*(?:\(\s*(?:\w+\s+)?\*?\s*(\w+)(?:\[[^\]]*\])?\s*\)\s*)?(\w+)\s*(?:\[[^\]]*\]\s*)?\(/dg;

function classify(header, hs) {
  let last = null;
  for (const m of header.matchAll(FN)) last = m;
  if (!last) return null;
  return { kind: 'fn', name: last[2], cls: last[1], start: hs + last.indices[2][0] };
}

const REG = /(?<![\w.])((?:\w+\.)*\w+)\s*\.\s*(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|Any|Get|Post|Put|Delete|Patch|Head|Options|Handle|HandleFunc|PostForm)\s*\(/g;
const MIXED = new Set(['Get', 'Post', 'Put', 'Delete', 'Patch', 'Head', 'Options']);
const CLIENT_VERBS = new Set(['Get', 'Post', 'Head', 'PostForm']);

const GROUP = /(\w+)\s*:?=\s*(\w+)\s*\.\s*Group\s*\(/g;
const CHI_ROUTE = /(?<![\w.])(\w+)\s*\.\s*Route\s*\(/g;
const KAFKA = /\bkafka\s*\.\s*(Writer|Reader|WriterConfig|ReaderConfig)\s*\{/g;

export default {
  name: 'go',
  scanLang: 'go',
  prefix: 'go',
  exts: ['.go'],
  clients: ['http', 'client', 'httpClient'],
  classFallback: false,
  blocks: ({ masked }) => braceBlocks(masked, classify),
  analyze(ctx) {
    const { masked } = ctx;
    // prefixos de grupo: `x := r.Group("/p")` (vale na função) e chi `r.Route("/p", func(r chi.Router) {...})` (vale no bloco)
    const vars = []; // { name, prefix, scope }
    const ranges = []; // { name, prefix, start, end }
    const prefixOf = (recv, off) => {
      let best = null;
      for (const r of ranges) if (r.name === recv && r.start <= off && off < r.end && (!best || r.start > best.start)) best = r;
      if (best) return best.prefix;
      const scope = ctx.ownerAt(off).name;
      for (let i = vars.length - 1; i >= 0; i--) if (vars[i].name === recv && vars[i].scope === scope) return vars[i].prefix;
      return '';
    };
    for (const m of masked.matchAll(GROUP)) {
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      const p = a && ctx.lit(a.text);
      if (p != null) vars.push({ name: m[1], prefix: joinUrl(prefixOf(m[2], m.index), p), scope: ctx.ownerAt(m.index).name });
    }
    for (const m of masked.matchAll(CHI_ROUTE)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const p = args[0] && ctx.lit(args[0].text);
      const fn = args[1] && /^func\s*\(\s*(\w+)/.exec(args[1].text);
      if (p == null || !fn) continue;
      const open = masked.indexOf('{', args[1].start);
      const close = open < 0 ? -1 : matchClose(masked, open);
      if (close > 0) ranges.push({ name: fn[1], prefix: joinUrl(prefixOf(m[1], m.index), p), start: open, end: close });
    }
    for (const m of masked.matchAll(KAFKA)) {
      const close = matchClose(masked, m.index + m[0].length - 1);
      const t = close < 0 ? null : /\bTopic\s*:\s*"([^"]+)"/.exec(ctx.clean.slice(m.index, close));
      if (!t) continue;
      if (m[1].startsWith('Writer')) ctx.publishes(t[1], m.index);
      else ctx.consumes(t[1], ctx.ownerAt(m.index), m.index);
    }
    for (const m of masked.matchAll(REG)) {
      const [, recv, verb] = m;
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const client = MIXED.has(verb) || verb === 'PostForm' ? ctx.matchClient(recv) : null;
      if (client && CLIENT_VERBS.has(verb)) {
        ctx.call(verb === 'PostForm' ? 'POST' : verb.toUpperCase(), args[0] ? ctx.url(args[0].text) : null, client, m.index);
        continue;
      }
      if (verb === 'PostForm') continue;
      if (verb === 'Handle' || verb === 'HandleFunc') {
        const pat = args[0] && ctx.lit(args[0].text);
        if (pat == null || !args[1]) continue;
        const pm = /^([A-Z]+)\s+(\S.*)$/.exec(pat.trim());
        const owner = ctx.handler(args.at(-1).text, m.index);
        if (pm) { ctx.serve(pm[1], pm[2], owner, m.index); continue; }
        // gorilla/mux: HandleFunc("/x", h).Methods("GET")
        const tail = /^\s*\)\s*\.\s*Methods\s*\(/.exec(ctx.masked.slice(args.at(-1).end));
        const ms = tail && ctx.callArgs(args.at(-1).end + tail[0].length - 1).map((a) => ctx.lit(a.text)).filter(Boolean);
        if (ms?.length) for (const method of ms) ctx.serve(method, pat, owner, m.index);
        else ctx.serve('ANY', pat, owner, m.index); // net/http sem método no padrão
        continue;
      }
      // registro de rota: gin/echo (GET...) ou chi (Get...) com path literal "/..."
      const path = args[0] && ctx.lit(args[0].text);
      if (path == null || !path.startsWith('/') || args.length < 2) continue;
      ctx.serve(verb.toUpperCase(), joinUrl(prefixOf(recv, m.index), path), ctx.handler(args.at(-1).text, m.index), m.index);
    }
    for (const m of masked.matchAll(/\bhttp\s*\.\s*NewRequest(?:WithContext)?\s*\(/g)) {
      const args = ctx.callArgs(m.index + m[0].length - 1);
      const withCtx = m[0].includes('WithContext');
      const mt = args[withCtx ? 1 : 0]?.text ?? '';
      const method = ctx.lit(mt)?.toUpperCase() ?? /^http\.Method(\w+)$/.exec(mt)?.[1]?.toUpperCase();
      const u = args[withCtx ? 2 : 1];
      ctx.call(method, u ? ctx.url(u.text) : null, 'http', m.index);
    }
    for (const m of masked.matchAll(/\bos\s*\.\s*(?:Getenv|LookupEnv)\s*\(/g)) {
      const a = ctx.callArgs(m.index + m[0].length - 1)[0];
      const name = a && ctx.lit(a.text);
      if (name) ctx.env(name, m.index);
    }
  },
};
