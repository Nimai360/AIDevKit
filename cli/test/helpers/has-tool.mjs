import { spawnSync } from 'node:child_process';

// Ferramenta disponível = sai 0. No Windows (shell: true) comando ausente não preenche `.error`:
// o cmd devolve status 1 ("not recognized"), então checar `.error` dava falso positivo.
export function hasTool(cmd, args = ['--version'], { env } = {}) {
  const r = spawnSync(cmd, args, { shell: process.platform === 'win32', env, stdio: 'ignore', timeout: 30000 });
  return !r.error && r.status === 0;
}
