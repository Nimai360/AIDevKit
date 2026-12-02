import os from 'node:os';
import path from 'node:path';
import { runIndex, formatIndex, KIT_ROOT } from '../../index.mjs';
import { discoverAdapters } from '../../index/adapters.mjs';

export const id = 'index';
export const order = 70;

const out = (level, detail) => ({ level, action: 'index', target: '.deviakit/graph.merged.json', detail });

// Passo 70: gera o índice de fronteiras. Falha de adapter vira warn (nunca derruba o init).
// `ctx.adaptersDir` só existe para teste; em produção vale o diretório do kit.
export async function run(ctx) {
  const kitRoot = ctx.kitRoot ?? KIT_ROOT;
  const adaptersDir = ctx.adaptersDir ?? path.join(kitRoot, 'adapters');
  const stacks = ctx.stacks ?? [];
  const applicable = discoverAdapters(adaptersDir).filter((d) => stacks.includes(d.lang));
  if (applicable.length === 0) return out('ok', 'sem adapter para os stacks detectados; nada a indexar');
  if (ctx.flags.dryRun) return out('warn', 'dry-run');

  const report = await runIndex({
    root: ctx.root, kitRoot, adaptersDir, home: ctx.flags.home ?? process.env.DEVIAKIT_HOME ?? os.homedir(),
  });
  const bad = report.adapters.filter((a) => a.status === 'failed' || a.status === 'skipped');
  const detail = formatIndex(report).join('; ');
  return out(bad.length ? 'warn' : 'ok', detail);
}
