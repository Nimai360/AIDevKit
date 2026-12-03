// H6 session-brief (SessionStart): injeta resumo de fatos da sessão. Contrato: specs/004-fase-4-contexto-sessao/contracts/session-brief.md
import fs from 'node:fs';
import { runHook } from './lib/runtime.mjs';
import { buildBrief } from './lib/session-brief.mjs';

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

await runHook('session-brief', (payload, { config, cwd }) => {
  if (!cwd || !isDir(cwd) || config.sessionBrief?.enabled === false) return { decision: 'allow' };
  const { text } = buildBrief({ cwd, source: payload?.source, config });
  return text ? { decision: 'context', text } : { decision: 'allow' };
}, { timeoutMs: 5000 });
