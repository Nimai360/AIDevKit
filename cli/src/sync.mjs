import { runCommand, openAccounts, enterAccount, makeBackup, applyHome, applySettings, previewSettings, applyPluginsStep, persistState } from './install.mjs';
import { syncHome } from './install/home-sync.mjs';

export function main(argv, ioIn) {
  return runCommand('sync', argv, ioIn, {
    usage: '[--dry-run] [--profile minimal|full] [--home <dir>] [--config-dir <dir>]',
    spec: { bool: ['dry-run'], value: ['profile', 'home'], multi: ['config-dir'] },
    async run({ io, flags, rep }) {
      const ctxs = await openAccounts(io, flags, rep, { requireState: true });
      // Fase B: backup só das contas com pendência, antes de aplicar qualquer uma.
      for (const ctx of ctxs) {
        const pending = syncHome(io.kitRoot, ctx.target.dir, { dryRun: true }).copied.length > 0 || previewSettings(ctx).changed;
        ctx.backup = pending && !flags.dryRun ? makeBackup(ctx) : undefined;
      }
      for (const ctx of ctxs) {
        let plugins;
        enterAccount(ctx);
        try {
          applyHome(ctx);
          applySettings(ctx);
          plugins = await applyPluginsStep(ctx);
        } finally {
          if (!flags.dryRun) persistState(ctx, { backup: ctx.backup, plugins });
        }
      }
      io.out(`${rep.state.failed ? '✗' : '✓'} sync ${flags.dryRun ? '(dry-run) ' : ''}concluído — ${rep.state.failed} falha(s)`);
    },
  });
}
