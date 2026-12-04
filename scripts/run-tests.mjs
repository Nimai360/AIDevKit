#!/usr/bin/env node
// `npm test`: roda `node --test` só sobre os testes JS do kit (padrão de descoberta do Node limitado a .cjs/.mjs/.js).
// Motivo: a partir do Node 22.18 o `node --test` sem argumentos também executa `.ts` (type stripping), e as
// fixtures TypeScript em pastas `test/` viram testes que falham. Listar os arquivos funciona em Node >= 20.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP = new Set(['node_modules', '.git', 'graphify-out', '.aidevkit', '.serena']);
const JS = /\.(c|m)?js$/;
const NAMED = /^(test|test-.+|.+[.\-_]test)\.(c|m)?js$/;

export function findTests(root) {
  const out = [];
  const walk = (dir, inTestDir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(p, inTestDir || e.name === 'test');
      } else if (JS.test(e.name) && (NAMED.test(e.name) || inTestDir)) out.push(path.relative(root, p));
    }
  };
  walk(root, false);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const files = findTests(root);
  const r = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files], { cwd: root, stdio: 'inherit' });
  process.exitCode = r.status ?? 1;
}
