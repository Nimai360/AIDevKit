// Orquestrador de ingestão: hash -> conversão (MarkItDown) -> partes -> INDEX.
// Contrato: specs/006-fase-6-ferramentas-externas/contracts/docs-ingest.md e data-model.md.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic } from '../lib/fsx.mjs';
import { slugify, splitMarkdown, summarize } from './split.mjs';

export const MARKITDOWN_MISSING =
  'markitdown não encontrado → uv tool install "markitdown[docx,pdf,pptx,xlsx]==0.1.9"';

const DEFAULTS = { outDir: 'docs/_ingested', maxLines: 400 };
const slash = (p) => p.replace(/\\/g, '/');
const END_OF_HEADER = '-->\n\n';

function writeIfChanged(file, text, changedFiles) {
  const data = Buffer.from(text, 'utf8');
  try {
    if (fs.readFileSync(file).equals(data)) return;
  } catch { /* não existe: grava */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, data);
  changedFiles.push(file);
}

function loadState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (state && typeof state.sources === 'object' && state.sources) return state;
  } catch { /* ausente ou corrompido: recria */ }
  return { version: 1, sources: {} };
}

// Célula de tabela Markdown: sem `|` nem quebra de linha.
const cell = (text) => String(text).replace(/\|/g, '/').replace(/[\r\n]+/g, ' ');

function partText({ source, sha256, convertedAt, index, total, body }) {
  return `<!-- deviakit:ingested\nfonte: ${source}\nsha256: ${sha256}\nconvertido-em: ${convertedAt}\nparte: ${index}/${total}\n-->\n\n${body}\n`;
}

function summaryOf(root, file) {
  try {
    const text = fs.readFileSync(path.resolve(root, file), 'utf8');
    const at = text.indexOf(END_OF_HEADER);
    return summarize((at < 0 ? text : text.slice(at + END_OF_HEADER.length)).split(/\r?\n/));
  } catch {
    return '';
  }
}

function indexText(root, outDir, sources) {
  const prefix = `${slash(outDir)}/`;
  const rows = Object.values(sources).flatMap((s) =>
    s.parts.map((p) => `| ${cell(p.title)} | ${cell(p.file.startsWith(prefix) ? p.file.slice(prefix.length) : p.file)} | ${cell(summaryOf(root, p.file))} |`));
  return `# Documentos ingeridos\n\n| Título | Arquivo | Resumo |\n|---|---|---|\n${rows.join('\n')}\n`;
}

function uniqueSlug(base, used) {
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  used.add(slug);
  return slug;
}

export async function ingestSources({ root, files, runner, config = {}, now = () => new Date(), dryRun = false }) {
  const opts = { ...DEFAULTS, ...(config.docsIngest ?? {}) };
  const outAbs = path.resolve(root, opts.outDir);
  const stateFile = path.join(outAbs, '.ingest.json');
  const state = loadState(stateFile);
  const used = new Set(Object.values(state.sources).map((s) => s.slug));
  const changedFiles = [];
  const results = [];

  for (const input of files) {
    const abs = path.resolve(root, input);
    const source = slash(path.relative(root, abs));
    let bytes;
    try {
      bytes = fs.readFileSync(abs);
    } catch (e) {
      results.push({ source, status: 'error', parts: 0, error: e.message });
      continue;
    }
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const old = state.sources[source];
    if (old?.sha256 === sha256) {
      results.push({ source, status: 'unchanged', parts: old.parts.length });
      continue;
    }

    const run = await runner.run('markitdown', [abs], { timeoutMs: 300000 });
    if (run.notFound) {
      results.push({ source, status: 'error', parts: 0, error: MARKITDOWN_MISSING });
      continue;
    }
    if (run.code !== 0) {
      const why = (run.stderr || '').trim() || `exit ${run.code}`;
      results.push({ source, status: 'error', parts: 0, error: `conversão falhou: ${why}` });
      continue;
    }

    const base = path.basename(abs, path.extname(abs));
    const slug = old?.slug ?? uniqueSlug(slugify(base), used);
    const convertedAt = now().toISOString();
    const parts = splitMarkdown(run.stdout, { maxLines: opts.maxLines, fallbackTitle: base });
    const entries = parts.map((p, i) => ({
      file: slash(path.join(opts.outDir, slug, `${String(i + 1).padStart(2, '0')}-${slugify(p.title.replace(/ \(parte \d+\)$/, ''))}.md`)),
      title: p.title,
      lines: p.lines,
    }));

    if (!dryRun) {
      parts.forEach((p, i) => writeIfChanged(
        path.resolve(root, entries[i].file),
        partText({ source, sha256, convertedAt, index: i + 1, total: parts.length, body: p.body }),
        changedFiles,
      ));
      for (const orphan of old?.parts ?? []) {
        if (entries.some((e) => e.file === orphan.file)) continue;
        try {
          fs.rmSync(path.resolve(root, orphan.file));
          changedFiles.push(path.resolve(root, orphan.file));
        } catch { /* já removida */ }
      }
      state.sources[source] = { sha256, size: bytes.length, convertedAt, slug, parts: entries };
    }
    results.push({ source, status: 'converted', parts: entries.length });
  }

  if (!dryRun && results.some((r) => r.status === 'converted')) {
    state.sources = Object.fromEntries(Object.entries(state.sources).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    writeIfChanged(stateFile, `${JSON.stringify(state, null, 2)}\n`, changedFiles);
    writeIfChanged(path.join(outAbs, 'INDEX.md'), indexText(root, opts.outDir, state.sources), changedFiles);
  }
  return { results, changedFiles };
}
