# Contrato: saída `warn` de hook PreToolUse

Stdout (uma linha JSON), exit code 0:

```json
{"systemMessage":"<reason>","hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"<reason>"}}
```

- `hookEventName` = `payload.hook_event_name` quando presente; senão `PreToolUse`.
- MUST NOT conter `permissionDecision` nem `decision`.
- `allow` = stdout vazio, exit 0.
- Erro interno (stdin inválido, exceção, timeout do watchdog) = stdout vazio, exit 0, linha `decision:'error'` em
  `<DEVIAKIT_HOME>/.claude/deviakit/logs/hooks.log` (comportamento existente do `runHook`).

Testes classificam: stdout contém `"additionalContext"` → `warn`; vazio → `allow`; e sempre
`assert.doesNotMatch(stdout, /"permissionDecision"/)`.
