// Parser do coverprofile do `go test -coverprofile`. Retorno no formato de parseIstanbul: [{file, methods}]
// só de arquivos com ao menos um bloco executado (contagem > 0). O caminho vem como
// `<módulo>/<dir>/<arquivo>.go`: o prefixo do módulo (go.mod) vira `moduleRoot` (relativo à raiz do repo).
// Arquivos de outros módulos (dependências) são descartados. O coverprofile não traz funções: methods = [].
import path from 'node:path';
import { relativeTo } from './cobertura.mjs';

const BLOCK = /^(.+\.go):\d+\.\d+,\d+\.\d+ \d+ (\d+)$/;

export const goModulePath = (goModText) => /^\s*module\s+(\S+)/m.exec(String(goModText ?? ''))?.[1] ?? null;

export function parseCoverprofile(text, { modulePath, moduleRoot = '.', root }) {
  const lines = String(text ?? '').split(/\r?\n/);
  if (!/^mode: \w+/.test(lines[0] ?? '')) throw new Error('coverprofile inválido: sem a linha "mode:".');
  const prefix = modulePath ? `${modulePath}/` : null;
  const files = new Set();
  for (const line of lines.slice(1)) {
    const m = BLOCK.exec(line.trim());
    if (!m || Number(m[2]) === 0) continue;
    let file = null;
    if (prefix && m[1].startsWith(prefix)) file = path.posix.join(moduleRoot, m[1].slice(prefix.length));
    else if (path.isAbsolute(m[1])) file = relativeTo(m[1], root);
    if (file && !file.startsWith('../')) files.add(file);
  }
  return [...files].sort().map((file) => ({ file, methods: [] }));
}
