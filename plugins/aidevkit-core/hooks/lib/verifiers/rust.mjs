// Verificador Rust (contrato: specs/003-fase-3-feedback-licao/contracts/verifier.md).
// Projeto = crate do Cargo.toml mais próximo. `cargo check` e `cargo test` no crate inteiro.
import path from 'node:path';
import { findManifestDir, outputLines } from './project-files.mjs';

const EXTENSIONS = ['.rs'];
export const MANIFESTS = ['Cargo.toml'];
export const CARGO_TEST_ARGV = Object.freeze(['cargo', 'test', '--quiet']);

function detect(file, { root }) {
  return findManifestDir(path.dirname(path.resolve(file)), root, MANIFESTS);
}

function typecheck({ projectDir }) {
  return [{ cwd: projectDir, argv: ['cargo', 'check', '--quiet'], label: 'cargo check', reason: 'fallback: crate afetado' }];
}

function tests({ projectDir }) {
  return [{ cwd: projectDir, argv: [...CARGO_TEST_ARGV], label: 'cargo test', reason: 'fallback: crate afetado' }];
}

function failures(command, result) {
  const lines = outputLines(result);
  const out = [];
  lines.forEach((l, i) => {
    if (/^error(\[E\d+\])?: /.test(l)) {
      out.push(l);
      const where = lines[i + 1];
      if (where && /^\s*--> /.test(where)) out.push(where);
    } else if (/^test \S+ \.\.\. FAILED/.test(l) || /panicked at /.test(l)) {
      if (!out.includes(l)) out.push(l);
    }
  });
  return out;
}

export default { id: 'rust', extensions: EXTENSIONS, detect, typecheck, tests, failures };
