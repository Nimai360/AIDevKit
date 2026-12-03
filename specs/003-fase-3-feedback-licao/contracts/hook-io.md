# Contrato — entrada/saída dos hooks H9, H10, H11

Fonte: doc oficial `code.claude.com/docs/en/hooks` (lida em 2026-11-23, Claude Code 2.1.306).

## Registro em `plugins/deviakit-core/hooks/hooks.json` (só acrescentar)

```json
"PostToolUse": [
  { "matcher": "Edit|Write|MultiEdit", "hooks": [ { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/change-tracker.mjs\"", "timeout": 10 } ] }
],
"Stop": [
  { "hooks": [ { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/verify-gate.mjs\"", "timeout": 600 } ] }
],
"UserPromptSubmit": [
  { "hooks": [ { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/lesson-nudge.mjs\"", "timeout": 10 } ] }
]
```

As entradas `PreToolUse` existentes (Fase 1 + H12 da Fase 2) não mudam; Fases 4/5 também só acrescentam.
H7 (Fase 4) acrescenta seu próprio item em `PostToolUse` (array separado do H9: não substituir). Os testes
de `hooks.json` verificam **inclusão** das entradas que a fase dona acrescentou e das anteriores, nunca
igualdade do array inteiro (as fases seguintes acrescentam mais).

## H9 change-tracker (PostToolUse)

- Entrada usada: `session_id`, `tool_input.file_path` (absoluto; no Windows com `\`).
- Efeito: acrescenta `path.resolve(file_path) + '\n'` a `<kitHome>/state/<session_id>.changed`.
- Saída: nenhuma (stdout vazio). Nunca bloqueia. Erro → log `decision: 'error'`.

## H10 verify-gate (Stop)

- Entrada usada: `session_id`, `cwd`, `stop_hook_active`; raiz = `CLAUDE_PROJECT_DIR` ?? `cwd`.
- Saídas (uma por execução):

| Situação | stdout | linha no hooks.log |
|---|---|---|
| Sem pendências / desligado / sem stack | vazio | nenhuma |
| Aprovado | vazio | `decision:'allow', outcome:'pass', round` |
| Falha, `round <= maxRounds` | `{"decision":"block","reason":"<≤30 linhas>"}` | `decision:'block', outcome:'fail', round` |
| Falha, `round > maxRounds` | `{"systemMessage":"verify-gate: …"}` | `decision:'allow', outcome:'giveup', round` |
| Tempo esgotado | `{"systemMessage":"verify-gate: tempo esgotado …"}` | `decision:'allow', outcome:'timeout'` |
| Exceção / JSON inválido | vazio | `decision:'error'` |

- `reason` (bloqueio), formato:

```
verify-gate: falhou (rodada 1/2). Corrija e termine de novo.
[node tests] node --test em <projectDir relativo à raiz>
✖ soma 2+2 (1.4ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  0 !== 4
… +12 linhas omitidas
```

  Total ≤ 30 linhas (cabeçalho incluído); sem stack frames de `node:internal`; sem ANSI.

## H11 lesson-nudge (UserPromptSubmit)

- Entrada usada: `session_id`, `prompt`.
- Com sinal de correção e `<sid>.changed` não vazio:
  `{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"Correção detectada: ao terminar, aplicar skill `lesson-loop`"}}`
  e linha `decision:'context'` no log.
- Caso contrário: stdout vazio, sem log.

## Linha do `hooks.log` (JSONL)

Campos existentes (Fase 1, DO_NOT_CHANGE): `ts`, `hook`, `event`, `decision`, `reason?`.
Acrescentados pelo H10 via `log` do handler: `outcome`, `round`, `stacks` (array de ids),
`durationMs`. Nenhum campo com conteúdo do prompt nem da saída de teste.
