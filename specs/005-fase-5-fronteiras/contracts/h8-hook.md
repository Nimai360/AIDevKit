# Contrato — H8 `impact-brief` (PreToolUse `Edit|MultiEdit`)

Arquivo: `plugins/deviakit-core/hooks/impact-brief.mjs`, via `runHook('impact-brief', handler,
{ timeoutMs: 3000 })` (`plugins/deviakit-core/hooks/lib/runtime.mjs`). Entrada (doc hooks,
2026-11-23): `{ session_id, cwd, hook_event_name: "PreToolUse", tool_name, tool_input: {
file_path, ... }, ... }`.

## Algoritmo

1. `config.impactBrief.enabled === false` → allow.
2. `file_path` ausente → allow. Raiz do projeto = ancestral de `cwd` com `.deviakit/` (para no
   1º); nenhum → allow (sem spawn).
3. `session_id` inválido (`validSessionId`, Fase 3) → allow. Chave = relpath normalizado (data-model §5). Já em
   `seen` de `<sid>.impact.json` → allow.
4. Monta o brief: `impact-cache.json` válido → usa; senão `buildImpactBrief({ root, file, runner,
   budgetMs: 1200 })` (lê `graph.merged.json` ou `graphify-out/graph.json`, `boundaries.json`,
   `testmap.json` e `lessons.md` se existirem; `affected` em paralelo para até 3 símbolos) e
   grava o cache.
5. Grava o arquivo em `seen` (antes de responder, para nunca negar 2× o mesmo arquivo).
6. Sem impacto (`callers.total < minCallers` e 0 fronteiras) → allow.
7. `mode === 'denyOnce'` → `{ decision: 'deny', reason: formatImpactBrief(brief) + '\n' +
   'Resumo de impacto entregue uma vez; a próxima tentativa de edição deste arquivo passa.' }`.
   `mode === 'additionalContext'` → `{ decision: 'context', text: formatImpactBrief(brief) }`.

Erro em qualquer passo → o `runHook` faz fail-open (sem saída, linha em `hooks.log`).

## Saídas (protocolo, gerado pelo `runHook` existente)

```json
{ "hookSpecificOutput": { "hookEventName": "PreToolUse", "permissionDecision": "deny",
  "permissionDecisionReason": "IMPACT Services.cs  (graph: 2h, boundaries: 2h)\n..." } }
```
```json
{ "hookSpecificOutput": { "hookEventName": "PreToolUse", "additionalContext": "IMPACT ..." } }
```

## `hooks.json`

Acrescentar **uma** entrada em `PreToolUse`:
`{ "matcher": "Edit|MultiEdit", "hooks": [ { "type": "command", "command": "node
\"${CLAUDE_PLUGIN_ROOT}/hooks/impact-brief.mjs\"", "timeout": 10 } ] }`.
