import fs from 'node:fs';
import path from 'node:path';
import { runCommand, AbortError } from './install.mjs';
import { restoreBackup, restoreLatest } from './install/backup.mjs';
import { readState, removeStateFiles, statePath } from './install/state.mjs';

const TIMEOUT_MS = 120000;

export function main(argv, ioIn) {
  return runCommand('uninstall', argv, ioIn, {
    usage: '[--home <dir>]',
    spec: { bool: [], value: ['home'] },
    async run({ io, flags, rep }) {
      const { home } = flags;
      const state = readState(home);
      if (!state && !fs.existsSync(path.join(home, '.claude', 'backups'))) {
        throw new AbortError(`sem ${statePath(home)} e sem backup; nada a desfazer`);
      }

      const cli = async (action, target, args) => {
        const r = await io.runner.run('claude', args, { timeoutMs: TIMEOUT_MS });
        if (!r.notFound && r.code === 0) return rep.ok(action, target);
        const why = r.notFound ? 'claude não encontrado' : r.timedOut ? 'timeout'
          : `código ${r.code}: ${String(r.stderr).trim().split(/\r?\n/)[0].slice(0, 200)}`;
        return rep.fail(action, target, why);
      };
      for (const id of state?.pluginsInstalled ?? []) await cli('plugin-uninstall', id, ['plugin', 'uninstall', id, '--scope', 'user']);
      for (const n of state?.marketplacesAdded ?? []) await cli('marketplace-remove', n, ['plugin', 'marketplace', 'remove', n]);
      for (const id of state?.retired ?? []) await cli('plugin-enable', id, ['plugin', 'enable', id]);

      let res;
      try {
        res = state?.backupDir && fs.existsSync(state.backupDir) ? restoreBackup(home, state.backupDir) : restoreLatest(home);
      } catch (e) {
        rep.fail('restore', state?.backupDir ?? 'backup', e.message);
        return;
      }
      if (!res) { rep.fail('restore', 'backup', 'nenhum backup encontrado'); return; }
      rep.ok('restore', res.dir, `${res.restored.length} item(ns)`);
      for (const f of res.failed) rep.fail('restore', f.item, f.reason);
      removeStateFiles(home);
      rep.ok('state', 'install-state.json, sync-state.json', 'removidos');
      io.out(`${rep.state.failed ? '✗' : '✓'} uninstall concluído — ${rep.state.failed} falha(s)`);
    },
  });
}
