import fs from 'node:fs';
import path from 'node:path';
import { runCommand, AbortError, UsageError } from './install.mjs';
import { restoreBackup } from './install/backup.mjs';
import { readState, removeStateFiles, statePath, writeState } from './install/state.mjs';

const TIMEOUT_MS = 120000;

const isUnder = (root, dir) => {
  const rel = path.relative(path.resolve(root), path.resolve(dir));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

function listBackups(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((n) => n.startsWith('deviakit-')).sort().map((n) => path.join(root, n));
}

export function main(argv, ioIn) {
  return runCommand('uninstall', argv, ioIn, {
    usage: '[--home <dir>] [--backup <dir>]',
    spec: { bool: [], value: ['home', 'backup'] },
    async run({ io, flags, rep }) {
      const { home } = flags;
      const root = path.join(home, '.claude', 'backups');
      const state = readState(home);

      // Restore já concluído num uninstall anterior que parou nos passos do claude: não refaz
      // nem exige o backup (o usuário pode tê-lo apagado).
      const skipRestore = Boolean(state?.restored) && !flags.backup;

      // Decide o backup ANTES de tocar em qualquer coisa.
      let target;
      if (skipRestore) {
        target = null;
      } else if (flags.backup) {
        if (!isUnder(root, flags.backup)) throw new UsageError(`--backup deve estar dentro de ${root}`);
        target = path.resolve(flags.backup);
        if (!fs.existsSync(path.join(target, 'manifest.json'))) throw new AbortError(`backup inválido: ${target}`);
      } else if (state?.backupDir && isUnder(root, state.backupDir) && fs.existsSync(path.join(state.backupDir, 'manifest.json'))) {
        target = path.resolve(state.backupDir);
      } else {
        const all = listBackups(root);
        if (!state && all.length === 0) throw new AbortError(`sem ${statePath(home)} e sem backup; nada a desfazer`);
        const list = all.length ? `\nbackups disponíveis:\n${all.map((b) => `  ${b}`).join('\n')}\nuse --backup <dir>` : '';
        throw new AbortError(`backup do install não identificado (estado ausente ou backupDir inválido); nada alterado${list}`);
      }

      // Passo do claude que falhar fica pendente no estado; o rerun repete só os pendentes.
      const pending = { pluginsInstalled: [], marketplacesAdded: [], retired: [] };
      const cli = async (key, action, name, args) => {
        const r = await io.runner.run('claude', args, { timeoutMs: TIMEOUT_MS });
        if (!r.notFound && r.code === 0) return rep.ok(action, name);
        pending[key].push(name);
        const first = String(r.stderr).trim().split(/\r?\n/)[0].slice(0, 200);
        const why = r.notFound ? 'claude não encontrado' : r.timedOut ? 'timeout' : `código ${r.code}: ${first}`;
        return rep.fail(action, name, why);
      };
      for (const id of state?.pluginsInstalled ?? []) await cli('pluginsInstalled', 'plugin-uninstall', id, ['plugin', 'uninstall', id, '--scope', 'user']);
      for (const n of state?.marketplacesAdded ?? []) await cli('marketplacesAdded', 'marketplace-remove', n, ['plugin', 'marketplace', 'remove', n]);
      for (const id of state?.retired ?? []) await cli('retired', 'plugin-enable', id, ['plugin', 'enable', id]);
      const cliPending = Object.values(pending).reduce((n, a) => n + a.length, 0);

      let res = null;
      if (skipRestore) {
        res = { dir: state.restored.dir, failed: [] };
        rep.ok('restore', res.dir, `já feito em ${state.restored.at}; pulado`);
      } else {
        try {
          res = restoreBackup(home, target, { onWarn: (w) => rep.warn('restore', w.file, w.reason) });
          rep.ok('restore', res.dir, `${res.restored.length} item(ns)`);
          rep.ok('pre-restore', res.preRestoreDir, 'estado anterior ao restore, com edições feitas após o install');
          for (const f of res.failed) rep.fail('restore', f.item, f.reason);
          for (const c of res.corrupt) rep.warn('backup', c.file, 'manifest ilegível; backup ignorado');
        } catch (e) {
          rep.fail('restore', target, e.message);
        }
      }
      const restoreDone = res !== null && res.failed.length === 0;
      if (restoreDone && cliPending === 0) {
        removeStateFiles(home);
        rep.ok('state', 'install-state.json, sync-state.json', 'removidos');
      } else {
        if (state) {
          // Restore que falhou agora não apaga o registro de um restore anterior bem-sucedido.
          const restored = restoreDone ? state.restored ?? { dir: res.dir, at: io.now().toISOString() } : state.restored;
          writeState(home, { ...state, ...pending, restored });
        }
        const why = [restoreDone ? null : 'restore incompleto', cliPending ? `${cliPending} passo(s) do claude pendente(s)` : null];
        rep.warn('state', 'install-state.json', `mantido: ${why.filter(Boolean).join('; ')}; rode deviakit uninstall de novo`);
      }
      io.out(`${rep.state.failed ? '✗' : '✓'} uninstall concluído — ${rep.state.failed} falha(s)`);
    },
  });
}
