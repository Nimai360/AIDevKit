import { runCommand, validate, makeBackup, applyHome, applySettings, previewSettings, applyPluginsStep, persistState } from './install.mjs';
import { syncHome } from './install/home-sync.mjs';

export function main(argv, ioIn) {
  return runCommand('sync', argv, ioIn, {
    usage: '[--dry-run] [--profile minimal|full] [--home <dir>]',
    spec: { bool: ['dry-run'], value: ['profile', 'home'] },
    async run({ io, flags, rep }) {
      const v = await validate(io, flags, rep);
      const ctx = { io, flags, rep, ...v };
      const merged = previewSettings(ctx);
      const pending = syncHome(io.kitRoot, flags.home, { dryRun: true }).copied.length > 0 || merged.changed;
      const backup = pending && !flags.dryRun ? makeBackup(ctx) : undefined;
      applyHome(ctx);
      applySettings(ctx, merged);
      const plugins = await applyPluginsStep(ctx);
      if (!flags.dryRun) persistState(ctx, { backup, plugins });
      io.out(`${rep.state.failed ? '✗' : '✓'} sync ${flags.dryRun ? '(dry-run) ' : ''}concluído — ${rep.state.failed} falha(s)`);
    },
  });
}
