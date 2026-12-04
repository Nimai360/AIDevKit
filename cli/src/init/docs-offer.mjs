// Passo 4b do init: oferece (nunca executa) a ingestão de documentos pesados do projeto.
import fs from 'node:fs';
import path from 'node:path';

const MAX_DEPTH = 6;
const MAX_LISTED = 5;
const SKIP_DIRS = new Set(['node_modules', '.git', 'bin', 'obj']);
const DEFAULTS = { outDir: 'docs/_ingested', extensions: ['.docx', '.pdf', '.pptx', '.xlsx'] };
const slash = (p) => p.replace(/\\/g, '/');

function alreadyIngested(root, outDir) {
  try {
    const state = JSON.parse(fs.readFileSync(path.join(root, outDir, '.ingest.json'), 'utf8'));
    return new Set(Object.keys(state.sources ?? {}).map((k) => slash(k).toLowerCase()));
  } catch {
    return new Set();
  }
}

export function findHeavyDocs({ root, extensions, outDir }) {
  const exts = new Set(extensions.map((e) => e.toLowerCase()));
  const out = slash(outDir).replace(/\/+$/, '');
  const known = alreadyIngested(root, outDir);
  const found = [];

  const visit = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // pasta ilegível não aborta a varredura
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = slash(path.relative(root, full));
      if (rel === out) continue;
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) visit(full, depth + 1);
      } else if (exts.has(path.extname(entry.name).toLowerCase()) && !known.has(rel.toLowerCase())) {
        found.push(rel);
      }
    }
  };
  visit(root, 0);
  return found.sort();
}

export function offerDocsIngest({ root, config = {} }) {
  const { outDir, extensions } = { ...DEFAULTS, ...(config.docsIngest ?? {}) };
  const files = findHeavyDocs({ root, extensions, outDir });
  if (!files.length) return { id: 'docs-offer', status: 'skipped', files, message: 'Nenhum documento pesado (.docx/.pdf/.pptx/.xlsx) para ingerir.' };
  const shown = files.slice(0, MAX_LISTED);
  const extra = files.length > MAX_LISTED ? ` (+${files.length - MAX_LISTED})` : '';
  return {
    id: 'docs-offer',
    status: 'offer',
    files,
    message: `${files.length} documento(s) pesado(s) encontrado(s). Para convertê-los em Markdown: aidevkit docs-ingest ${shown.join(' ')}${extra}`,
  };
}
