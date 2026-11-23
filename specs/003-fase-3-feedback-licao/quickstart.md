# Quickstart — validar a Fase 3

Pré-requisitos: Node ≥ 20; opcional .NET SDK ≥ 8 (com rede para o NuGet) para o cenário .NET.

## 1. Suíte automatizada

```bash
npm test
# Só a fase:
node --test plugins/deviakit-core/hooks/lib/verifiers/*.test.mjs \
  plugins/deviakit-core/hooks/change-tracker.test.mjs \
  plugins/deviakit-core/hooks/verify-gate.test.mjs \
  plugins/deviakit-core/hooks/lesson-nudge.test.mjs \
  cli/test/metrics/aggregate.test.mjs cli/test/plugin-commands.test.mjs cli/test/skills.test.mjs
# Sem .NET ou sem rede:
DEVIAKIT_SKIP_DOTNET=1 node --test plugins/deviakit-core/hooks/verify-gate.dotnet.test.mjs
```

Esperado: tudo verde; o teste .NET aparece como `skip` quando o SDK falta.

## 2. Cenário manual do verify-gate (sessão real)

1. Instalar o kit (`install`) e abrir o Claude Code num projeto Node com `node --test`.
2. Pedir uma mudança que quebre um teste (ex.: "faça sum subtrair").
3. Esperado no fim do turno: bloqueio com `verify-gate: falhou (rodada 1/2)` e o nome do teste; a IA
   corrige; o turno termina.
4. `tail -n 5 ~/.claude/deviakit/logs/hooks.log` → linhas `verify-gate` com `outcome`.

## 3. Lembrete de lição

Na mesma sessão, depois de uma edição, enviar "não é isso". Esperado: a IA menciona a skill
`lesson-loop`. `/deviakit-core:dk-lesson` aplica o roteiro e acrescenta entrada em
`.deviakit/lessons.md` (formato em `contracts/lessons-format.md`).

## 4. Métricas

```bash
node cli/bin/deviakit.mjs metrics --since 7d          # linha "verify-gate: …"
node cli/bin/deviakit.mjs metrics --since 7d --json   # verifyRounds != null
```

Ou `/deviakit-core:dk-metrics --since 7d` dentro do Claude Code.
