---
description: Resumo de impacto de um símbolo ou arquivo - chamadores, fronteiras e lições (aidevkit impact).
argument-hint: "<símbolo|arquivo>"
allowed-tools: Bash(aidevkit *), Bash(node *)
disable-model-invocation: true
---
Rode com a ferramenta Bash, sem alterar os argumentos:
aidevkit impact $ARGUMENTS
Se o comando `aidevkit` não existir, rode:
node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/aidevkit.mjs" impact $ARGUMENTS
Se nenhum dos dois existir, diga ao usuário para rodar `node <clone do AIDevKit>/cli/bin/aidevkit.mjs impact`
e pare. Mostre a saída como veio (bloco de código), sem reinterpretar. Não rode outros comandos.
