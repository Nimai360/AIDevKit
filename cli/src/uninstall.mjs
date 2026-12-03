import fs from 'node:fs';
import path from 'node:path';
import { runCommand, AbortError, UsageError, targets, childEnvOf, displayDir } from './install.mjs';
import { restoreBackup } from './install/backup.mjs';
import { readState, removeStateFiles, statePath, writeState, activePeers, transferPending } from './install/state.mjs';

const TIMEOUT_MS = 120000;

const isUnder = (root, dir) => {
  const rel = path.relative(path.resolve(root), path.resolve(dir));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

function listBackups(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((n) => n.startsWith('deviakit-')).sort().map((n) => path.join(root, n));
}

// Decide o backup ANTES de tocar em qualquer coisa (por conta). Devolve { state, skipRestore, backupDir }.
function decide(flags, target) {
  const configDir = target.dir;
  const root = path.join(configDir, 'backups');
  const state = readState(configDir);

  // Restore já concluído num uninstall anterior que parou nos passos do claude: não refaz
  // nem exige o backup (o usuário pode tê-lo apagado).
  const skipRestore = Boolean(state?.restored) && !flags.backup;
  let backupDir = null;
  if (skipRestore) {
    backupDir = null;
  } else if (flags.backup) {
    if (!isUnder(root, flags.backup)) throw new UsageError(`--backup deve estar dentro de ${root}`);
    backupDir = path.resolve(flags.backup);
    if (!fs.existsSync(path.join(backupDir, 'manifest.json'))) throw new AbortError(`backup inválido: ${backupDir}`);
  } else if (state?.backupDir && isUnder(root, state.backupDir) && fs.existsSync(path.join(state.backupDir, 'manifest.json'))) {
    backupDir = path.resolve(state.backupDir);
  } else {
    const all = listBackups(root);
    if (!state && all.length === 0) throw new AbortError(`sem ${statePath(configDir)} e sem backup; nada a desfazer`);
    const list = all.length ? `\nbackups disponíveis:\n${all.map((b) => `  ${b}`).join('\n')}\nuse --backup <dir>` : '';
    throw new AbortError(`backup do install não identificado (estado ausente ou backupDir inválido); nada alterado${list}`);
  }
  return { state, skipRestore, backupDir };
}

const sameReal = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

async function uninstallAccount({ io, flags, rep }, target, { state, skipRestore, backupDir }) {
  const configDir = target.dir;
  const peers = activePeers(state);
  const show = (dir) => displayDir(dir, flags.home);

  // Itens compartilhados com par ativo (mesmo item e mesmo realPath) ficam como estão; sem par ativo,
  // o original vem do backup de origem gravado no install.
  const skipItems = new Set();
  const origins = new Map();
  for (const it of state?.sharedItems ?? []) {
    const peer = peers.find((p) => (p.state.sharedItems ?? []).some((x) => x.item === it.item && sameReal(x.realPath, it.realPath)));
    if (peer) {
      skipItems.add(it.item);
      rep.warn('shared', it.item, `compartilhado com ${show(peer.dir)}; mantido`);
    } else if (it.originBackup) {
      origins.set(it.item, it.originBackup);
    }
  }

  // Raiz de plugins comum com par ativo: o par ainda usa os plugins; os passos do claude ficam com ele.
  const plugPeer = state?.pluginRoot ? peers.find((p) => p.state.pluginRoot && sameReal(p.state.pluginRoot, state.pluginRoot)) : undefined;
  const mine = { pluginsInstalled: state?.pluginsInstalled ?? [], marketplacesAdded: state?.marketplacesAdded ?? [], retired: state?.retired ?? [] };

  // Passo do claude que falhar fica pendente no estado; o rerun repete só os pendentes.
  const pending = { pluginsInstalled: [], marketplacesAdded: [], retired: [] };
  const cli = async (key, action, name, args) => {
    const r = await io.runner.run('claude', args, { timeoutMs: TIMEOUT_MS, env: childEnvOf(io, target) });
    if (!r.notFound && r.code === 0) return rep.ok(action, name);
    pending[key].push(name);
    const first = String(r.stderr).trim().split(/\r?\n/)[0].slice(0, 200);
    const why = r.notFound ? 'claude não encontrado' : r.timedOut ? 'timeout' : `código ${r.code}: ${first}`;
    return rep.fail(action, name, why);
  };
  if (plugPeer) {
    transferPending(plugPeer.dir, mine);
    rep.warn('plugins', show(state.pluginRoot), `raiz de plugins compartilhada com ${show(plugPeer.dir)}; passos do claude passam para ela`);
  } else {
    for (const id of mine.pluginsInstalled) await cli('pluginsInstalled', 'plugin-uninstall', id, ['plugin', 'uninstall', id, '--scope', 'user']);
    for (const n of mine.marketplacesAdded) await cli('marketplacesAdded', 'marketplace-remove', n, ['plugin', 'marketplace', 'remove', n]);
    for (const id of mine.retired) await cli('retired', 'plugin-enable', id, ['plugin', 'enable', id]);
  }
  const cliPending = Object.values(pending).reduce((n, a) => n + a.length, 0);

  let res = null;
  if (skipRestore) {
    res = { dir: state.restored.dir, failed: [] };
    rep.ok('restore', res.dir, `já feito em ${state.restored.at}; pulado`);
  } else {
    try {
      res = restoreBackup(target, backupDir, {
        onWarn: (w) => rep.warn('restore', w.file, w.reason),
        skipItems,
        originFor: (rel) => origins.get(rel),
      });
      rep.ok('restore', res.dir, `${res.restored.length} item(ns)`);
      rep.ok('pre-restore', res.preRestoreDir, 'estado anterior ao restore, com edições feitas após o install');
      for (const f of res.failed) rep.fail('restore', f.item, f.reason);
      for (const c of res.corrupt) rep.warn('backup', c.file, 'manifest ilegível; backup ignorado');
    } catch (e) {
      rep.fail('restore', backupDir, e.message);
    }
  }
  const restoreDone = res !== null && res.failed.length === 0;
  if (restoreDone && cliPending === 0) {
    removeStateFiles(configDir);
    rep.ok('state', 'install-state.json, sync-state.json', 'removidos');
  } else {
    if (state) {
      // Restore que falhou agora não apaga o registro de um restore anterior bem-sucedido.
      const restored = restoreDone ? state.restored ?? { dir: res.dir, at: io.now().toISOString() } : state.restored;
      writeState(configDir, { ...state, ...pending, restored });
    }
    const why = [restoreDone ? null : 'restore incompleto', cliPending ? `${cliPending} passo(s) do claude pendente(s)` : null];
    rep.warn('state', 'install-state.json', `mantido: ${why.filter(Boolean).join('; ')}; rode deviakit uninstall de novo`);
  }
}

export function main(argv, ioIn) {
  return runCommand('uninstall', argv, ioIn, {
    usage: '[--home <dir>] [--backup <dir>] [--config-dir <dir>]...',
    spec: { bool: [], value: ['home', 'backup'], multi: ['config-dir'] },
    async run({ io, flags, rep }) {
      const ts = targets(flags, io.env);
      if (flags.backup && ts.length > 1) throw new UsageError('--backup vale para uma conta só');
      const plans = ts.map((t) => decide(flags, t)); // decide tudo ANTES de tocar em qualquer conta
      for (const [i, t] of ts.entries()) {
        if (ts.length > 1) io.out(rep.clean(`conta: ${displayDir(t.dir, flags.home)}`));
        await uninstallAccount({ io, flags, rep }, t, plans[i]);
      }
      io.out(`${rep.state.failed ? '✗' : '✓'} uninstall concluído — ${rep.state.failed} falha(s)`);
    },
  });
}
