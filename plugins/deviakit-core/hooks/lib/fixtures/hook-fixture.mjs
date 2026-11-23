// Hook de teste: comportamento escolhido por FIXTURE_MODE.
import { runHook } from '../runtime.mjs';

const mode = process.env.FIXTURE_MODE ?? 'allow';
const timeoutMs = process.env.FIXTURE_TIMEOUT_MS ? Number(process.env.FIXTURE_TIMEOUT_MS) : undefined;

await runHook('fixture-hook', async (payload, ctx) => {
  if (mode === 'throw') throw new Error('boom');
  if (mode === 'sleep') await new Promise((r) => setTimeout(r, 200));
  if (mode === 'hang') setInterval(() => {}, 1000), await new Promise(() => {});
  if (mode === 'deny') return { decision: 'deny', reason: 'bloqueado por teste' };
  if (mode === 'ask') return { decision: 'ask', reason: 'confirme' };
  if (mode === 'block') return { decision: 'block', reason: 'falhou X' };
  if (mode === 'allowMessage') return { decision: 'allow', message: 'aviso X' };
  if (mode === 'allowLog') return { decision: 'allow', log: { outcome: 'pass', round: 1 } };
  if (mode === 'denyLog') return { decision: 'deny', reason: 'negado', log: { decision: 'x', hook: 'y', extra: 1 } };
  if (mode === 'context') return { decision: 'context', text: 'ctx ' + ctx.config.guards.readLargeCodeLines };
  return { decision: 'allow' };
}, { timeoutMs });
