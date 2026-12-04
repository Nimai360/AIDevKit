// Verificador Ruby (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md).
// Projeto = diretório do Gemfile. Typecheck: `ruby -wc` por arquivo (só o primeiro arquivo é checado).
// Testes: rspec com spec/, rake test (minitest) com test/.
import path from 'node:path';
import { findManifestDir, isDir, outputLines } from './project-files.mjs';

const EXTENSIONS = ['.rb'];
export const MANIFESTS = ['Gemfile'];

// argv da suíte inteira do projeto, ou null sem spec/ nem test/. Contrato público.
export function rubySuiteArgv(projectDir) {
  if (isDir(path.join(projectDir, 'spec'))) return ['bundle', 'exec', 'rspec'];
  if (isDir(path.join(projectDir, 'test'))) return ['bundle', 'exec', 'rake', 'test'];
  return null;
}

function detect(file, { root }) {
  return findManifestDir(path.dirname(path.resolve(file)), root, MANIFESTS);
}

function typecheck({ projectDir, files }) {
  return files.map((f) => ({ cwd: projectDir, argv: ['ruby', '-wc', f], label: 'ruby -wc', reason: 'fallback: checagem de sintaxe' }));
}

function tests({ projectDir }) {
  const argv = rubySuiteArgv(projectDir);
  if (!argv) return [];
  return [{ cwd: projectDir, argv, label: argv.slice(2).join(' '), reason: 'fallback: suíte do projeto' }];
}

function failures(command, result) {
  const lines = outputLines(result);
  const out = [];
  const push = (l) => { if (l.trim() && !out.includes(l)) out.push(l); };
  lines.forEach((l, i) => {
    if (/^rspec \.\//.test(l) || /syntax error/.test(l) || /\(\w+Error\)$/.test(l)) push(l);
    else if (/^\s*(Failure|Error):\s*$/.test(l) || /^\s*\d+\) (Failure|Error):/.test(l)) {
      push(l);
      for (const n of lines.slice(i + 1, i + 4)) push(n);
    }
  });
  return out;
}

export default { id: 'ruby', extensions: EXTENSIONS, detect, typecheck, tests, failures };
