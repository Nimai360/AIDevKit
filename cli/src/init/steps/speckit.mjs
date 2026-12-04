import { ensureSpecKit } from '../spec-kit.mjs';

export const id = 'speckit';
export const order = 45;

const LEVEL = { installed: 'ok', present: 'ok', skipped: 'warn', failed: 'fail', 'dry-run': 'warn' };

export async function run(ctx) {
  const r = await ensureSpecKit({
    root: ctx.root, runner: ctx.runner, manifest: ctx.manifest, os: ctx.io?.os, dryRun: ctx.flags.dryRun,
  });
  if (r.nextStep === 'constitution') ctx.suggestions.push('rode /speckit-constitution');
  return [{ level: LEVEL[r.status] ?? 'fail', action: 'speckit', target: 'Spec Kit', detail: r.status === 'dry-run' ? 'dry-run' : r.message }];
}
