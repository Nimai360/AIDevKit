// Grafo sujo → `graphify update .` em segundo plano (research.md D8).
// Marcador `<raiz>/.deviakit/state/graph-dirty` escrito pelo H7 (Fase 4,
// specs/004-fase-4-contexto-sessao/contracts/graph-dirty.md); consumido aqui pelo H10.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SPAWN_WAIT_MS = 500;

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// Sobe de `start` (inclusive) até `maxUp` níveis procurando um diretório `.deviakit`.
// Regra única: o H7 da Fase 4 re-exporta esta função.
export function findProjectRoot(start, maxUp = 8) {
  let dir = path.resolve(start);
  for (let i = 0; i <= maxUp; i++) {
    if (isDir(path.join(dir, '.deviakit'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

export function markerPath(root) {
  return path.join(root, '.deviakit', 'state', 'graph-dirty');
}

// 'none' (sem marcador) | 'started' | 'missing' (graphify ausente) | 'error'. Nunca lança.
export async function refreshGraphIfDirty(root, { spawnFn = spawn, log } = {}) {
  let result;
  try {
    const marker = markerPath(root);
    if (!fs.existsSync(marker)) return 'none';
    // Consome antes do spawn: se o graphify falhar, o próximo H7 recria o marcador.
    try { fs.unlinkSync(marker); } catch { /* outro processo já consumiu */ }
    result = await new Promise((resolve) => {
      let child;
      try {
        child = spawnFn('graphify', ['update', '.'], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
      } catch (e) {
        resolve(e?.code === 'ENOENT' ? 'missing' : 'error');
        return;
      }
      const timer = setTimeout(() => resolve('started'), SPAWN_WAIT_MS);
      child.once('spawn', () => { clearTimeout(timer); resolve('started'); });
      child.once('error', (e) => { clearTimeout(timer); resolve(e?.code === 'ENOENT' ? 'missing' : 'error'); });
      try { child.unref?.(); } catch { /* ignora */ }
    });
  } catch {
    result = 'error';
  }
  try { log?.(result); } catch { /* log nunca quebra */ }
  return result;
}
