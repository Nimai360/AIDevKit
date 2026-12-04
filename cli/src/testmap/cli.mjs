// `aidevkit index --tests`: gera/atualiza `.aidevkit/testmap.json` (buildTestmap) e imprime o resumo.
import path from 'node:path';
import { loadConfig } from '../../../plugins/aidevkit-core/hooks/lib/config.mjs';
import { sessionConfigDir } from '../../../plugins/aidevkit-core/hooks/lib/paths.mjs';
import { buildTestmap } from './build.mjs';
import { defaultRun } from './stacks/common.mjs';

const MAX_LINES = 25;
const MAX_WARNINGS = 8;

export function formatTestmapIndex(r) {
  const s = r.stats;
  const head = !r.testmap
    ? 'testmap: não gerado'
    : `testmap: ${r.testmap.tests.length} testes (${s.collected} coletados, ${s.cached} em cache, ${s.heuristicOnly} só heurístico)`
      + (r.written ? ' → .aidevkit/testmap.json' : ' (sem mudanças)');
  const warns = r.warnings.slice(0, MAX_WARNINGS).map((w) => `aviso: ${w}`);
  if (r.warnings.length > MAX_WARNINGS) warns.push(`… +${r.warnings.length - MAX_WARNINGS} avisos`);
  return [head, ...warns].slice(0, MAX_LINES);
}

// `args`: flags já lidas por `aidevkit index` ({force, json}). `io`: {write, run, home, now}.
export async function runTestmapIndex({ root, args = {}, io = {} }) {
  const {
    write = (s) => process.stdout.write(s), writeErr = (s) => process.stderr.write(s),
    run = defaultRun(), home, env = process.env, now = new Date(),
  } = io;
  const { config, errors } = loadConfig({ cwd: root, configDir: home ? path.join(home, '.claude') : sessionConfigDir(env) });
  let r;
  try {
    r = await buildTestmap({ root, config, run, now, force: !!args.force });
  } catch (e) {
    writeErr(`index --tests falhou: ${e.message}\n`);
    return 1;
  }
  r.warnings = [...errors.map((e) => `config: ${e}`), ...r.warnings];
  if (args.json) write(`${JSON.stringify({ written: r.written, stats: r.stats, warnings: r.warnings, tests: r.testmap?.tests.length ?? 0 }, null, 2)}\n`);
  else write(`${formatTestmapIndex(r).join('\n')}\n`);
  return 0;
}
