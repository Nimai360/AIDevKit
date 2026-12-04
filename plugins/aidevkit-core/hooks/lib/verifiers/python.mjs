// Verificador Python (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md).
// Projeto = diretório do manifesto mais próximo. Typecheck: mypy quando configurado, senão py_compile.
import path from 'node:path';
import {
  anyFile, exists, findManifestDir, isDir, outputLines, pickLines, readText,
} from './project-files.mjs';

const EXTENSIONS = ['.py'];
export const MANIFESTS = ['pyproject.toml', 'setup.py', 'setup.cfg', /^requirements.*\.txt$/i];
export const TEST_FILE_NAME = /^(test_.*|.*_test)\.py$/;

// Prefixo que roda um módulo no ambiente do projeto: `uv run`/`poetry run` pelo lockfile, senão o python do PATH.
// Contrato público (testmap e seleção usam o mesmo prefixo).
export function pythonRunner(projectDir) {
  if (exists(path.join(projectDir, 'uv.lock'))) return { kind: 'uv', prefix: ['uv', 'run'] };
  if (exists(path.join(projectDir, 'poetry.lock'))) return { kind: 'poetry', prefix: ['poetry', 'run'] };
  return { kind: 'python', prefix: [] };
}

// argv base do pytest (sem arquivos). Com uv/poetry: `<prefixo> pytest -q`; sem: `python -m pytest -q`.
export function pytestArgv(projectDir) {
  const { kind, prefix } = pythonRunner(projectDir);
  return kind === 'python' ? ['python', '-m', 'pytest', '-q'] : [...prefix, 'pytest', '-q'];
}

function hasMypyConfig(projectDir) {
  if (exists(path.join(projectDir, 'mypy.ini')) || exists(path.join(projectDir, '.mypy.ini'))) return true;
  if (/^\s*\[tool\.mypy\]/m.test(readText(path.join(projectDir, 'pyproject.toml')))) return true;
  return /^\s*\[mypy\]/m.test(readText(path.join(projectDir, 'setup.cfg')));
}

export function hasPythonTests(projectDir) {
  if (isDir(path.join(projectDir, 'tests')) || isDir(path.join(projectDir, 'test'))) return true;
  return anyFile(projectDir, (name) => TEST_FILE_NAME.test(name));
}

function detect(file, { root }) {
  return findManifestDir(path.dirname(path.resolve(file)), root, MANIFESTS);
}

function typecheck({ projectDir, files }) {
  if (files.length === 0) return [];
  if (hasMypyConfig(projectDir)) {
    return [{ cwd: projectDir, argv: ['mypy', ...files], label: 'mypy', reason: 'fallback: mypy configurado no projeto' }];
  }
  return [{ cwd: projectDir, argv: ['python', '-m', 'py_compile', ...files], label: 'py_compile', reason: 'fallback: checagem de sintaxe' }];
}

function tests({ projectDir }) {
  if (!hasPythonTests(projectDir)) return [];
  return [{ cwd: projectDir, argv: pytestArgv(projectDir), label: 'pytest', reason: 'fallback: suíte pytest do projeto' }];
}

const PATTERNS = [
  /^(FAILED|ERROR) /, /\b(SyntaxError|IndentationError|TabError)\b/, /: error: /, /^E\s{2,}\S/,
];

function failures(command, result) {
  const lines = outputLines(result);
  const out = [];
  lines.forEach((l, i) => {
    if (/\b(SyntaxError|IndentationError|TabError)\b/.test(l) && /^\s*File "/.test(lines[i - 1] ?? '')) {
      if (!out.includes(lines[i - 1])) out.push(lines[i - 1]);
    }
  });
  for (const l of pickLines(lines, PATTERNS)) if (!out.includes(l)) out.push(l);
  return out;
}

export default { id: 'python', extensions: EXTENSIONS, detect, typecheck, tests, failures };
