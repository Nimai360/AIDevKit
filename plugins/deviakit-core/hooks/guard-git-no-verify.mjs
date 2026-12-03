#!/usr/bin/env node
// Avisa (sem bloquear) quando o comando pula os hooks do git: --no-verify (commit, push,
// merge...), "git commit -n" e troca de core.hooksPath. Sem aviso quando o ULTIMO prompt
// humano pediu isso explicitamente (cita no-verify / hooksPath / "pular o hook").
//
// Porque existe: o CLAUDE.md proibe pular hook sem pedido explicito, mas regra de texto
// perde para o caminho mais curto quando o pre-commit falha. Deny rule de settings
// nao serve: casa so prefixo, e "git commit -m x --no-verify" escapa.
//
// Padrao: liberar sempre. Nunca bloqueia nem pergunta (o usuario pode estar longe do PC);
// o aviso vai para o contexto e para a tela, para entrar no relatorio final.
//
// Limite conhecido: analise estatica do texto. Bypass montado em tempo de execucao
// (variavel, eval, alias) nao e pego; o alvo e o caminho usual, nao um adversario.
import { warn, lastHumanPrompt } from './lib/guard-common.mjs';
import { runHook } from './lib/runtime.mjs';

const USER_AUTHORIZED = /no-verify|hookspath|pul(ar|e|a)\s+(o\s+|os\s+)?hooks?|skip\s+(the\s+)?hooks?|sem\s+(o\s+|os\s+)?hooks?/i;

// Subcomandos que rodam hooks e aceitam --no-verify.
const HOOK_SUBS = new Set(['commit', 'push', 'merge', 'rebase', 'cherry-pick', 'am', 'revert', 'pull']);
// Opcoes curtas de "git commit" que consomem o resto do grupo como valor (-mn = mensagem "n").
const COMMIT_VALUE_FLAGS = new Set(['m', 'F', 'C', 'c', 't']);

function stripQuoted(cmd) {
  return cmd.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');
}

function commitShortN(tokens) {
  return tokens.some((t) => {
    if (!/^-[A-Za-z]+$/.test(t)) return false;
    for (const ch of t.slice(1)) {
      if (ch === 'n') return true;
      if (COMMIT_VALUE_FLAGS.has(ch)) return false;
    }
    return false;
  });
}

function bypassesHooks(segment) {
  const tokens = segment.trim().split(/\s+/).filter(Boolean);
  const gitAt = tokens.indexOf('git');
  if (gitAt < 0) return false;
  const rest = tokens.slice(gitAt + 1);
  if (rest.some((t) => /core\.hookspath/i.test(t))) return true;

  // Pula opcoes globais (-c k=v, -C dir, --foo) ate o subcomando.
  let i = 0;
  while (i < rest.length && rest[i].startsWith('-')) i += rest[i] === '-c' || rest[i] === '-C' ? 2 : 1;
  const sub = rest[i];
  const args = rest.slice(i + 1);
  if (!HOOK_SUBS.has(sub)) return false;
  if (args.includes('--no-verify')) return true;
  return sub === 'commit' && commitShortN(args);
}

await runHook('guard-git-no-verify', (payload) => {
  if (payload?.tool_name !== 'Bash' && payload?.tool_name !== 'PowerShell') return { decision: 'allow' };
  const command = String((payload.tool_input || {}).command || '');
  const segments = stripQuoted(command).split(/&&|\|\||[;|\n]/);
  if (!segments.some(bypassesHooks)) return { decision: 'allow' };
  if (USER_AUTHORIZED.test(lastHumanPrompt(payload.transcript_path))) return { decision: 'allow' };
  return warn(
    'Este comando pula os hooks do git (--no-verify, "commit -n" ou core.hooksPath). ' +
      'Liberado (padrao do usuario), mas: se o hook falhou, prefira corrigir a causa (lint, teste, formato) ' +
      'e rodar sem pular, e cite este bypass no relatorio final.'
  );
}, { timeoutMs: 8000 });
