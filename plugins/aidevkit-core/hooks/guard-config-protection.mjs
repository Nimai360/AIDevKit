#!/usr/bin/env node
// Avisa (sem bloquear) quando a mudanca enfraquece lint/analyzer/compilador:
//  - editar config de lint/analyzer que ja existe (.editorconfig, Directory.Build.props,
//    tsconfig, eslint, prettier, biome, .ruleset...);
//  - .csproj/.props/.targets GANHANDO supressao (NoWarn, Nullable disable,
//    TreatWarningsAsErrors false, analyzers desligados);
//  - codigo GANHANDO supressao (#pragma warning disable, [SuppressMessage],
//    @ts-ignore, eslint-disable, noqa...).
//
// Porque existe: quando o check falha, o caminho mais curto e afrouxar a regra.
// Ideia do config-protection do ECC (affaan-m/ECC), adaptada a .NET.
//
// Padrao: liberar sempre. O hook nunca bloqueia nem pergunta (o usuario pode estar longe
// do PC); so injeta um aviso no contexto e na tela, para a mudanca ir ao relatorio final.
// Sem aviso quando o ULTIMO prompt humano ja pediu isso (cita o arquivo de config, ex.:
// "tsconfig", ou a supressao, ex.: "pragma", "NoWarn").
//
// Sempre livre: criar config novo, edicao comum, manter ou remover supressao.
import fs from 'node:fs';
import path from 'node:path';
import { isCodeFile, warn, lastHumanPrompt } from './lib/guard-common.mjs';
import { runHook } from './lib/runtime.mjs';

// Palavras que, no prompt do usuario, autorizam adicionar supressao. "warning"/"aviso"
// sozinhos NAO entram: "corrija os warnings" pede o contrario.
const SUPPRESSION_WORDS =
  /nowarn|pragma|suppress|supress|suprim|ts-ignore|ts-nocheck|ts-expect-error|eslint-disable|noqa|nullable|treatwarningsaserrors|analyzer/i;

// "tsconfig.json" -> "tsconfig"; ".eslintrc.json" -> "eslintrc"; "Directory.Build.props" -> "directory.build".
function configStem(base) {
  return base.replace(/^\./, '').replace(/\.(json|jsonc|js|cjs|mjs|ts|cts|mts|yml|yaml|props|targets)$/, '').split('.').slice(0, 2).join('.');
}

const CONFIG_FILES = [
  /^\.editorconfig$/,
  /^\.globalconfig$/,
  /^directory\.build\.(props|targets)$/,
  /\.ruleset$/,
  /^stylecop\.json$/,
  /^\.eslintrc(\..+)?$/,
  /^eslint\.config\.[cm]?[jt]s$/,
  /^\.prettierrc(\..+)?$/,
  /^prettier\.config\.[cm]?js$/,
  /^biome\.jsonc?$/,
  /^tsconfig(\..+)?\.json$/,
  /^\.stylelintrc(\..+)?$/,
];

const PROJECT_FILE = /\.(csproj|vbproj|fsproj|props|targets)$/;
const PROJECT_SUPPRESSIONS = [
  /<NoWarn>/gi,
  /<WarningsNotAsErrors>/gi,
  /<TreatWarningsAsErrors>\s*false/gi,
  /<Nullable>\s*disable/gi,
  /<RunAnalyzers[^>]*>\s*false/gi,
  /<EnableNETAnalyzers>\s*false/gi,
  /<WarningLevel>\s*0\s*</gi,
  /<AnalysisLevel>\s*none/gi,
];
const CODE_SUPPRESSIONS = [
  /#pragma\s+warning\s+disable/gi,
  /\[\s*(assembly\s*:\s*)?SuppressMessage\s*\(/gi,
  /eslint-disable/gi,
  /@ts-(ignore|nocheck|expect-error)/gi,
  /#\s*noqa/gi,
  /#\s*type\s*:\s*ignore/gi,
  /\/\/\s*ReSharper\s+disable/gi,
  /\/\/\s*nolint/gi,
];

function count(text, patterns) {
  return patterns.reduce((n, re) => n + (String(text).match(re) || []).length, 0);
}

function readOrEmpty(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// Texto antes/depois da mudanca, so do trecho tocado (Edit/MultiEdit) ou do arquivo (Write).
function beforeAfter(toolName, input, file) {
  if (toolName === 'Write') return [readOrEmpty(file), input.content || ''];
  const edits = toolName === 'MultiEdit' ? input.edits || [] : [input];
  return [edits.map((e) => e.old_string || '').join('\n'), edits.map((e) => e.new_string || '').join('\n')];
}

const HINT =
  ' Liberado (padrao do usuario), mas: se um check falhou, prefira corrigir o codigo a afrouxar a regra, ' +
  'e cite esta mudanca no relatorio final.';

await runHook('guard-config-protection', (payload) => {
  const toolName = payload?.tool_name;
  if (!['Edit', 'MultiEdit', 'Write'].includes(toolName)) return { decision: 'allow' };
  const input = payload.tool_input || {};
  if (!input.file_path) return { decision: 'allow' };
  const file = path.resolve(payload.cwd || process.cwd(), String(input.file_path));
  const base = path.basename(file).toLowerCase();
  // So le o transcript quando ja ia avisar (D2).
  const prompt = () => lastHumanPrompt(payload.transcript_path).toLowerCase();

  if (CONFIG_FILES.some((re) => re.test(base))) {
    if (!fs.existsSync(file)) return { decision: 'allow' };
    if (prompt().includes(configStem(base))) return { decision: 'allow' };
    return warn(`Edicao de config de lint/analyzer: ${path.basename(file)}.` + HINT);
  }

  let patterns = null;
  if (PROJECT_FILE.test(base)) patterns = PROJECT_SUPPRESSIONS;
  else if (isCodeFile(file)) patterns = CODE_SUPPRESSIONS;
  if (!patterns) return { decision: 'allow' };

  const [before, after] = beforeAfter(toolName, input, file);
  if (count(after, patterns) <= count(before, patterns)) return { decision: 'allow' };
  if (SUPPRESSION_WORDS.test(prompt())) return { decision: 'allow' };
  return warn(`A mudanca em ${path.basename(file)} adiciona supressao de aviso/lint/analyzer.` + HINT);
}, { timeoutMs: 8000 });
