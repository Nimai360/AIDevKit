import { enableProjectPlugin } from '../project-settings.mjs';

export const id = 'db-plugin';
export const order = 48;
export const flags = ['with-db'];

const PLUGIN_ID = 'aidevkit-db@aidevkit';
const LEVEL = { changed: 'ok', unchanged: 'ok', failed: 'fail', 'dry-run': 'warn' };

export async function run(ctx) {
  if (!ctx.flags.withDb) return [];
  const r = enableProjectPlugin({ root: ctx.root, pluginId: PLUGIN_ID, dryRun: ctx.flags.dryRun });
  const detail = r.status === 'dry-run' ? 'dry-run' : (r.message ?? (r.status === 'changed' ? 'habilitado no projeto' : 'inalterado'));
  return [{ level: LEVEL[r.status] ?? 'fail', action: 'plugin', target: PLUGIN_ID, detail }];
}
