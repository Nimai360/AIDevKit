// Comandos de teste do H10 (verify-gate) por grupo. Ponto de troca da Fase 7
// (specs/003-fase-3-feedback-licao/contracts/verifier.md §Alinhamento): chamado com UM grupo por vez.
// Testes afetados via testmap; sem testmap, desligado ou qualquer erro → fallback da Fase 3 (fail-open).
// Avisos vão para `ctx.notes` e entram na linha do hooks.log. `deps` só existe para teste.
import { fallbackTestCommands } from './verifiers/index.mjs';
import { loadTestmap } from './testmap.mjs';
import { selectTests } from './test-selection.mjs';

export function testCommandsFor(groups, ctx, { select = selectTests, load = loadTestmap } = {}) {
  if (ctx.config?.testmap?.enabled === false) return fallbackTestCommands(groups, ctx);
  try {
    const { testmap, warnings } = load({ root: ctx.root });
    ctx.notes?.push(...warnings);
    if (!testmap) return fallbackTestCommands(groups, ctx);
    const changedFiles = groups.flatMap((g) => g.files);
    const selection = select({
      root: ctx.root, changedFiles, config: ctx.config, artifactsDir: ctx.artifactsDir, testmap,
    });
    ctx.notes?.push(...selection.warnings);
    return selection.commands;
  } catch (e) {
    ctx.notes?.push(`testmap: seleção falhou (${e?.message ?? e}); usando o fallback`);
    return fallbackTestCommands(groups, ctx);
  }
}
