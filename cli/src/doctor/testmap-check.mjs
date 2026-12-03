// Check `project:testmap` (Fase 7): o testmap existe, é válido e não está velho. Só avisa (warn).
// `dotnet-coverage` ausente não é avaliado aqui: é o check genérico `tool:dotnet-coverage` do manifest.
import path from 'node:path';
import { walkFiles } from '../testmap/stacks/common.mjs';
import { loadConfig } from '../../../plugins/deviakit-core/hooks/lib/config.mjs';
import { findProjectRoot } from '../../../plugins/deviakit-core/hooks/lib/dossier.mjs';
import { ageDays, loadTestmap } from '../../../plugins/deviakit-core/hooks/lib/testmap.mjs';

const ID = 'project:testmap';
const FIX = 'deviakit index --tests';
const STACK_DEPTH = 3;

// .NET (`*.csproj`/`*.sln`) ou TS (`package.json` + `tsconfig.json` no mesmo diretório), até 3 níveis.
export function hasTestStack(root) {
  const byDir = new Map();
  for (const f of walkFiles(root, { maxDepth: STACK_DEPTH })) {
    const name = path.basename(f);
    if (/\.(csproj|sln|slnx)$/i.test(name)) return true;
    if (name === 'package.json' || name === 'tsconfig.json') {
      const dir = path.dirname(f);
      const seen = byDir.get(dir) ?? new Set();
      seen.add(name);
      if (seen.size === 2) return true;
      byDir.set(dir, seen);
    }
  }
  return false;
}

// ctx = { cwd, home, now? }. Sem stack ou com `testmap.enabled=false` → nenhum item.
export async function testmapChecks(ctx) {
  const start = ctx.cwd ?? process.cwd();
  const root = findProjectRoot(start) ?? path.resolve(start);
  const { config } = loadConfig({ cwd: root, configDir: ctx.configDir });
  if (config.testmap.enabled === false || !hasTestStack(root)) return [];
  const { testmap, warnings } = loadTestmap({ root });
  if (!testmap) {
    const message = warnings[0] ?? '.deviakit/testmap.json ausente';
    return [{ id: ID, status: 'warn', message, fix: FIX }];
  }
  const age = ageDays(testmap, ctx.now ?? new Date());
  const limit = config.testmap.staleAfterDays;
  if (!Number.isFinite(age) || age > limit) {
    const message = Number.isFinite(age) ? `testmap com ${age} dias (limite ${limit})` : 'testmap com data de geração ilegível';
    return [{ id: ID, status: 'warn', message, fix: FIX }];
  }
  return [{ id: ID, status: 'ok', message: `${testmap.tests.length} testes, ${age} dias` }];
}
