// `aidevkit impact <símbolo|arquivo>`: mesmo resumo do H8 (formatImpactBrief), via a lib compartilhada.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from './index.mjs';
import { INDEX_MISSING } from './query/resolve.mjs';
import { buildImpactBrief, formatImpactBrief, graphSource } from '../../plugins/aidevkit-core/hooks/lib/impact-brief.mjs';
import { defaultRun } from '../../plugins/aidevkit-core/hooks/lib/graphify.mjs';

export async function main(args, { run = defaultRun, write = (s) => process.stdout.write(s), writeErr = (s) => process.stderr.write(s), now } = {}) {
  let flags;
  let rest;
  try { ({ flags, rest } = parseArgs(args, { bool: ['json'], value: ['root'] })); } catch (e) { rest = []; flags = { err: e.message }; }
  if (flags.err || rest.length !== 1) {
    writeErr(`uso: aidevkit impact <símbolo|arquivo> [--root <dir>] [--json]${flags.err ? ` (${flags.err})` : ''}\n`);
    return 2;
  }
  const root = path.resolve(flags.root ?? process.cwd());
  if (!graphSource(root) && !fs.existsSync(path.join(root, '.aidevkit', 'boundaries.json'))) {
    writeErr(`${INDEX_MISSING}\n`);
    return 1;
  }
  const brief = await buildImpactBrief({ root, target: rest[0], run, budgetMs: 5000, ...(now ? { now } : {}) });
  if (!brief.symbols.length && !brief.boundaries.length) {
    writeErr(`não encontrado no índice: ${rest[0]}\n`);
    return 1;
  }
  write(flags.json ? JSON.stringify(brief, null, 2) + '\n' : formatImpactBrief(brief) + '\n');
  return 0;
}
