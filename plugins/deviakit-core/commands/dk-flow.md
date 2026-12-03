---
description: Mostra o caminho entre dois pontos do código atravessando HTTP, fila e DI (deviakit flow).
argument-hint: "<origem> [<destino>]"
allowed-tools: Bash(deviakit *), Bash(node *)
disable-model-invocation: true
---
Rode com a ferramenta Bash, sem alterar os argumentos:
deviakit flow $ARGUMENTS
Se o comando `deviakit` não existir, rode:
node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs" flow $ARGUMENTS
Se nenhum dos dois existir, diga ao usuário para rodar `node <clone do DevIAKit>/cli/bin/deviakit.mjs flow`
e pare. Mostre a saída como veio (bloco de código), sem reinterpretar. Não rode outros comandos.
