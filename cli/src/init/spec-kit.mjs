// Passo 4a do init: garante o Spec Kit (`specify init`) sem tocar nos arquivos existentes do projeto.
import fs from 'node:fs';
import path from 'node:path';
import { installCommand } from '../install/tools.mjs';

const ID = 'spec-kit';
const TIMEOUT_MS = 120000;

function hasSpecifyDir(root) {
  try {
    return fs.statSync(path.join(root, '.specify')).isDirectory();
  } catch {
    return false;
  }
}

export async function ensureSpecKit({ root, runner, manifest, os = process.platform, dryRun = false }) {
  if (hasSpecifyDir(root)) return { id: ID, status: 'present', message: 'Spec Kit já presente (.specify/).' };
  if (dryRun) return { id: ID, status: 'dry-run', message: 'Rodaria `specify init` para instalar o Spec Kit.' };

  const args = ['init', '--here', '--force', '--non-interactive', '--integration', 'claude', '--script', os === 'win32' ? 'ps' : 'sh'];
  let r;
  try {
    r = await runner.run('specify', args, { cwd: root, timeoutMs: TIMEOUT_MS });
  } catch (e) {
    return { id: ID, status: 'failed', message: `specify init falhou: ${e.message}` };
  }

  if (r.notFound) {
    const tool = manifest.tools.find((x) => x.name === 'specify');
    const cmd = tool ? installCommand(tool, os) : undefined;
    return { id: ID, status: 'skipped', message: `specify não encontrado${cmd ? ` → ${cmd}` : ''}` };
  }
  if (r.timedOut) return { id: ID, status: 'failed', message: `specify init excedeu ${TIMEOUT_MS / 1000}s` };
  if (r.code !== 0) {
    const first = (r.stderr || '').trim().split(/\r?\n/)[0] || `exit ${r.code}`;
    return { id: ID, status: 'failed', message: `specify init falhou: ${first}` };
  }
  return { id: ID, status: 'installed', message: 'Spec Kit instalado.', nextStep: 'constitution' };
}
