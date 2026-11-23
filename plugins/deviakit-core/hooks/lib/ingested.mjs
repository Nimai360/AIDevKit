// Consulta o estado de ingestão (docs/_ingested/.ingest.json) para sugerir o .md no lugar do binário (H4).
// Nunca lança: qualquer problema => null.
import fs from 'node:fs';
import path from 'node:path';

const slash = (p) => p.replace(/\\/g, '/');

export function findIngested({ root, file, outDir = 'docs/_ingested' }) {
  try {
    const rel = slash(path.relative(root, path.resolve(root, file))).toLowerCase();
    const state = JSON.parse(fs.readFileSync(path.resolve(root, outDir, '.ingest.json'), 'utf8'));
    const key = Object.keys(state.sources ?? {}).find((k) => k.toLowerCase() === rel);
    if (!key) return null;
    const entry = state.sources[key];
    let stale = false;
    try {
      stale = fs.statSync(path.resolve(root, key)).mtimeMs > Date.parse(entry.convertedAt);
    } catch { /* fonte sumiu: não há o que comparar */ }
    return {
      parts: entry.parts.map(({ file: partFile, title }) => ({ file: partFile, title })),
      indexFile: `${slash(outDir).replace(/\/+$/, '')}/INDEX.md`,
      stale,
    };
  } catch {
    return null;
  }
}
