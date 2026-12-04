// Adapter TS: chamadas HTTP de cliente (fetch/axios/clientes configurados) → boundaries (contracts/adapter.md).
import fs from 'node:fs';
import path from 'node:path';
import { Project, SyntaxKind, Node } from 'ts-morph';
import { normalizeRoute, routeId } from '../../../cli/src/index/routes.mjs';

const IGNORED = new Set(['node_modules', 'dist', 'build', '.git', '.aidevkit']);
const CODE = /\.(ts|tsx|js|mjs)$/;
const VERBS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']);
// `api` fica de fora: é cliente no default (`api.*`); só vira servidor se atribuído de express()/Router()/fastify()/Hono.
const SERVER_RECV = new Set(['app', 'router', 'server', 'fastify', 'routes', 'r']);
const SERVER_INIT = /^(?:new\s+Hono|express\.Router|express|Router|fastify)\s*(?:<[^>]*>)?\s*\(/;
const SERVE_VERBS = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options', 'all']);
const NEST_VERBS = { Get: 'GET', Post: 'POST', Put: 'PUT', Delete: 'DELETE', Patch: 'PATCH', Head: 'HEAD', Options: 'OPTIONS', All: 'ANY' };
const DEFAULT_CLIENTS = ['fetch', 'axios', 'api.*'];
const slash = (p) => p.split(path.sep).join('/');
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function walk(root, onFile) {
  const go = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => cmp(a.name, b.name))) {
      if (IGNORED.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) go(p); else onFile(p);
    }
  };
  go(root);
}

// tsconfig.json mais raso (empate: ordem alfabética).
function nearestTsconfig(root) {
  const found = [];
  walk(root, (p) => { if (path.basename(p) === 'tsconfig.json') found.push(p); });
  return found.sort((a, b) => a.split(path.sep).length - b.split(path.sep).length || cmp(a, b))[0] ?? null;
}

const globRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');

// "axios" no config autoriza `axios(...)` e `axios.<verbo>(...)`; demais entradas são glob sobre o texto do callee.
function clientMatcher(clients) {
  const res = clients.flatMap((c) => (c === 'axios' ? [globRe('axios'), globRe('axios.*')] : [globRe(c)]));
  return (callee) => res.some((r) => r.test(callee));
}

// URL do 1º argumento → { raw, hint } para normalizeRoute; null = não resolvido.
function urlOf(arg) {
  if (!arg) return null;
  if (Node.isStringLiteral(arg) || Node.isNoSubstitutionTemplateLiteral(arg)) return { raw: arg.getLiteralText(), hint: 'exact' };
  if (Node.isTemplateExpression(arg)) {
    let raw = arg.getHead().getLiteralText();
    for (const span of arg.getTemplateSpans()) raw += '${' + span.getExpression().getText() + '}' + span.getLiteral().getLiteralText();
    return { raw, hint: 'exact' }; // normalizeRoute rebaixa para template quando há ${}
  }
  if (Node.isBinaryExpression(arg) && arg.getOperatorToken().getKind() === SyntaxKind.PlusToken) {
    const parts = [];
    const flat = (n) => {
      if (Node.isBinaryExpression(n) && n.getOperatorToken().getKind() === SyntaxKind.PlusToken) { flat(n.getLeft()); flat(n.getRight()); } else parts.push(n);
    };
    flat(arg);
    if (!parts.some((p) => Node.isStringLiteral(p) || Node.isNoSubstitutionTemplateLiteral(p))) return null;
    const raw = parts.map((p) => (Node.isStringLiteral(p) || Node.isNoSubstitutionTemplateLiteral(p) ? p.getLiteralText() : '${' + p.getText() + '}')).join('');
    return { raw, hint: 'guess' };
  }
  return null;
}

function httpMethod(callee, call) {
  const last = callee.split('.').at(-1).toUpperCase();
  if (callee.includes('.') && VERBS.has(last)) return last;
  const opts = call.getArguments()[1];
  if (opts && Node.isObjectLiteralExpression(opts)) {
    const prop = opts.getProperty('method');
    const init = prop && Node.isPropertyAssignment(prop) ? prop.getInitializer() : null;
    if (init && (Node.isStringLiteral(init) || Node.isNoSubstitutionTemplateLiteral(init))) return init.getLiteralText().toUpperCase();
  }
  return 'GET';
}

const clientName = (callee) => (callee === 'fetch' ? 'fetch' : callee.split('.')[0]);

// Função/método que contém a chamada; topo do módulo → <module>.
function owner(call) {
  for (let n = call.getParent(); n; n = n.getParent()) {
    if (Node.isFunctionDeclaration(n) || Node.isMethodDeclaration(n)) {
      const name = n.getName();
      if (name) return { name: Node.isMethodDeclaration(n) && n.getParent()?.getName?.() ? `${n.getParent().getName()}.${name}` : name, line: n.getStartLineNumber() };
    }
    if ((Node.isArrowFunction(n) || Node.isFunctionExpression(n)) && Node.isVariableDeclaration(n.getParent())) {
      return { name: n.getParent().getName(), line: n.getParent().getStartLineNumber() };
    }
  }
  return { name: '<module>', line: 1 };
}


const strArg = (n) => (n && (Node.isStringLiteral(n) || Node.isNoSubstitutionTemplateLiteral(n)) ? n.getLiteralText() : null);
const joinPath = (...parts) => '/' + parts.map((p) => String(p ?? '').replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');

// Variáveis do arquivo atribuídas de express()/Router()/fastify()/new Hono(): também são receptores de rota.
function serverReceivers(sf) {
  const names = new Set(SERVER_RECV);
  for (const d of sf.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
    const init = d.getInitializer();
    if (!init || !Node.isIdentifier(d.getNameNode())) continue;
    // Nome declarado no arquivo decide pelo inicializador (ex.: `const app = axios.create()` é cliente).
    if (SERVER_INIT.test(init.getText())) names.add(d.getName()); else names.delete(d.getName());
  }
  return names;
}

// `x.use('/p', router)` / `x.route('/p', router)`: router → { parent, prefix } (mesmo arquivo).
function mountPrefixes(sf, recvs) {
  const mounts = new Map();
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const ex = call.getExpression();
    if (!Node.isPropertyAccessExpression(ex) || !['use', 'route'].includes(ex.getName())) continue;
    const parent = ex.getExpression();
    const [a, b] = call.getArguments();
    const prefix = strArg(a);
    if (!Node.isIdentifier(parent) || !recvs.has(parent.getText()) || prefix === null || !b || !Node.isIdentifier(b)) continue;
    mounts.set(b.getText(), { parent: parent.getText(), prefix });
  }
  return (name) => {
    const parts = [];
    for (let cur = name, seen = new Set(); mounts.has(cur) && !seen.has(cur); ) {
      seen.add(cur);
      parts.unshift(mounts.get(cur).prefix);
      cur = mounts.get(cur).parent;
    }
    return parts;
  };
}

// `recv.verbo('/p', ..., handler)`: registro de rota (handler = identificador ou função), nunca chamada de cliente.
function serveCall(call, recvs) {
  const ex = call.getExpression();
  if (!Node.isPropertyAccessExpression(ex) || !SERVE_VERBS.has(ex.getName())) return null;
  const recv = ex.getExpression();
  const args = call.getArguments();
  if (!Node.isIdentifier(recv) || !recvs.has(recv.getText()) || args.length < 2) return null;
  const handler = args.at(-1);
  if (!(Node.isArrowFunction(handler) || Node.isFunctionExpression(handler) || Node.isIdentifier(handler))) return null;
  const sub = urlOf(args[0]);
  if (!sub) return null;
  const verb = ex.getName().toUpperCase();
  return { recv: recv.getText(), handler, sub, method: verb === 'ALL' ? 'ANY' : verb };
}

// Dono do handler: nome da função (identificador ou `function nome`); arrow anônima → dono envolvente.
function handlerOwner(handler, call) {
  if (Node.isIdentifier(handler)) return { name: handler.getText(), line: call.getStartLineNumber() };
  if (Node.isFunctionExpression(handler) && handler.getName()) return { name: handler.getName(), line: handler.getStartLineNumber() };
  return owner(call);
}

// process.env.X, process.env['X'], const { X } = process.env → nomes lidos (com o nó, para achar o dono).
function envReads(sf) {
  const out = [];
  for (const n of sf.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)) {
    if (n.getExpression().getText() === 'process.env') out.push({ key: n.getName(), node: n });
  }
  for (const n of sf.getDescendantsOfKind(SyntaxKind.ElementAccessExpression)) {
    const key = strArg(n.getArgumentExpression());
    if (key && n.getExpression().getText() === 'process.env') out.push({ key, node: n });
  }
  for (const d of sf.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
    const nameNode = d.getNameNode();
    if (!Node.isObjectBindingPattern(nameNode) || d.getInitializer()?.getText() !== 'process.env') continue;
    for (const el of nameNode.getElements()) if (!el.getDotDotDotToken()) out.push({ key: (el.getPropertyNameNode() ?? el.getNameNode()).getText(), node: el });
  }
  return out;
}

// NestJS: @Controller('p') + @Get(':id') → [{ method, path, node }].
function nestRoutes(sf) {
  const out = [];
  for (const cls of sf.getClasses()) {
    const ctl = cls.getDecorator('Controller');
    if (!ctl) continue;
    const prefix = strArg(ctl.getArguments()[0]) ?? '';
    for (const m of cls.getMethods()) {
      for (const dec of m.getDecorators()) {
        const verb = NEST_VERBS[dec.getName()];
        if (verb) out.push({ method: verb, raw: joinPath(prefix, strArg(dec.getArguments()[0]) ?? ''), node: m });
      }
    }
  }
  return out;
}

export function extractBoundaries({ root, config }) {
  root = path.resolve(root);
  const tsconfig = nearestTsconfig(root);
  const project = tsconfig
    ? new Project({ tsConfigFilePath: tsconfig, skipFileDependencyResolution: true })
    : new Project({ skipAddingFilesFromTsConfig: true, compilerOptions: { allowJs: true } });
  if (!tsconfig) {
    const files = [];
    walk(root, (p) => { if (CODE.test(p) && !p.endsWith('.d.ts')) files.push(p); });
    project.addSourceFilesAtPaths(files);
  }
  const allowed = clientMatcher(config?.boundaries?.httpClients ?? DEFAULT_CLIENTS);
  const nodes = new Map();
  const edges = new Map();
  let unresolved = 0;
  let files = 0;
  const sources = project.getSourceFiles()
    .filter((sf) => !sf.isDeclarationFile())
    .map((sf) => ({ sf, rel: slash(path.relative(root, sf.getFilePath())) }))
    .filter(({ rel }) => !rel.startsWith('..') && !path.isAbsolute(rel))
    .sort((a, b) => cmp(a.rel, b.rel));
  for (const { sf, rel } of sources) {
    files++;
    const addNode = (n) => nodes.set(n.id, n);
    const addEdge = (kind, from, to, meta) => { const key = `${kind}\u0000${from}\u0000${to}`; if (!edges.has(key)) edges.set(key, { from, to, kind, meta }); };
    const methodNode = (o) => { const id = `ts:${rel}#${o.name}`; addNode({ id, kind: 'method', name: o.name, file: rel, line: o.line, lang: 'ts' }); return id; };
    const recvs = serverReceivers(sf);
    const prefixOf = mountPrefixes(sf, recvs);
    const serveRoute = (method, raw, o, line) => {
      const r = normalizeRoute(method, raw, { confidence: 'exact' });
      if (!r) return;
      const to = routeId(r.method, r.path);
      addNode({ id: to, kind: 'route', method: r.method, path: r.path });
      addEdge('http_serves', methodNode(o), to, { at: `${rel}:${line}` });
    };
    for (const { method, raw, node } of nestRoutes(sf)) serveRoute(method, raw, owner(node.getFirstChildByKind(SyntaxKind.Identifier) ?? node), node.getStartLineNumber());
    for (const { key, node } of envReads(sf)) {
      const to = `cfg:env:${key}`;
      addNode({ id: to, kind: 'config', name: key });
      addEdge('reads_config', methodNode(owner(node)), to, { at: `${rel}:${node.getStartLineNumber()}` });
    }
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const serve = serveCall(call, recvs);
      if (serve) {
        serveRoute(serve.method, joinPath(...prefixOf(serve.recv), serve.sub.raw), handlerOwner(serve.handler, call), call.getStartLineNumber());
        continue;
      }
      const callee = call.getExpression().getText().replace(/\s+/g, '');
      if (!allowed(callee)) continue;
      const url = urlOf(call.getArguments()[0]);
      const r = url && normalizeRoute(httpMethod(callee, call), url.raw, { confidence: url.hint });
      if (!r) { unresolved++; continue; }
      const o = owner(call);
      const from = `ts:${rel}#${o.name}`;
      const to = routeId(r.method, r.path);
      nodes.set(from, { id: from, kind: 'method', name: o.name, file: rel, line: o.line, lang: 'ts' });
      nodes.set(to, { id: to, kind: 'route', method: r.method, path: r.path });
      const key = `${from}\u0000${to}`;
      if (!edges.has(key)) {
        edges.set(key, { from, to, kind: 'http_calls', meta: { confidence: r.confidence, at: `${rel}:${call.getStartLineNumber()}`, client: clientName(callee) } });
      }
    }
  }
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    commit: null,
    lang: 'ts',
    nodes: [...nodes.values()].sort((a, b) => cmp(a.id, b.id)),
    edges: [...edges.values()].sort((a, b) => cmp(a.kind, b.kind) || cmp(a.from, b.from) || cmp(a.to, b.to)),
    stats: { files, unresolved },
  };
}
