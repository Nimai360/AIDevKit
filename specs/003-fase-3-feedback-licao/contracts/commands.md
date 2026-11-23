# Contrato — comandos slash da Fase 3

Local: `plugins/deviakit-core/commands/`. Invocação: `/deviakit-core:dk-lesson`,
`/deviakit-core:dk-metrics` (forma curta `/dk-*` quando não há colisão). Ver `research.md` D9.

## `dk-lesson.md`

```markdown
---
description: Transforma a última correção do usuário em prevenção permanente (skill lesson-loop).
argument-hint: "[o que deu errado]"
disable-model-invocation: true
---
Aplique a skill `lesson-loop` à correção mais recente desta sessão. Contexto adicional do usuário: $ARGUMENTS
```

## `dk-metrics.md`

```markdown
---
description: Mostra tokens, cache, retrabalho e rodadas do verify-gate (deviakit metrics).
argument-hint: "[--since 7d] [--project <path>] [--json]"
allowed-tools: Bash(node *)
disable-model-invocation: true
---
Rode com a ferramenta Bash, sem alterar os argumentos:
node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs" metrics $ARGUMENTS
Se o arquivo não existir (plugin instalado de marketplace remoto), diga ao usuário para rodar
`node <clone do DevIAKit>/cli/bin/deviakit.mjs metrics` e pare.
Mostre a saída como veio (bloco de código), seguida de no máximo 3 bullets com o que mudou vs a
baseline. Não rode outros comandos.
```

Aceite (teste): frontmatter com `description`; `dk-lesson` cita `lesson-loop`; `dk-metrics` cita
`cli/bin/deviakit.mjs` e `$ARGUMENTS`; `path.resolve(pluginRoot, '../../cli/bin/deviakit.mjs')`
existe no repo; higiene (sem dado pessoal).
