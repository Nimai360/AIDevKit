---
description: Mostra tokens, cache, retrabalho e rodadas do verify-gate (aidevkit metrics).
argument-hint: "[--since 7d] [--project <path>] [--json]"
allowed-tools: Bash(aidevkit metrics:*)
disable-model-invocation: true
---
Rode com a ferramenta Bash, sem alterar os argumentos:
aidevkit metrics $ARGUMENTS
Se o comando `aidevkit` não for encontrado, diga ao usuário para rodar `aidevkit install` no clone do AIDevKit e pare.
Mostre a saída como veio (bloco de código), seguida de no máximo 3 bullets com o que mudou vs a
baseline. Não rode outros comandos.
