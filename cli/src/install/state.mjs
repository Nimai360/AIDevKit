import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../lib/fsx.mjs';
import { kitHome } from '../../../plugins/deviakit-core/hooks/lib/paths.mjs';

export const statePath = (home) => path.join(kitHome(home), 'install-state.json');
export const syncStatePath = (home) => path.join(kitHome(home), 'sync-state.json');

// Estado ausente ou ilegível → null.
export function readState(home) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(home), 'utf8'));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : null;
  } catch {
    return null;
  }
}

const union = (a = [], b = []) => [...new Set([...a, ...b])];

// Funde no estado anterior: installedAt/backupDir só na primeira vez; listas são uniões entre execuções.
export function mergeState(prev, { kitVersion, kitRoot, now = new Date(), backup, installed, marketplacesAdded, retired, mcpRemoved }) {
  const p = prev ?? {};
  const iso = now.toISOString();
  return {
    kitVersion,
    kitRoot: kitRoot ?? p.kitRoot,
    installedAt: p.installedAt ?? iso,
    updatedAt: iso,
    backupDir: p.backupDir ?? backup ?? null,
    backups: union(p.backups, backup ? [backup] : []),
    pluginsInstalled: union(p.pluginsInstalled, installed),
    marketplacesAdded: union(p.marketplacesAdded, marketplacesAdded),
    retired: union(p.retired, retired),
    mcpRemoved: union(p.mcpRemoved, mcpRemoved),
  };
}

export function writeState(home, state) {
  fs.mkdirSync(path.dirname(statePath(home)), { recursive: true });
  writeAtomic(statePath(home), Buffer.from(JSON.stringify(state, null, 2) + '\n', 'utf8'));
}

export function removeStateFiles(home) {
  fs.rmSync(statePath(home), { force: true });
  fs.rmSync(syncStatePath(home), { force: true });
}
