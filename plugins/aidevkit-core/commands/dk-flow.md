---
description: Mostra o caminho entre dois pontos do código atravessando HTTP, fila e DI (aidevkit flow).
argument-hint: "<origem> [<destino>]"
allowed-tools: Bash(aidevkit *), Bash(node *)
disable-model-invocation: true
---
Rode com a ferramenta Bash, sem alterar os argumentos:
aidevkit flow $ARGUMENTS
Se o comando `aidevkit` não existir, rode:
node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/aidevkit.mjs" flow $ARGUMENTS
Se nenhum dos dois existir, diga ao usuário para rodar `node <clone do AIDevKit>/cli/bin/aidevkit.mjs flow`
e pare. Mostre a saída como veio (bloco de código), sem reinterpretar. Não rode outros comandos.
