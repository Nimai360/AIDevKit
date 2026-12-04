// H7 graph-refresh (PostToolUse Edit|Write|MultiEdit): marca o grafo como sujo em
// <raiz>/.aidevkit/state/graph-dirty. Contrato: specs/004-fase-4-contexto-sessao/contracts/graph-dirty.md
import fs from 'node:fs';
import path from 'node:path';
import { runHook } from './lib/runtime.mjs';
import { findProjectRoot } from './lib/dossier.mjs';
import { isCodeFile } from './lib/guard-common.mjs';

const IGNORED = /^(node_modules|graphify-out|\.git|\.aidevkit)([\\/]|$)/;

await runHook('graph-refresh', (payload, { cwd }) => {
  const file = payload?.tool_input?.file_path;
  if (typeof file !== 'string' || !file || !cwd || !isCodeFile(file)) return { decision: 'allow' };
  const root = findProjectRoot(cwd, 8);
  if (!root) return { decision: 'allow' };
  const rel = path.relative(root, path.resolve(cwd, file));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || IGNORED.test(rel)) return { decision: 'allow' };
  // Também ignora node_modules etc. em qualquer nível.
  if (rel.split(/[\\/]/).some((s) => s === 'node_modules' || s === '.git')) return { decision: 'allow' };
  const dir = path.join(root, '.aidevkit', 'state');
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(path.join(dir, 'graph-dirty'), `${new Date().toISOString()}\n`, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  return { decision: 'allow' };
});
