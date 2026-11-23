#!/usr/bin/env node
// Guarda da tool Read. Duas camadas, nesta ordem:
//
// (b) Arquivo pesado ou binario: .docx/.xlsx/.zip... (config guards.binaryExtensions)
//     sem `pages`, imagem > 1 MB, ou qualquer arquivo > guards.maxReadBytes lido por
//     inteiro (sem offset/limit) enchem o contexto sem retorno. `.pdf` com `pages`
//     passa. offset/limit/pages sao o unico sinal de "pedido explicito" no payload.
//
// (a) Codigo grande lido por inteiro (> guards.readLargeCodeLines): manda localizar o
//     trecho antes (graphify / Serena) para ler so o que interessa. Porque existe: o
//     graphify hook-guard so lembra, e abrir o arquivo inteiro continua sendo o
//     caminho mais curto. Ler 1300 linhas para achar um metodo e o gasto de token que
//     o grafo e a Serena existem para evitar.
//
// Nao bloqueia: arquivo inexistente (o Read reporta o erro), erro de stat, arquivo que
// nao e codigo ate maxReadBytes, e Read com offset/limit que nao cubra o arquivo todo.
// Por isso nao precisa de chave de escape: ler em trechos sempre funciona.
import fs from 'node:fs';
import path from 'node:path';
import { isCodeFile, hasGraph } from './lib/guard-common.mjs';
import { runHook } from './lib/runtime.mjs';
import { findIngested } from './lib/ingested.mjs';

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
const MAX_IMAGE_BYTES = 1048576;
const ALLOW = { decision: 'allow' };

function countLines(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (!text) return 0;
  const breaks = text.split('\n').length;
  return text.endsWith('\n') ? breaks - 1 : breaks;
}

const deny = (reason) => ({ decision: 'deny', reason });

await runHook('guard-read', (payload, { config, cwd: payloadCwd }) => {
  if (payload.tool_name !== 'Read') return ALLOW;
  const input = payload.tool_input || {};
  if (!input.file_path) return ALLOW;

  const cwd = payloadCwd || process.cwd();
  const file = path.resolve(cwd, String(input.file_path));
  const ext = path.extname(file).toLowerCase();
  const name = path.basename(file);

  let size;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return ALLOW;
    size = st.size;
  } catch {
    return ALLOW;
  }

  const hasWindow = input.offset != null || input.limit != null;
  const { binaryExtensions, maxReadBytes, readLargeCodeLines } = config.guards;

  // (b) binario / pesado
  if (binaryExtensions.some((e) => String(e).toLowerCase() === ext)) {
    if (ext === '.pdf' && input.pages) return ALLOW;
    const hint = ext === '.pdf'
      ? 'Passe o parametro pages (ex.: "1-5") ou converta para Markdown para texto.'
      : 'Converta para Markdown para texto ou peca o conteudo em texto ao usuario.';
    let reason = `Read bloqueado: ${name} e um arquivo binario (${ext}) e o texto cru nao e legivel. ${hint}`;
    const ingested = findIngested({ root: cwd, file: input.file_path, outDir: config.docsIngest?.outDir });
    if (ingested) {
      reason += ` Ja ingerido em Markdown: ${ingested.parts.map((p) => p.file).join(', ')} (indice: ${ingested.indexFile}). Leia esses arquivos.`;
      if (ingested.stale) reason += ' O Markdown pode estar desatualizado (fonte alterada): rode deviakit docs-ingest.';
    }
    return deny(reason);
  }
  if (IMAGE_EXT.has(ext)) {
    if (size > MAX_IMAGE_BYTES) {
      return deny(
        `Read bloqueado: imagem ${name} tem ${size} bytes (limite ${MAX_IMAGE_BYTES}). ` +
        'Reduza ou recorte a imagem antes de ler, ou peca ao usuario uma versao menor.'
      );
    }
    return ALLOW;
  }
  if (size > maxReadBytes && !hasWindow) {
    return deny(
      `Read bloqueado: ${name} tem ${size} bytes (limite ${maxReadBytes} para leitura inteira). ` +
      'Use offset/limit ou localize o trecho antes (Grep/Serena).'
    );
  }

  // (a) codigo grande. offset > 1 nunca e leitura inteira: libera antes de ler o arquivo.
  const offset = Number(input.offset) || 1;
  if (offset > 1) return ALLOW;
  if (!isCodeFile(file)) return ALLOW;
  let total;
  try {
    total = countLines(file);
  } catch {
    return ALLOW;
  }
  if (total <= readLargeCodeLines) return ALLOW;

  // Janela pedida: limit so livra se nao for o arquivo inteiro disfarcado.
  const limit = Number(input.limit) || 0;
  if (limit > 0 && limit < total) return ALLOW;

  let reason =
    `Read bloqueado: ${name} tem ${total} linhas (limite ${readLargeCodeLines} para ler codigo por inteiro). ` +
    'Localize o trecho antes e leia so ele com offset/limit. ' +
    'Serena: mcp__serena__get_symbols_overview (o que ha no arquivo) ou find_symbol com include_body (corpo de um simbolo).';
  if (hasGraph(cwd)) {
    reason +=
      ' Graphify: `graphify explain "<simbolo>"` devolve vizinhos com arquivo:linha; `graphify path "A" "B"` devolve a cadeia entre dois pontos.';
  }
  reason += ' Se precisar mesmo do arquivo todo, leia em trechos.';
  return deny(reason);
}, { timeoutMs: 8000 });
