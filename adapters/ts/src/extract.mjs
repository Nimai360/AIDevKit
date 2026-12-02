// Adapter TS: chamadas HTTP de cliente (fetch/axios/clientes configurados) → boundaries (contracts/adapter.md).
import fs from 'node:fs';
import path from 'node:path';
import { Project, SyntaxKind, Node } from 'ts-morph';
import { normalizeRoute, routeId } from '../../../cli/src/index/routes.mjs';

const IGNORED = new Set(['node_modules', 'dist', 'build', '.git', '.deviakit']);
const CODE = /\.(ts|tsx|js|mjs)$/;
const VERBS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']);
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
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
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
