---
description: Mostra tokens, cache, retrabalho e rodadas do verify-gate (deviakit metrics).
argument-hint: "[--since 7d] [--project <path>] [--json]"
allowed-tools: Bash(deviakit metrics:*)
disable-model-invocation: true
---
Rode com a ferramenta Bash, sem alterar os argumentos:
deviakit metrics $ARGUMENTS
Se o comando `deviakit` não for encontrado, diga ao usuário para rodar `deviakit install` no clone do DevIAKit e pare.
Mostre a saída como veio (bloco de código), seguida de no máximo 3 bullets com o que mudou vs a
baseline. Não rode outros comandos.
