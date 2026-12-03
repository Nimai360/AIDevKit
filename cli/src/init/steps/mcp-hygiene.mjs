import { applyMcpHygiene } from '../project-settings.mjs';
import { loadConfig } from '../../../../plugins/deviakit-core/hooks/lib/config.mjs';

export const id = 'mcp-hygiene';
export const order = 47;

const LEVEL = { changed: 'ok', unchanged: 'ok', failed: 'fail', 'dry-run': 'warn' };

export async function run(ctx) {
  const config = ctx.config?.mcpHygiene ? ctx.config : loadConfig({ cwd: ctx.root, home: ctx.flags.home, configDir: ctx.configDir }).config;
  const r = applyMcpHygiene({ root: ctx.root, deny: config.mcpHygiene.deny, dryRun: ctx.flags.dryRun });
  return [{ level: LEVEL[r.status] ?? 'fail', action: 'mcp-hygiene', target: '.claude/settings.json', detail: r.status === 'dry-run' ? 'dry-run' : r.message }];
}
