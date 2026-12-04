// `aidevkit tests-for <arquivo|símbolo> [--json] [--root <dir>]`: testes que exercitam o alvo.
// Usa a MESMA seleção do H10 (`selectTests`, FR-007); `--json` imprime a `Selection` sem alteração.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from './index.mjs';
import { walkFiles, readText, toRel } from './testmap/stacks/common.mjs';
import { sessionConfigDir } from '../../plugins/aidevkit-core/hooks/lib/paths.mjs';
import { loadConfig } from '../../plugins/aidevkit-core/hooks/lib/config.mjs';
import { loadTestmap } from '../../plugins/aidevkit-core/hooks/lib/testmap.mjs';
import { selectTests } from '../../plugins/aidevkit-core/hooks/lib/test-selection.mjs';
import { declaredSymbols } from '../../plugins/aidevkit-core/hooks/lib/test-heuristic.mjs';

const MAX_LINES = 25;
const MAX_WARNINGS = 3;
const USAGE = 'uso: aidevkit tests-for <arquivo|símbolo> [--json] [--root <dir>]';
const CODE_EXT = /\.(cs|ts|tsx|js|jsx|mjs|cjs|mts|cts)$/i;
export const TESTMAP_MISSING = 'testmap ausente; rode aidevkit index --tests';

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// Arquivos de código candidatos: os do testmap (`sources`) ou, sem testmap, os da árvore do projeto.
function codeFiles(root, testmap) {
  if (testmap) return Object.keys(testmap.sources).sort();
  return walkFiles(root).map((f) => toRel(root, f)).filter((f) => CODE_EXT.test(f));
}

// Símbolo → arquivo(s) declarante(s) (`declaredSymbols`, D4). `Calc.Add`: tenta do segmento mais à
// direita para a esquerda; o primeiro que algum arquivo declara decide (métodos .NET não são declarações
// de tipo, então `Add` cai para `Calc`). Não restringe por método: a seleção fica a do H10 (recall).
export function resolveSymbol(root, symbol, testmap) {
  const files = codeFiles(root, testmap);
  const declared = new Map();
  const decl = (f) => {
    if (!declared.has(f)) declared.set(f, new Set(declaredSymbols(f, readText(path.join(root, f)) ?? '')));
    return declared.get(f);
  };
  for (const name of symbol.split('.').filter(Boolean).reverse()) {
    const hits = files.filter((f) => decl(f).has(name));
    if (hits.length > 0) return hits;
  }
  return [];
}

function resolveTarget(root, target, testmap) {
  if (isFile(path.resolve(root, target))) return [toRel(root, path.resolve(root, target))];
  if (/[\\/]/.test(target) || CODE_EXT.test(target)) return [];
  return resolveSymbol(root, target, testmap);
}

const quote = (a) => (/\s/.test(a) ? `"${a}"` : a);

export function formatTestsFor(target, sel) {
  const head = `tests-for ${target}: ${sel.tests.length} ${sel.tests.length === 1 ? 'teste' : 'testes'} (modo ${sel.mode})`;
  const commands = sel.commands.slice(0, 3).map((c) => `comando: ${c.argv.map(quote).join(' ')}`);
  if (sel.commands.length > 3) commands.push(`… +${sel.commands.length - 3} comandos`);
  const warnings = sel.warnings.slice(0, MAX_WARNINGS).map((w) => `aviso: ${w}`);
  const room = MAX_LINES - 1 - commands.length - warnings.length;
  const rows = sel.tests.map((t) => `  ${t.id}  ${t.origin}`);
  const shown = rows.length > room ? [...rows.slice(0, room - 1), `  … +${rows.length - (room - 1)}`] : rows;
  return [head, ...shown, ...commands, ...warnings];
}

export async function main(args, {
  write = (s) => process.stdout.write(s), writeErr = (s) => process.stderr.write(s),
  home, env = process.env, now = new Date(),
} = {}) {
  let flags;
  let rest;
  try { ({ flags, rest } = parseArgs(args, { bool: ['json'], value: ['root'] })); } catch (e) { rest = []; flags = { err: e.message }; }
  if (flags.err || rest.length !== 1) {
    writeErr(`${USAGE}${flags.err ? ` (${flags.err})` : ''}\n`);
    return 2;
  }
  const root = path.resolve(flags.root ?? process.cwd());
  const target = rest[0];
  const { config, errors } = loadConfig({ cwd: root, configDir: home ? path.join(home, '.claude') : sessionConfigDir(env) });
  const loaded = config.testmap.enabled ? loadTestmap({ root }) : { testmap: null, warnings: [] };
  const files = resolveTarget(root, target, loaded.testmap);
  if (files.length === 0) {
    writeErr(`alvo não encontrado: ${target}\n`);
    return 1;
  }
  const sel = selectTests({ root, changedFiles: files.map((f) => path.join(root, f)), config, testmap: loaded.testmap, now });
  const extra = [...errors.map((e) => `config: ${e}`), ...loaded.warnings];
  if (!loaded.testmap && config.testmap.enabled && extra.length === 0) extra.push(TESTMAP_MISSING);
  sel.warnings = [...extra, ...sel.warnings];
  write(flags.json ? `${JSON.stringify(sel, null, 2)}\n` : `${formatTestsFor(target, sel).join('\n')}\n`);
  return 0;
}
