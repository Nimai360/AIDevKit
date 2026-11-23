# Contrato — `deviakit metrics`: `verifyRounds` e `rework.nudges`

Extensão do relatório da Fase 0 (`cli/src/metrics/aggregate.mjs`). Campos existentes não mudam.

```json
{
  "rework": { "corrections": 3, "promptsAfterEdit": 40, "rate": 0.075, "nudges": 2 },
  "verifyRounds": { "runs": 12, "failures": 5, "fixedInTurn": 4, "giveUps": 1, "timeouts": 0 }
}
```

- Fonte: `~/.claude/deviakit/logs/hooks.log.1` + `hooks.log` (nessa ordem), linhas com `ts` dentro
  da janela `--since`.
- `verifyRounds` (linhas `hook == "verify-gate"`): `runs` = linhas com `outcome` ∈ {pass, fail,
  giveup, timeout}; `failures` = `fail`; `fixedInTurn` = `pass` com `round >= 1`; `giveUps` =
  `giveup`; `timeouts` = `timeout`.
- `rework.nudges` = linhas `hook == "lesson-nudge"` e `decision == "context"`.
- Nenhum dos dois arquivos de log existe → `verifyRounds: null`, `rework.nudges: null`.
- `rework.corrections` usa `lessonNudge.correctionPatterns` da config carregada (`loadConfig`) e
  `matchesCorrection` de `plugins/deviakit-core/hooks/lib/correction.mjs`.
- Texto (formatText), 1 linha nova logo após a de bloqueios de guard:
  `verify-gate: 12 verificações | 5 falhas pegas | 4 corrigidas no turno | 1 liberadas com aviso`
  ou `verify-gate: n/d`. Baseline antiga com `verifyRounds: null` não quebra o delta.
