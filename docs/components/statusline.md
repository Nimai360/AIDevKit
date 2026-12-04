# Statusline

Uma linha, sem rede e sem ler o transcript. Script: `home/statusline/statusline.mjs`, instalado em `~/.claude/statusline/statusline.mjs`.

Segmentos, separados por ` | ` (sem dado, o segmento some):

1. branch, com `*` se há alteração rastreada; HEAD solto vira `(sha7)`.
2. `ctx NN%`: a partir de 60% amarelo com `/compact`; a partir de 80% vermelho com `/clear`. Só este segmento tem cor.
3. custo `$X.XX`.
4. nome do modelo.
5. `cache NN%` (taxa de acerto do cache de prompt).
6. `dossiê: <feature>`, lido de `.aidevkit/active-dossier` no projeto (máx. 40 caracteres).

Orçamento (D3): trabalho próprio <= 150 ms fora o startup do Node. Uma única chamada `git status --porcelain=v2 --branch` com timeout de 120 ms. O Claude Code faz debounce e cancela execuções em andamento, então a linha não bloqueia nada.

`NO_COLOR` definido desativa todo ANSI. Qualquer erro interno imprime o que já existe e sai com 0; nada vai para stderr.

Uma `statusLine` sua em `settings.json` é preservada pelo merge.
