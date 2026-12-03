#!/usr/bin/env node
// H9 change-tracker (PostToolUse Edit|Write|MultiEdit): registra o arquivo alterado em
// <kitHome>/state/<session_id>.changed. Nunca bloqueia. O H10 (verify-gate) verifica o que
// entrou aqui; o H11 (lesson-nudge) usa "arquivo não vazio" como "a IA editou nesta sessão".
// Contrato: specs/003-fase-3-feedback-licao/contracts/hook-io.md.
import path from 'node:path';
import { runHook } from './lib/runtime.mjs';
import { appendChanged } from './lib/session-state.mjs';

await runHook('change-tracker', (payload, { configDir }) => {
  const file = payload?.tool_input?.file_path;
  if (typeof file !== 'string' || file.length === 0) return { decision: 'allow' };
  appendChanged({ configDir }, payload.session_id, path.resolve(file));
  return { decision: 'allow' };
});
