#!/usr/bin/env node
// Bloqueia grep/rg/git grep/Select-String pelo shell (Bash e PowerShell) quando a
// busca e por SIMBOLO em codigo. Par do guard-grep-symbol.mjs, que cobre a tool Grep:
// sem este, o bloqueio de la se contorna com `grep -rn` no shell.
//
// Substitui o remind-serena.sh, que so lembrava e casava contra o payload bruto.
// Aqui a linha de comando e tokenizada, porque bloquear exige saber QUEM e o
// comando e de onde vem a entrada - senao `git log | grep foo.ts` seria barrado.
//
// Nao bloqueia:
// - grep que filtra saida de outro comando (`... | grep X`): nao e busca em arquivo;
// - alvo que a Serena nao indexa (json, md, csproj, log...);
// - texto literal (frase, mensagem de erro, palavra minuscula solta);
// - `find -name` puro: acha arquivo, nao simbolo.
//
// Limite conhecido: nao enxerga grep dentro de $(...), crases ou `find -exec`.
import { CODE_EXT, CODE_TYPE, extsOf, looksLikeSymbol, serenaOff, serenaReason } from './lib/guard-common.mjs';
import { runHook } from './lib/runtime.mjs';

const GREP_CMDS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'findstr']);
const PS_GREP_CMDS = new Set(['select-string', 'sls']);
const PS_LIST_CMDS = new Set(['get-childitem', 'gci', 'ls', 'dir']);
const WRAPPERS = new Set(['rtk', 'proxy', 'sudo', 'command', 'time']);

// Flags que consomem o proximo token como valor.
const VALUE_FLAGS = new Set([
  '-e', '--regexp', '-f', '--file', '-A', '-B', '-C', '-m', '-d', '-j', '-g', '-t', '-T',
  '--include', '--exclude', '--exclude-dir', '--glob', '--iglob', '--type', '--type-not',
  '--max-count', '--max-depth', '--context', '--after-context', '--before-context',
]);
const PATTERN_FLAGS = new Set(['-e', '--regexp']);
const GLOB_FLAGS = new Set(['-g', '--glob', '--iglob', '--include']);
const TYPE_FLAGS = new Set(['-t', '--type']);
const PS_VALUE_PARAMS = new Set(['-pattern', '-path', '-literalpath', '-include', '-exclude', '-context', '-encoding', '-filter']);

// Quebra a linha em pipelines -> comandos -> tokens, respeitando aspas.
function parse(line) {
  const pipelines = [[[]]];
  let tok = '';
  let has = false;
  let quote = null;
  const cur = () => pipelines[pipelines.length - 1];
  const endToken = () => {
    if (has) cur()[cur().length - 1].push(tok);
    tok = '';
    has = false;
  };
  const endCommand = () => {
    endToken();
    cur().push([]);
  };
  const endPipeline = () => {
    endToken();
    pipelines.push([[]]);
  };

  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const next = line[i + 1];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && (next === '"' || next === '\\')) tok += line[++i];
      else tok += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      has = true;
    } else if (c === '\\' && next !== undefined && next !== '\n') {
      tok += line[++i];
      has = true;
    } else if (/\s/.test(c)) {
      if (c === '\n') endPipeline();
      else endToken();
    } else if (c === '|') {
      if (next === '|') {
        i++;
        endPipeline();
      } else {
        if (next === '&') i++;
        endCommand();
      }
    } else if (c === '&') {
      // `2>&1` e redirecionamento, nao separador.
      if (tok.endsWith('>')) {
        tok += c;
      } else {
        if (next === '&') i++;
        endPipeline();
      }
    } else if (c === ';') {
      endPipeline();
    } else {
      tok += c;
      has = true;
    }
  }
  endToken();
  return pipelines.map((p) => p.filter((cmd) => cmd.length)).filter((p) => p.length);
}

// Tira `rtk`, `sudo`, atribuicoes de ambiente e o caminho do executavel.
function normalize(tokens) {
  let t = tokens.slice();
  while (t.length && (WRAPPERS.has(t[0].toLowerCase()) || /^\w+=/.test(t[0]))) t = t.slice(1);
  if (!t.length) return { name: '', args: [] };
  let name = t[0].split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
  let args = t.slice(1);
  if (name === 'git' && args[0] === 'grep') {
    name = 'grep';
    args = args.slice(1);
  }
  return { name, args };
}

// xargs repassa a entrada como ARGUMENTO: `find ... | xargs grep X` busca em arquivo.
function unwrapXargs(cmd) {
  if (cmd.name !== 'xargs') return null;
  const i = cmd.args.findIndex((a) => GREP_CMDS.has(a.toLowerCase()));
  return i < 0 ? null : normalize(cmd.args.slice(i));
}

function readGrepArgs(args) {
  const search = { pattern: null, globs: [], types: [], paths: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--') && a.includes('=')) {
      const [flag, value] = [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)];
      if (PATTERN_FLAGS.has(flag)) search.pattern = value;
      else if (GLOB_FLAGS.has(flag)) search.globs.push(value);
      else if (TYPE_FLAGS.has(flag)) search.types.push(value);
    } else if (VALUE_FLAGS.has(a)) {
      const value = args[++i] ?? '';
      if (PATTERN_FLAGS.has(a)) search.pattern = value;
      else if (GLOB_FLAGS.has(a)) search.globs.push(value);
      else if (TYPE_FLAGS.has(a)) search.types.push(value);
    } else if (/^-t\w+$/.test(a)) {
      search.types.push(a.slice(2)); // rg -tcs
    } else if (a.startsWith('-') && a.length > 1) {
      // flag sem valor (-rn, -i, --hidden)
    } else if (/^\d*[<>]/.test(a)) {
      // redirecionamento (2>&1, >out.txt)
    } else if (search.pattern === null) {
      search.pattern = a;
    } else {
      search.paths.push(a);
    }
  }
  return search;
}

// Select-String -Pattern X -Path *.cs ; a lista de arquivos pode vir do Get-ChildItem antes do pipe.
function readPsArgs(args, upstreamArgs) {
  const search = { pattern: null, globs: [], types: [], paths: [] };
  const positional = [];
  const read = (list, isUpstream) => {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const flag = a.toLowerCase();
      if (PS_VALUE_PARAMS.has(flag)) {
        const value = list[++i] ?? '';
        if (flag === '-pattern') search.pattern = value;
        else if (flag !== '-context' && flag !== '-encoding' && flag !== '-exclude') search.paths.push(value);
      } else if (a.startsWith('-')) {
        // switch (-Recurse, -SimpleMatch)
      } else if (isUpstream) {
        search.paths.push(a);
      } else {
        positional.push(a);
      }
    }
  };
  read(args, false);
  read(upstreamArgs, true);
  if (search.pattern === null) search.pattern = positional.shift() ?? null;
  search.paths.push(...positional);
  return search;
}

// true = codigo, false = so alvo que nao e codigo, null = sem sinal (busca ampla)
function targetsCode(search) {
  const exts = [...search.globs, ...search.paths].flatMap(extsOf);
  if (exts.some((e) => CODE_EXT.has(e)) || search.types.some((t) => CODE_TYPE.has(t.toLowerCase()))) return true;
  return exts.length || search.types.length ? false : null;
}

function isSymbolSearch(search) {
  return Boolean(search.pattern) && targetsCode(search) !== false && looksLikeSymbol(search.pattern);
}

function findSymbolSearch(line) {
  for (const pipeline of parse(line)) {
    const cmds = pipeline.map(normalize);
    for (let i = 0; i < cmds.length; i++) {
      const cmd = cmds[i];
      const piped = i > 0;
      const viaXargs = unwrapXargs(cmd);
      if (viaXargs) {
        if (isSymbolSearch(readGrepArgs(viaXargs.args))) return true;
      } else if (GREP_CMDS.has(cmd.name)) {
        // Com entrada vinda do pipe, grep filtra a saida de outro comando.
        if (!piped && isSymbolSearch(readGrepArgs(cmd.args))) return true;
      } else if (PS_GREP_CMDS.has(cmd.name)) {
        // No PowerShell o pipe pode entregar ARQUIVOS (Get-ChildItem | Select-String).
        const upstream = piped ? cmds[i - 1] : null;
        if (upstream && !PS_LIST_CMDS.has(upstream.name)) continue;
        if (isSymbolSearch(readPsArgs(cmd.args, upstream ? upstream.args : []))) return true;
      }
    }
  }
  return false;
}

const ALLOW = { decision: 'allow' };

await runHook('guard-shell-grep', (payload, { configDir, cwd }) => {
  if (payload.tool_name !== 'Bash' && payload.tool_name !== 'PowerShell') return ALLOW;
  if (serenaOff(configDir)) return ALLOW;

  const command = String((payload.tool_input || {}).command || '');
  if (!command || !findSymbolSearch(command)) return ALLOW;

  return {
    decision: 'deny',
    reason: serenaReason(
      'Grep pelo shell',
      cwd,
      'Se a busca e por texto literal ou em arquivo que a Serena nao indexa, restrinja o comando a esse arquivo/extensao (--include, -g, caminho).'
    ),
  };
}, { timeoutMs: 8000 });
