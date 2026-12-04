// Motor compartilhado: contexto por arquivo (donos, argumentos, emissão de nós/arestas) usado pelas regras de cada linguagem.
import { normalizeRoute, routeId } from '../../../cli/src/index/routes.mjs';
import { scan, lineIndex } from './scan.mjs';
import { splitArgs, splitRange, matchClose, urlOf, plainLiteral } from './expr.mjs';
import { ownerAt, ownerOfBlock } from './blocks.mjs';

const globRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');

// Receptor (ex.: `self.client`, `requests`, `Net::HTTP`) casa com a lista de clientes? → nome casado | null.
export function clientMatcher(globs) {
  const res = globs.map(globRe);
  return (recv) => {
    const norm = String(recv).replace(/\s+/g, '').replace(/\(\)/g, '').replace(/\$/g, '');
    const segs = norm.split(/\?->|->|::|\./).filter(Boolean);
    for (const c of [norm, ...segs]) if (res.some((r) => r.test(c))) return c;
    return null;
  };
}

export function createState() {
  return { nodes: new Map(), edges: new Map(), types: new Map(), unresolved: 0, files: 0 };
}

export function analyzeFile({ rel, src, lang, state, matchClient, phase = 'analyze' }) {
  const { clean, masked, lineStarts, strNl } = scan(src, lang.scanLang);
  const lineOf = (off) => lineIndex(lineStarts, off);
  const blocks = lang.blocks({ masked, lineStarts, strNl });
  const prefix = lang.prefix;
  const at = (off) => `${rel}:${lineOf(off)}`;

  const setNode = (n) => { if (!state.nodes.has(n.id)) state.nodes.set(n.id, n); };
  const addEdge = (kind, from, to, meta) => {
    const key = `${kind}\u0000${from}\u0000${to}`;
    if (!state.edges.has(key)) state.edges.set(key, { from, to, kind, meta });
  };
  const ownerNode = (o) => {
    const id = `${prefix}:${rel}#${o.name}`;
    setNode({ id, kind: o.kind ?? 'method', name: o.name, file: rel, line: o.line, lang: prefix });
    return id;
  };

  const ctx = {
    rel, clean, masked, lineStarts, blocks, lang: lang.name,
    lineOf,
    ownerAt: (off) => ownerAt(blocks, off, lineOf, lang.classFallback),
    ownerOfBlock: (b) => ownerOfBlock(b, lineOf),
    // primeira função declarada depois de `off` (decorators Python)
    nextFn: (off) => { const b = blocks.find((x) => x.kind === 'fn' && x.start > off); return b ? ownerOfBlock(b, lineOf) : null; },
    // bloco (fn/class) cujo cabeçalho (anotações/atributos) contém `off`
    headerBlock: (off) => blocks.find((b) => b.hdrStart <= off && off < b.start) ?? null,
    callArgs: (open) => splitArgs(clean, masked, open),
    // args após um match que termina em `(` ou `[`
    argsAfter: (m) => {
      const open = m.index + m[0].length - 1;
      if (masked[open] === '(') return splitArgs(clean, masked, open);
      const close = matchClose(masked, open);
      return close < 0 ? [] : splitRange(clean, masked, open + 1, close);
    },
    // chamada sem parênteses (Ruby): resto da linha
    restArgs: (from) => {
      let eol = masked.indexOf('\n', from);
      if (eol < 0) eol = masked.length;
      return splitRange(clean, masked, from, eol);
    },
    url: (text) => urlOf(text, lang.scanLang),
    lit: (text) => plainLiteral(text, lang.scanLang),
    matchClient,
    unresolved: () => { state.unresolved++; },
    // handler registrado por chamada: identificador → dono = handler; closure → função que registra
    handler: (text, off) => {
      const t = String(text).trim().replace(/^&+/, '').replace(/\(\)$/, '');
      if (!/^[A-Za-z_][\w.:]*$/.test(t) || /^(?:func|async|move|function|fn|lambda)$/.test(t)) return ctx.ownerAt(off);
      const name = t.replace(/::/g, '.');
      const local = blocks.find((b) => b.kind === 'fn' && !b.cls && b.name === name);
      return { name, line: local ? lineOf(local.start) : lineOf(off), kind: 'method' };
    },
    serve: (method, raw, owner, off) => {
      const r = normalizeRoute(method, raw, { confidence: 'exact' });
      if (!r) { state.unresolved++; return; }
      const from = ownerNode(owner);
      const to = routeId(r.method, r.path);
      setNode({ id: to, kind: 'route', method: r.method, path: r.path });
      addEdge('http_serves', from, to, { at: at(off) });
    },
    call: (method, spec, client, off) => {
      const r = method && spec ? normalizeRoute(method, spec.raw, { confidence: spec.hint }) : null;
      if (!r) { state.unresolved++; return; }
      const from = ownerNode(ctx.ownerAt(off));
      const to = routeId(r.method, r.path);
      setNode({ id: to, kind: 'route', method: r.method, path: r.path });
      addEdge('http_calls', from, to, { confidence: r.confidence, at: at(off), client });
    },
    cfgKey: (key, off, withEnv = false) => {
      const id = withEnv ? `cfg:env:${key}` : `cfg:${key}`;
      const from = ownerNode(ctx.ownerAt(off));
      setNode({ id, kind: 'config', name: key });
      addEdge('reads_config', from, id, { at: at(off) });
    },
    env: (name, off) => ctx.cfgKey(name, off, true),
    // mensageria: dono publica no tópico / tópico é consumido pelo dono (handler)
    topic: (name, off) => {
      const id = `msg:${name}`;
      setNode({ id, kind: 'topic', name });
      return id;
    },
    publishes: (name, off) => {
      const from = ownerNode(ctx.ownerAt(off));
      addEdge('publishes', from, ctx.topic(name, off), { at: at(off) });
    },
    consumes: (name, owner, off) => {
      const to = ownerNode(owner);
      addEdge('consumes', ctx.topic(name, off), to, { at: at(off) });
    },
    // 1ª passada (lang.index): registra tipos declarados no projeto; 2ª: resolve interface → implementação
    declareType: (name, off) => {
      const list = state.types.get(name) ?? [];
      list.push({ id: `${prefix}:${rel}#${name}`, name, file: rel, line: lineOf(off) });
      state.types.set(name, list);
    },
    diBind: (ifaceName, implOwner, off) => {
      const hit = state.types.get(ifaceName);
      if (!hit || hit.length !== 1) return;
      const t = hit[0];
      setNode({ id: t.id, kind: 'type', name: t.name, file: t.file, line: t.line, lang: prefix });
      addEdge('di_binds', t.id, ownerNode(implOwner), { lifetime: 'Singleton', at: at(off) });
    },
  };
  if (phase === 'index') lang.index?.(ctx);
  else lang.analyze(ctx);
}
