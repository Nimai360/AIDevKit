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
