// Verificador PHP (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md).
// Projeto = diretório do composer.json. Typecheck: phpstan do vendor, senão `php -l` por arquivo
// (`php -l` só checa o primeiro arquivo da linha). Testes: phpunit do vendor.
import path from 'node:path';
import { exists, findManifestDir, outputLines } from './project-files.mjs';

const EXTENSIONS = ['.php'];
export const MANIFESTS = ['composer.json'];
export const PHPUNIT = 'vendor/bin/phpunit';
const PHPSTAN = 'vendor/bin/phpstan';

export const hasPhpunit = (projectDir) => exists(path.join(projectDir, ...PHPUNIT.split('/')));

function detect(file, { root }) {
  return findManifestDir(path.dirname(path.resolve(file)), root, MANIFESTS);
}

function typecheck({ projectDir, files }) {
  if (files.length === 0) return [];
  if (exists(path.join(projectDir, ...PHPSTAN.split('/')))) {
    return [{
      cwd: projectDir, argv: ['php', PHPSTAN, 'analyse', '--no-progress', ...files], label: 'phpstan', reason: 'fallback: phpstan do vendor',
    }];
  }
  return files.map((f) => ({ cwd: projectDir, argv: ['php', '-l', f], label: 'php -l', reason: 'fallback: checagem de sintaxe' }));
}

function tests({ projectDir }) {
  if (!hasPhpunit(projectDir)) return [];
  return [{ cwd: projectDir, argv: ['php', PHPUNIT], label: 'phpunit', reason: 'fallback: suíte phpunit do projeto' }];
}

function failures(command, result) {
  const lines = outputLines(result);
  const out = [];
  const push = (l) => { if (l.trim() && !out.includes(l)) out.push(l); };
  lines.forEach((l, i) => {
    if (/(Parse|Fatal) error/.test(l) || /^\s*\d+\s+.+/.test(l) && /phpstan/.test(command?.argv?.join(' ') ?? '')) push(l);
    else if (/^\d+\) \S/.test(l)) {
      push(l);
      for (const n of lines.slice(i + 1, i + 3)) push(n);
    } else if (/^\s*\[ERROR\]|^\s*Line\s+/.test(l)) push(l);
  });
  return out;
}

export default { id: 'php', extensions: EXTENSIONS, detect, typecheck, tests, failures };
