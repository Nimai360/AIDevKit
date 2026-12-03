import { ADAPTER_STACKS, detectStacks, parseStackFlag } from '../stacks.mjs';

export const id = 'stacks';
export const order = 10;

// A flag vence a detecção; aceita lista já parseada pelo framework ou o texto bruto.
export async function run(ctx) {
  const raw = ctx.flags.stack;
  const forced = Array.isArray(raw) ? raw : parseStackFlag(raw);
  const detected = detectStacks(ctx.root).stacks;
  ctx.stacks = (forced ?? detected).filter((s) => ADAPTER_STACKS.includes(s));

  if (ctx.stacks.length) return { level: 'ok', action: 'stacks', target: ctx.stacks.join(', ') };
  if (!forced && detected.includes('python')) {
    return { level: 'ok', action: 'stacks', target: 'python detectado (stack futuro, sem plugin)' };
  }
  return { level: 'warn', action: 'stacks', target: 'nenhum stack detectado' };
}
