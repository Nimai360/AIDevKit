#!/usr/bin/env node
// H11 lesson-nudge (UserPromptSubmit): quando o usuário corrige a IA depois de ela ter editado algo
// nesta sessão, injeta um lembrete para aplicar a skill `lesson-loop` ao terminar. Não bloqueia.
// A linha `decision:'context'` no hooks.log é o contador de retrabalho (`rework.nudges` no metrics).
// Contrato: specs/003-fase-3-feedback-licao/contracts/hook-io.md; heurística em research.md D12.
import { runHook } from './lib/runtime.mjs';
import { readChanged } from './lib/session-state.mjs';
import { matchesCorrection } from './lib/correction.mjs';

const NUDGE = 'Correção detectada: ao terminar, aplicar skill `lesson-loop`';

await runHook('lesson-nudge', (payload, { config, configDir }) => {
  const cfg = config.lessonNudge;
  if (cfg.enabled === false) return { decision: 'allow' };
  const prompt = payload?.prompt;
  if (typeof prompt !== 'string' || prompt.trimStart().startsWith('/')) return { decision: 'allow' };
  if (readChanged({ configDir }, payload.session_id).length === 0) return { decision: 'allow' };
  if (!matchesCorrection(prompt, cfg.correctionPatterns)) return { decision: 'allow' };
  return { decision: 'context', text: NUDGE };
});
