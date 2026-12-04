// H6 session-brief (SessionStart): injeta resumo de fatos da sessão. Contrato: specs/004-fase-4-contexto-sessao/contracts/session-brief.md
import fs from 'node:fs';
import { runHook } from './lib/runtime.mjs';
import { buildBrief } from './lib/session-brief.mjs';
import { updateNotice } from './lib/update-check.mjs';

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

await runHook('session-brief', (payload, { config, cwd, configDir }) => {
  if (!cwd || !isDir(cwd) || config.sessionBrief?.enabled === false) return { decision: 'allow' };
  const uc = config.updateCheck ?? {};
  const update = payload?.source === 'startup' && uc.enabled !== false
    ? updateNotice({ configDir, intervalHours: uc.intervalHours })
    : null;
  const { text } = buildBrief({ cwd, source: payload?.source, config, update });
  return text ? { decision: 'context', text } : { decision: 'allow' };
}, { timeoutMs: 5000 });
