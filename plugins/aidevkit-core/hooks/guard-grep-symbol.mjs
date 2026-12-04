#!/usr/bin/env node
// Bloqueia a tool Grep quando a busca e por SIMBOLO em arquivo de codigo e
// manda usar Serena (e graphify path, se o projeto tem grafo).
//
// Porque existe: lembrete nao muda o caminho mais curto. A diretriz do CLAUDE.md
// e proibicao, entao aqui e deny, nao aviso. O par deste guard para grep/rg pelo
// shell e o guard-shell-grep.mjs.
//
// Nao bloqueia: alvo que a Serena nao indexa (json, yaml, csproj, md, log...) e
// busca por texto literal (frase, mensagem de erro, palavra minuscula solta).
//
// Serena fora do ar: crie ~/.claude/aidevkit/serena-off (o legado ~/.claude/hooks/.serena-off continua aceito) para liberar; apague quando
// ela voltar.
//
// Node em vez de sed: o pattern e uma regex cheia de aspas e barras escapadas
// dentro do JSON, e recortar isso com sed trunca no primeiro \" .
import path from 'node:path';
import { CODE_EXT, CODE_TYPE, isCodeFile, extsOf, looksLikeSymbol, serenaOff, serenaReason } from './lib/guard-common.mjs';
import { runHook } from './lib/runtime.mjs';

// true = codigo, false = explicitamente nao-codigo, null = sem filtro (repo inteiro)
function targetsCode(input) {
  if (input.type) return CODE_TYPE.has(String(input.type).toLowerCase());
  if (input.glob) {
    const exts = extsOf(input.glob);
    return exts.length ? exts.some((e) => CODE_EXT.has(e)) : null;
  }
  if (path.extname(String(input.path || ''))) return isCodeFile(input.path);
  return null;
}

const ALLOW = { decision: 'allow' };

await runHook('guard-grep-symbol', (payload, { configDir, cwd }) => {
  if (payload.tool_name !== 'Grep') return ALLOW;
  if (serenaOff(configDir)) return ALLOW;

  const input = payload.tool_input || {};
  const pattern = String(input.pattern || '');
  if (!pattern) return ALLOW;
  if (targetsCode(input) === false) return ALLOW;
  if (!looksLikeSymbol(pattern)) return ALLOW;

  return {
    decision: 'deny',
    reason: serenaReason(
      'Grep',
      cwd,
      'Se a busca e por texto literal ou em arquivo que a Serena nao indexa, refaca o Grep com glob/type desse arquivo.'
    ),
  };
}, { timeoutMs: 8000 });
