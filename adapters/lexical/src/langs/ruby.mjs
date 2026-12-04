import { rubyBlocks } from '../blocks.mjs';

const ROUTES_FILE = /(?:^|\/)config\/routes(?:\/[^/]+)?\.rb$/;
const OPENER_LINE = /(?:\bdo(?:\s*\|[^|]*\|)?|\{)\s*$/;
const CLIENT_CALL = /(?<![\w.:@$])([A-Z]\w*(?:::[A-Z]\w*)*|[a-z_]\w*(?:\s*\.\s*[a-z_]\w*)*)\s*\.\s*(get_response|post_form|get|post|put|delete|patch|head)\b/g;
const SINATRA = /^[ \t]*(get|post|put|patch|delete)[ \t]+\(?\s*['"]/gm;
const HTTP_VERB = { get_response: 'GET', post_form: 'POST' };

const ACTIONS = [
  ['index', 'GET', ''], ['create', 'POST', ''], ['new', 'GET', '/new'], ['show', 'GET', '/:id'],
  ['edit', 'GET', '/:id/edit'], ['update', 'PATCH', '/:id'], ['update', 'PUT', '/:id'], ['destroy', 'DELETE', '/:id'],
];
const SINGULAR = [
  ['show', 'GET', ''], ['create', 'POST', ''], ['new', 'GET', '/new'], ['edit', 'GET', '/edit'],
  ['update', 'PATCH', ''], ['update', 'PUT', ''], ['destroy', 'DELETE', ''],
];
const symbols = (s) => [...(s ?? '').matchAll(/:(\w+)/g)].map((m) => m[1]);
const handlerOf = (rest) => {
  const m = /(?:\bto:|=>)\s*['"]([\w/]+)#(\w+)['"]/.exec(rest);
  return m ? `${m[1].split('/').pop()}.${m[2]}` : null;
};
const joinPath = (parts) => '/' + parts.filter(Boolean).map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');

// config/routes.rb: namespace/scope/resources empilham prefixo; todo `do` empilha e `end` desempilha.
function railsRoutes(ctx) {
  const stack = [];
  const lines = ctx.clean.split('\n');
  let off = 0;
  lines.forEach((raw, i) => {
    const lineOff = off;
    off += raw.length + 1;
    const t = raw.trim();
    if (!t) return;
    const ends = (t.match(/(?<![\w.:@$])end(?![\w?!])/g) ?? []).length;
    const opens = OPENER_LINE.test(t) || /^(?:if|unless|case|begin|while|until)\b/.test(t);
    const owner = (name) => ({ name, line: i + 1, kind: 'method' });
    const prefix = () => stack.filter(Boolean);
    let push = '';
    let m;
    if ((m = /^namespace\s*\(?\s*[:'"](\w+)/.exec(t))) push = m[1];
    else if ((m = /^scope\b\s*\(?\s*(?:path:\s*)?['"]([^'"]*)['"]/.exec(t))) push = m[1];
    if ((m = /^(get|post|put|patch|delete|match)\s*\(?\s*(?:['"]([^'"]+)['"]|:(\w+))(.*)$/.exec(t))) {
      const h = handlerOf(m[4]);
      const full = joinPath([...prefix(), m[2] ?? m[3]]);
      let verbs = [m[1].toUpperCase()];
      if (m[1] === 'match') {
        const via = /\bvia:\s*(\[[^\]]*\]|:\w+)/.exec(m[4]);
        verbs = via ? symbols(via[1]).map((v) => (v === 'all' ? 'ANY' : v.toUpperCase())) : [];
      }
      if (h && verbs.length) for (const verb of verbs) ctx.serve(verb, full, owner(h), lineOff);
      else ctx.unresolved();
    } else if ((m = /^root\s*\(?\s*(?:to:\s*)?['"](\w+)#(\w+)['"]/.exec(t))) {
      ctx.serve('GET', joinPath(prefix()), owner(`${m[1]}.${m[2]}`), lineOff);
    } else if ((m = /^(resources?)\s+:(\w+)(.*)$/.exec(t))) {
      const [, kind, name, rest] = m;
      const only = /\bonly:\s*(\[[^\]]*\]|:\w+)/.exec(rest);
      const except = /\bexcept:\s*(\[[^\]]*\]|:\w+)/.exec(rest);
      const controller = /\bcontroller:\s*['"]([\w/]+)['"]/.exec(rest)?.[1].split('/').pop() ?? (kind === 'resource' && !name.endsWith('s') ? `${name}s` : name);
      for (const [action, verb, suffix] of kind === 'resources' ? ACTIONS : SINGULAR) {
        if (only && !symbols(only[1]).includes(action)) continue;
        if (except && symbols(except[1]).includes(action)) continue;
        ctx.serve(verb, joinPath([...prefix(), name, suffix]), owner(`${controller}.${action}`), lineOff);
      }
      if (opens) push = kind === 'resources' ? `${name}/:${name.replace(/s$/, '')}_id` : name;
    }
    if (ends && opens) return; // bloco de uma linha
    for (let k = 0; k < ends; k++) stack.pop();
    if (opens) stack.push(push);
  });
}

export default {
  name: 'ruby',
  scanLang: 'ruby',
  prefix: 'rb',
  exts: ['.rb'],
  clients: ['HTTParty', 'Faraday', 'RestClient', 'Typhoeus', 'Net::HTTP', 'HTTP', 'conn', 'connection', 'client'],
  classFallback: false,
  blocks: ({ masked, lineStarts }) => rubyBlocks(masked, lineStarts),
  analyze(ctx) {
    const { masked } = ctx;
    if (ROUTES_FILE.test(ctx.rel)) railsRoutes(ctx);
    else {
      for (const m of masked.matchAll(SINATRA)) {
        let eol = masked.indexOf('\n', m.index);
        if (eol < 0) eol = masked.length;
        if (!OPENER_LINE.test(masked.slice(m.index, eol))) continue;
        const args = ctx.restArgs(m.index + m[0].length - 1);
        const path = args[0] && ctx.url(args[0].text.replace(/\s*(?:do|\{)\s*(?:\|[^|]*\|)?\s*$/, ''))?.raw;
        if (path == null) { ctx.unresolved(); continue; }
        ctx.serve(m[1].toUpperCase(), path, ctx.ownerAt(m.index), m.index);
      }
    }
    // Sidekiq: Classe.perform_async publica msg:sidekiq:Classe; Classe#perform (include Sidekiq::Worker/Job) consome
    for (const m of masked.matchAll(/(?<![\w:])([A-Z]\w*(?:::[A-Z]\w*)*)\s*\.\s*perform_(?:async|in|at)\b/g)) ctx.publishes(`sidekiq:${m[1].split('::').pop()}`, m.index);
    if (/\binclude\s+Sidekiq::(?:Worker|Job)\b/.test(masked)) {
      for (const b of ctx.blocks) if (b.kind === 'fn' && b.name === 'perform' && b.cls) ctx.consumes(`sidekiq:${b.cls}`, ctx.ownerOfBlock(b), b.start);
    }
    for (const m of masked.matchAll(CLIENT_CALL)) {
      const client = ctx.matchClient(m[1].replace(/\s+/g, ''));
      if (!client) continue;
      const end = m.index + m[0].length;
      const paren = /^\s*\(/.exec(masked.slice(end));
      const args = paren ? ctx.callArgs(end + paren[0].length - 1) : ctx.restArgs(end);
      ctx.call(HTTP_VERB[m[2]] ?? m[2].toUpperCase(), args[0] ? ctx.url(args[0].text) : null, client, m.index);
    }
    for (const m of masked.matchAll(/\bENV\s*(?:\[|\.\s*fetch\s*\()/g)) {
      const a = ctx.argsAfter(m)[0];
      const name = a && ctx.lit(a.text);
      if (name) ctx.env(name, m.index);
    }
  },
};
