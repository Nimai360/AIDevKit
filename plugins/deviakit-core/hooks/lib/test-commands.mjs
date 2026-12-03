// Monta o `Command` (contrato da Fase 3) dos testes selecionados. Puro: não spawna, não escreve.
// Reaproveita os helpers públicos da Fase 3: `testArgv` (dotnet) e `localBin` (node), sem `npx` nem shell.
import path from 'node:path';
import { DEFAULTS } from './config.mjs';
import { testArgv } from './verifiers/dotnet.mjs';
import { localBin } from './verifiers/node.mjs';

export const MAX_FILTER_CHARS = 6000;
const FQN_CHARS = /^[A-Za-z0-9_.+`]+$/;
// Rótulo do testmap → id do verificador (Command.stack).
const STACK_IDS = { dotnet: 'dotnet', ts: 'node', node: 'node' };
const TS_RUNNERS = ['vitest', 'jest'];

// Filtro `FullyQualifiedName~A|FullyQualifiedName~B`. `null` = rodar o projeto de teste inteiro
// (o chamador usa `testArgv` sem filtro): sem classes, classes demais, filtro longo ou nome fora do
// conjunto seguro. Rodar tudo é sempre o lado seguro; truncar o comando perderia testes.
export function buildDotnetTestArgv({ testProject, classes, config, artifactsDir }) {
  const max = config?.testmap?.dotnet?.maxFilterClasses ?? DEFAULTS.testmap.dotnet.maxFilterClasses;
  const names = [...new Set(classes ?? [])].sort();
  if (names.length === 0 || names.length > max) return null;
  if (!names.every((n) => typeof n === 'string' && FQN_CHARS.test(n))) return null;
  const expr = names.map((n) => `FullyQualifiedName~${n}`).join('|');
  if (expr.length > MAX_FILTER_CHARS) return null;
  return [...testArgv(testProject, artifactsDir), '--filter', expr];
}

// Runner a usar quando `testmap.ts.runner` é `auto`: vitest local, senão jest local, senão null.
export function pickTsRunner(projectDir, runner = DEFAULTS.testmap.ts.runner) {
  if (TS_RUNNERS.includes(runner)) return runner;
  return TS_RUNNERS.find((r) => localBin(projectDir, r) !== null) ?? null;
}

// `files` vazio = projeto inteiro. `null` = runner ausente (o chamador avisa "runner não instalado")
// ou arquivo que o runner leria como opção.
export function buildTsTestArgv({ runner, projectDir, files = [] }) {
  if (!TS_RUNNERS.includes(runner)) return null;
  if (files.some((f) => typeof f !== 'string' || f === '' || f.startsWith('-'))) return null;
  const bin = localBin(projectDir, runner);
  if (!bin) return null;
  if (runner === 'vitest') return [process.execPath, bin, 'run', ...files];
  return [process.execPath, bin, ...files, '--ci'];
}

function labelOf(argv) {
  if (argv[0] === 'dotnet') return 'dotnet test';
  const bin = path.basename(argv[1] ?? '').replace(/\.(mjs|cjs|js)$/, '');
  return bin || path.basename(argv[0]);
}

export function toCommand({ stack, cwd, argv, reason, estimatedMs, label }) {
  const id = STACK_IDS[stack];
  if (!id) throw new TypeError(`stack desconhecido: ${stack}`);
  const command = { stack: id, kind: 'tests', cwd: path.resolve(cwd), argv, label: label ?? labelOf(argv), reason };
  if (Number.isFinite(estimatedMs)) command.estimatedMs = estimatedMs;
  return command;
}
