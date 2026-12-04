// Adapter léxico (python, go, rust, java, php, ruby): heurístico, determinístico, sem dependências.
// Remove comentários, reconhece literais e dono (função/método/classe) por linha; regras por linguagem em langs/.
import fs from 'node:fs';
import path from 'node:path';
import { analyzeFile, clientMatcher, createState } from './engine.mjs';
import python from './langs/python.mjs';
import go from './langs/go.mjs';
import rust from './langs/rust.mjs';
import java from './langs/java.mjs';
import php from './langs/php.mjs';
import ruby from './langs/ruby.mjs';

const LANGS = { python, go, rust, java, php, ruby };
const IGNORED = new Set(['node_modules', '.git', '.aidevkit', '.venv', 'venv', '__pycache__', 'vendor', 'target', 'build', 'dist', '.gradle']);
const MAX_BYTES = 2 * 1024 * 1024;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const slash = (p) => p.split(path.sep).join('/');

function listSources(root, exts) {
  const out = [];
  const go = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) {
      process.stderr.write(`aviso: diretório ilegível ${slash(path.relative(root, dir)) || '.'} (${e.code ?? e.message})\n`);
      return;
    }
    for (const e of entries.sort((a, b) => cmp(a.name, b.name))) {
      if (e.isDirectory()) { if (!IGNORED.has(e.name)) go(path.join(dir, e.name)); } else if (e.isFile() && exts.includes(path.extname(e.name))) out.push(path.join(dir, e.name));
    }
  };
  go(root);
  return out;
}

export function extractBoundaries({ root, config, lang }) {
  const L = LANGS[lang];
  if (!L) throw new Error(`linguagem sem suporte: ${lang} (use ${Object.keys(LANGS).join('|')})`);
  root = path.resolve(root);
  const configured = config?.boundaries?.httpClients;
  const matchClient = clientMatcher(Array.isArray(configured) && configured.length ? configured : L.clients);
  const state = createState();
  const sources = [];
  for (const file of listSources(root, L.exts)) {
    const rel = slash(path.relative(root, file));
    let src;
    try {
      if (fs.statSync(file).size > MAX_BYTES) { process.stderr.write(`aviso: ${rel} ignorado (maior que 2 MB)\n`); continue; }
      src = fs.readFileSync(file, 'utf8');
    } catch (e) {
      process.stderr.write(`aviso: ${rel} ilegível (${e.code ?? e.message})\n`);
      continue;
    }
    state.files++;
    sources.push({ rel, src });
  }
  // passada 1 (opcional por linguagem): índice de tipos de todos os arquivos; passada 2: regras
  if (L.index) for (const { rel, src } of sources) analyzeFile({ rel, src, lang: L, state, matchClient, phase: 'index' });
  for (const { rel, src } of sources) analyzeFile({ rel, src, lang: L, state, matchClient });
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    commit: null,
    lang,
    nodes: [...state.nodes.values()].sort((a, b) => cmp(a.id, b.id)),
    edges: [...state.edges.values()].sort((a, b) => cmp(a.kind, b.kind) || cmp(a.from, b.from) || cmp(a.to, b.to)),
    stats: { files: state.files, unresolved: state.unresolved },
  };
}
