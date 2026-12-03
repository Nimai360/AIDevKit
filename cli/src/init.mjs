import { makeIo, runCommand, targets, childEnvOf, UsageError } from './install.mjs';
import { loadManifest } from './lib/manifest.mjs';
import { loadSteps } from './init/registry.mjs';
import { parseStackFlag } from './init/stacks.mjs';

const camel = (n) => n.replace(/-(\w)/g, (_, c) => c.toUpperCase());

// Executa os passos em ordem; passo que lança vira ✗ e os seguintes ainda rodam.
export async function runInit(ctx) {
  const { rep, io, steps, flags } = ctx;
  for (const step of steps) {
    try {
      const result = await step.run(ctx);
      for (const o of [result].flat().filter(Boolean)) rep[o.level](o.action, o.target, o.detail);
    } catch (e) {
      rep.fail(step.id, 'passo', e?.message ?? String(e));
    }
  }
  const failed = rep.state.failed;
  io.out(`${failed ? '✗' : '✓'} init ${flags.dryRun ? '(dry-run) ' : ''}concluído — ${failed} falha(s)`);
  return failed > 0 && !flags.dryRun ? 1 : 0;
}

export async function main(argv, ioIn = {}) {
  const io = makeIo(ioIn);
  let steps;
  try {
    steps = await loadSteps(ioIn.stepsDir);
  } catch (e) {
    io.err(`init abortado: ${e.message}`);
    return 1;
  }
  return runCommand('init', argv, ioIn, {
    usage: '[--dry-run] [--stack auto|dotnet,ts] [--home <dir>] [--config-dir <dir>]' + steps.flags.map((f) => ` [--${f}]`).join(''),
    spec: { bool: ['dry-run', ...steps.flags], value: ['stack', 'home'], multi: ['config-dir'] },
    async run({ io: rio, flags, rep }) {
      if (flags.configDirs.length > 1) throw new UsageError('--config-dir só pode aparecer uma vez');
      const target = targets(flags, rio.env)[0];
      flags.stack = parseStackFlag(flags.stack === undefined ? undefined : flags.stack);
      for (const f of steps.flags) flags[camel(f)] ??= false;
      const manifest = ioIn.manifest ?? loadManifest(rio.kitRoot);
      const ctx = {
        root: ioIn.cwd ?? process.cwd(), flags, io: rio, rep, manifest, kitRoot: rio.kitRoot, runner: rio.runner,
        configDir: target.dir, childEnv: childEnvOf(rio, target),
        stacks: [], ignore: [], suggestions: [], config: {}, shared: {}, steps,
      };
      await runInit(ctx);
    },
  });
}
