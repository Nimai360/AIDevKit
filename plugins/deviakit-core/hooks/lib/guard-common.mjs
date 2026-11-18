// Partes comuns aos guards de PreToolUse (guard-grep-serena, guard-shell-grep-serena,
// guard-read-large-code).
import fs from 'node:fs';
import path from 'node:path';
import { kitHome } from './paths.mjs';

export const CODE_EXT = new Set(['cs', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java', 'rb', 'php', 'cpp', 'c', 'h', 'swift', 'kt']);
export const CODE_TYPE = new Set(['cs', 'csharp', 'ts', 'typescript', 'js', 'py', 'python', 'go', 'rust', 'java', 'ruby', 'php', 'cpp', 'c', 'swift', 'kotlin']);
const DECL_KEYWORD = /\b(class|interface|enum|struct|record|namespace|function|def|public|private|protected|internal|static|async|export|import|extends|implements)\b/;

export function isCodeFile(file) {
  return CODE_EXT.has(path.extname(String(file || '')).slice(1).toLowerCase());
}

// Extensoes de um glob/caminho: "*.cs" -> [cs], "**/*.{cs,ts}" -> [cs, ts], "src/" -> [].
export function extsOf(globOrPath) {
  const m = String(globOrPath || '').toLowerCase().match(/\.\{?([a-z0-9,]+)\}?$/);
  return m ? m[1].split(',') : [];
}

export function hasGraph(dir) {
  for (let d = dir; d; d = path.dirname(d) === d ? '' : path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'graphify-out', 'graph.json'))) return true;
  }
  return false;
}

export function looksLikeSymbol(pattern) {
  if (DECL_KEYWORD.test(pattern)) return true;
  // Tira ancoras e o sufixo de chamada/generico para sobrar so o nome.
  const bare = pattern
    .replace(/\\b|\^|\$/g, '')
    .replace(/(\\s[*+])?(\\\(|<|\\\.)?$/, '')
    .replace(/^\(|\)$/g, '');
  const ident = '[A-Za-z_]\\w*';
  if (!new RegExp(`^${ident}((\\\\?\\.|::|\\|)${ident})*$`).test(bare)) return false;
  // Palavra minuscula solta ("timeout") costuma ser texto, nao simbolo.
  return /[A-Z_]/.test(bare) || /[.|:]/.test(bare);
}

// Serena fora do ar: marcador libera a busca textual (a "autorizacao explicita" da
// diretriz). Novo: <kitHome>/serena-off (sobrevive a update do plugin); legado
// <home>/.claude/hooks/.serena-off continua aceito.
export function serenaOff(home) {
  return (
    fs.existsSync(path.join(kitHome(home), 'serena-off')) ||
    fs.existsSync(path.join(home, '.claude', 'hooks', '.serena-off'))
  );
}

export function serenaReason(what, cwd, literalHint) {
  let reason =
    `${what} bloqueado: busca de SIMBOLO em codigo vai pela Serena (diretriz do CLAUDE.md). ` +
    'Use mcp__serena__find_symbol (onde esta), find_referencing_symbols (quem chama/referencia), ' +
    'find_implementations (interface -> implementacao) ou get_symbols_overview (o que ha no arquivo). ' +
    'Carregue os schemas com ToolSearch se preciso.';
  if (hasGraph(cwd || process.cwd())) {
    reason +=
      ' Este projeto tem graphify-out/graph.json: para "como A chega ate B" rode `graphify path "A" "B"` em vez de varias buscas.';
  }
  return (
    reason +
    ' NAO contorne por outra ferramenta de busca textual. Se a Serena estiver fora do ar, PARE e peca autorizacao ao usuario. ' +
    literalHint
  );
}
