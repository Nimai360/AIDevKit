// Monta o `Command` (contrato da Fase 3) dos testes selecionados. Puro: não spawna, não escreve.
// Reaproveita os helpers públicos da Fase 3: `testArgv` (dotnet) e `localBin` (node), sem `npx` nem shell.
import path from 'node:path';
import { DEFAULTS } from './config.mjs';
import { testArgv } from './verifiers/dotnet.mjs';
import { localBin } from './verifiers/node.mjs';

import { pytestArgv } from './verifiers/python.mjs';
import { CARGO_TEST_ARGV } from './verifiers/rust.mjs';
import { buildTool } from './verifiers/java.mjs';
import { PHPUNIT, hasPhpunit } from './verifiers/php.mjs';
import { rubySuiteArgv } from './verifiers/ruby.mjs';

export const MAX_FILTER_CHARS = 6000;
const FQN_CHARS = /^[A-Za-z0-9_.+`]+$/;
const JAVA_FQN = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/;
// Rótulo do testmap → id do verificador (Command.stack).
const STACK_IDS = {
  dotnet: 'dotnet', ts: 'node', node: 'node', python: 'python', go: 'go', rust: 'rust', java: 'java', php: 'php', ruby: 'ruby',
};
const TS_RUNNERS = ['vitest', 'jest'];

// Stacks cujo testmap identifica testes por arquivo/pacote/classe (python, go, rust, java, php, ruby).
export const FILE_STACKS = ['python', 'go', 'rust', 'java', 'php', 'ruby'];

// Convenção de arquivo de teste por stack. Fonte única para a descoberta do testmap (cli/src/testmap)
// e para os testes novos da seleção (test-selection.mjs).
const TEST_NAME = {
  python: /^(test_.*|.*_test)\.py$/,
  go: /_test\.go$/,
  java: /Tests?\.(java|kt)$/,
  php: /Test\.php$/,
  ruby: /(_spec|_test)\.rb$/,
};
const RUST_TEST_ATTRIBUTE = /#\[cfg\(test\)\]/;
const JAVA_PACKAGE = /^[ \t]*package\s+([\w.]+)/m;

// Testes que o arquivo `rel` (relativo à raiz, com "/") declara num projeto `stack` com raiz `projectRoot`.
// `read()` devolve o texto (só lido quando a convenção depende do conteúdo). Retorno: [{id, filter}].
export function stackTestEntries(stack, { rel, projectRoot, read = () => '' }) {
  const local = projectRoot === '.' || projectRoot === '' ? rel : rel.slice(projectRoot.length + 1);
  const name = path.posix.basename(rel);
  switch (stack) {
    case 'python': case 'php': case 'ruby':
      return TEST_NAME[stack].test(name) ? [{ id: `${stack}:${rel}`, filter: rel }] : [];
    case 'go': {
      if (!TEST_NAME.go.test(name)) return [];
      const dir = path.posix.dirname(local);
      return [{ id: `go:${rel}`, filter: dir === '.' ? '.' : `./${dir}` }];
    }
    case 'rust': {
      if (!rel.endsWith('.rs')) return [];
      const integration = /^tests\/[^/]+\.rs$/.test(local);
      return integration || RUST_TEST_ATTRIBUTE.test(read()) ? [{ id: `rust:${rel}`, filter: rel }] : [];
    }
    case 'java': {
      if (!TEST_NAME.java.test(name) || !/(^|\/)src\/test\//.test(local)) return [];
      const pkg = JAVA_PACKAGE.exec(read())?.[1];
      const cls = name.replace(/\.(java|kt)$/, '');
      const fqn = pkg ? `${pkg}.${cls}` : cls;
      return [{ id: `java:${fqn}`, filter: fqn }];
    }
    default:
      return [];
  }
}

const unsafeFile = (f) => typeof f !== 'string' || f === '' || f.startsWith('-');

// Comando dos testes selecionados de um projeto python/go/rust/java/php/ruby, com cwd = raiz do projeto.
// `filters`: arquivos relativos ao projeto (python, php, ruby), pacotes `./x` (go) ou FQNs (java).
// Retorno `{argv, whole}`: `whole` = roda a suíte do projeto (sem filtros; rust; php com mais de 1 arquivo;
// ruby com mais de 1 arquivo de minitest ou misto). `null` = recusado (filtro que o runner leria como opção)
// ou sem runner no projeto (php sem phpunit, ruby sem spec/ nem test/): o chamador usa o fallback.
export function buildStackTestArgv({ stack, projectDir, root = projectDir, filters = [], whole = false }) {
  const names = whole ? [] : [...new Set(filters)].sort();
  if (names.some(unsafeFile)) return null;
  const all = names.length === 0;
  const result = (argv, isWhole = all) => (argv ? { argv, whole: isWhole } : null);
  switch (stack) {
    case 'python':
      return result([...pytestArgv(projectDir), ...names]);
    case 'go':
      return result(['go', 'test', ...(all ? ['./...'] : names)]);
    case 'rust':
      return result([...CARGO_TEST_ARGV], true);
    case 'java': {
      if (!names.every((n) => JAVA_FQN.test(n))) return null;
      const { tool, bin } = buildTool(projectDir, root);
      if (all) return result([bin, '-q', 'test']);
      if (tool === 'maven') return result([bin, '-q', 'test', `-Dtest=${names.join(',')}`]);
      return result([bin, '-q', 'test', ...names.flatMap((n) => ['--tests', n])]);
    }
    case 'php':
      if (!hasPhpunit(projectDir)) return null;
      return names.length === 1 ? result(['php', PHPUNIT, names[0]]) : result(['php', PHPUNIT], true);
    case 'ruby': {
      if (!all && names.every((n) => n.endsWith('_spec.rb'))) return result(['bundle', 'exec', 'rspec', ...names]);
      if (!all && names.every((n) => n.endsWith('_test.rb'))) {
        return names.length === 1
          ? result(['bundle', 'exec', 'ruby', '-Itest', names[0]])
          : result(['bundle', 'exec', 'rake', 'test'], true);
      }
      return result(rubySuiteArgv(projectDir), true);
    }
    default:
      return null;
  }
}

// Rótulo curto do comando de testes de cada stack de arquivo.
export const STACK_TEST_LABEL = {
  python: 'pytest', go: 'go test', rust: 'cargo test', java: 'java test', php: 'phpunit', ruby: 'ruby tests',
};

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
