// `aidevkit docs-ingest`: converte .docx/.pdf/.pptx/.xlsx em Markdown fatiado (MarkItDown).
// Contrato: specs/006-fase-6-ferramentas-externas/contracts/docs-ingest.md
import fs from 'node:fs';
import path from 'node:path';
import { makeIo, parseFlags, UsageError } from './install.mjs';
import { ingestSources } from './docs-ingest/ingest.mjs';
import { sessionConfigDir } from '../../plugins/aidevkit-core/hooks/lib/paths.mjs';
import { loadConfig } from '../../plugins/aidevkit-core/hooks/lib/config.mjs';

const USAGE = 'aidevkit docs-ingest <caminho...> [--out <dir>] [--max-lines <n>] [--dry-run] [--json] [--root <dir>]';
const SKIP_DIRS = new Set(['node_modules', '.git', 'bin', 'obj']);
const VALUE_FLAGS = ['out', 'max-lines', 'root', 'home'];

// Separa caminhos posicionais das flags (valores de flag não são caminhos).
function splitArgs(argv) {
  const paths = [];
  const flags = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { paths.push(a); continue; }
    flags.push(a);
    if (VALUE_FLAGS.includes(a.slice(2)) && i + 1 < argv.length) flags.push(argv[++i]);
  }
  return { paths, flags };
}

function walk(dir, exts, outAbs, found) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || path.resolve(full) === outAbs) continue;
      walk(full, exts, outAbs, found);
    } else if (exts.includes(path.extname(e.name).toLowerCase())) found.push(full);
  }
}

export async function main(argv, ioIn = {}) {
  const io = makeIo(ioIn);
  const { paths, flags: flagArgs } = splitArgs(argv);
  let flags;
  try {
    flags = parseFlags(flagArgs, { bool: ['dry-run', 'json'], value: VALUE_FLAGS });
    if (paths.length === 0) throw new UsageError('informe ao menos um arquivo ou pasta');
    if (flags.maxLines !== undefined && !(Number.isInteger(+flags.maxLines) && +flags.maxLines >= 20)) {
      throw new UsageError(`--max-lines inválido: ${flags.maxLines} (inteiro >= 20)`);
    }
  } catch (e) {
    if (e instanceof UsageError) { io.err(`${e.message}\nuso: ${USAGE}`); return 2; }
    throw e;
  }

  const root = path.resolve(flags.root ?? ioIn.cwd ?? process.cwd());
  const { config } = loadConfig({ cwd: root, configDir: flags.home ? path.join(flags.home, '.claude') : sessionConfigDir(io.env) });
  const docs = {
    ...config.docsIngest,
    ...(flags.out && { outDir: flags.out }),
    ...(flags.maxLines && { maxLines: +flags.maxLines }),
  };
  const outAbs = path.resolve(root, docs.outDir);

  const files = [];
  const missing = [];
  for (const p of paths) {
    const abs = path.resolve(root, p);
    let st;
    try { st = fs.statSync(abs); } catch { missing.push(p); continue; }
    if (st.isDirectory()) walk(abs, docs.extensions, outAbs, files);
    else files.push(abs);
  }

  const { results } = await ingestSources({
    root, files, runner: io.runner, config: { docsIngest: docs }, now: io.now, dryRun: flags.dryRun,
  });
  for (const p of missing) results.push({ source: p, status: 'error', parts: 0, error: 'arquivo ou pasta inexistente' });

  const ok = results.every((r) => r.status !== 'error');
  if (flags.json) {
    io.out(JSON.stringify({ results, ok }));
  } else {
    for (const r of results) {
      if (r.status === 'converted') io.out(`convertido ${r.source} → ${r.parts} partes${flags.dryRun ? ' (dry-run)' : ''}`);
      else if (r.status === 'unchanged') io.out(`inalterado ${r.source}`);
      else io.err(`erro ${r.source}: ${r.error}`);
    }
  }
  return ok ? 0 : 1;
}
