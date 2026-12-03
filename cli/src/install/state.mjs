import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../lib/fsx.mjs';
import { kitDir } from '../../../plugins/deviakit-core/hooks/lib/paths.mjs';

// Todas as funções recebem a pasta de config da conta (configDir), não o home.
export const statePath = (configDir) => path.join(kitDir(configDir), 'install-state.json');
export const syncStatePath = (configDir) => path.join(kitDir(configDir), 'sync-state.json');

// Estado ausente ou ilegível → null.
export function readState(configDir) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(configDir), 'utf8'));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : null;
  } catch {
    return null;
  }
}

const union = (a = [], b = []) => [...new Set([...a, ...b])];

// Funde no estado anterior: installedAt/backupDir só na primeira vez; listas são uniões entre execuções.
export function mergeState(prev, { kitVersion, kitRoot, now = new Date(), backup, installed, marketplacesAdded, retired, mcpRemoved, configDir, peers, sharedItems, pluginRoot }) {
  const p = prev ?? {};
  const iso = now.toISOString();
  const allPeers = union(p.peers, peers);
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
    ...(configDir ? { configDir } : {}),
    ...(allPeers.length ? { peers: allPeers } : {}),
    ...(sharedItems?.length ? { sharedItems } : {}),
    ...(pluginRoot ? { pluginRoot } : {}),
  };
}

// Acrescenta contas à lista de pares do estado de uma conta já instalada (sem estado, não faz nada).
export function updatePeers(configDir, peers) {
  const s = readState(configDir);
  if (!s) return false;
  const next = union(s.peers, peers.filter((p) => p !== configDir));
  if (next.length === (s.peers ?? []).length) return true;
  writeState(configDir, { ...s, peers: next });
  return true;
}

// Pares ativos: contas listadas em peers cujo install-state.json existe e é legível → [{ dir, state }].
export function activePeers(state) {
  return (state?.peers ?? []).map((dir) => ({ dir, state: readState(dir) })).filter((p) => p.state);
}

// Entrega ids pendentes do uninstall (plugins/marketplaces/retire) ao estado de uma conta par.
export function transferPending(peerDir, ids) {
  const s = readState(peerDir);
  if (!s) return false;
  writeState(peerDir, {
    ...s,
    pluginsInstalled: union(s.pluginsInstalled, ids.pluginsInstalled),
    marketplacesAdded: union(s.marketplacesAdded, ids.marketplacesAdded),
    retired: union(s.retired, ids.retired),
  });
  return true;
}

export function writeState(configDir, state) {
  fs.mkdirSync(path.dirname(statePath(configDir)), { recursive: true });
  writeAtomic(statePath(configDir), Buffer.from(JSON.stringify(state, null, 2) + '\n', 'utf8'));
}

export function removeStateFiles(configDir) {
  fs.rmSync(statePath(configDir), { force: true });
  fs.rmSync(syncStatePath(configDir), { force: true });
}
