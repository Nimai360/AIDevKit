---
description: Resumo de impacto de um símbolo ou arquivo - chamadores, fronteiras e lições (deviakit impact).
argument-hint: "<símbolo|arquivo>"
allowed-tools: Bash(deviakit *), Bash(node *)
disable-model-invocation: true
---
Rode com a ferramenta Bash, sem alterar os argumentos:
deviakit impact $ARGUMENTS
Se o comando `deviakit` não existir, rode:
node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs" impact $ARGUMENTS
Se nenhum dos dois existir, diga ao usuário para rodar `node <clone do DevIAKit>/cli/bin/deviakit.mjs impact`
e pare. Mostre a saída como veio (bloco de código), sem reinterpretar. Não rode outros comandos.
