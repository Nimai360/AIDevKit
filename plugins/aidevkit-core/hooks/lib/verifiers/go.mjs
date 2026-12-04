// Verificador Go (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md).
// Projeto = diretório do go.mod. `go vet` e `go test` só nos pacotes (diretórios) alterados.
import path from 'node:path';
import { findManifestDir, outputLines, pickLines } from './project-files.mjs';

const EXTENSIONS = ['.go'];
export const MANIFESTS = ['go.mod'];

// Pacote de um arquivo relativo ao módulo, no formato do `go` (`./a/b`; raiz = `.`). Contrato público.
export function goPackage(projectDir, file) {
  const rel = path.relative(projectDir, path.dirname(path.resolve(file))).split(path.sep).join('/');
  return rel === '' ? '.' : `./${rel}`;
}

const packagesOf = (projectDir, files) => [...new Set(files.map((f) => goPackage(projectDir, f)))].sort();

function detect(file, { root }) {
  return findManifestDir(path.dirname(path.resolve(file)), root, MANIFESTS);
}

function typecheck({ projectDir, files }) {
  const pkgs = packagesOf(projectDir, files);
  if (pkgs.length === 0) return [];
  return [{ cwd: projectDir, argv: ['go', 'vet', ...pkgs], label: 'go vet', reason: 'fallback: pacotes alterados' }];
}

function tests({ projectDir, files }) {
  const pkgs = packagesOf(projectDir, files);
  if (pkgs.length === 0) return [];
  return [{ cwd: projectDir, argv: ['go', 'test', ...pkgs], label: 'go test', reason: 'fallback: pacotes alterados' }];
}

const PATTERNS = [/^\s*--- FAIL: /, /^\S+\.go:\d+(:\d+)?: /, /^panic: /, /^FAIL\s+\S/];

function failures(command, result) {
  const lines = outputLines(result);
  const out = [];
  lines.forEach((l, i) => {
    if (!PATTERNS.some((re) => re.test(l))) return;
    if (!out.includes(l)) out.push(l);
    // Mensagens do t.Errorf vêm indentadas logo abaixo do `--- FAIL`.
    if (/--- FAIL: /.test(l)) {
      for (const n of lines.slice(i + 1, i + 4)) {
        if (/^\s{4,}\S/.test(n) && !out.includes(n)) out.push(n);
        else break;
      }
    }
  });
  return out.length > 0 ? out : pickLines(lines, [/\berror\b/i]);
}

export default { id: 'go', extensions: EXTENSIONS, detect, typecheck, tests, failures };
