---
description: Cria ou ativa o dossiê (estado vivo) da feature e mostra o dossiê ativo (aidevkit dossier).
argument-hint: "[nome]"
allowed-tools: Bash(aidevkit dossier:*)
---
Rode com a ferramenta Bash, sem alterar os argumentos:
aidevkit dossier $ARGUMENTS
Mostre a saída como veio. Com nome: o dossiê foi criado (se novo) e ativado; sem nome: mostra o ativo.
Para preencher e manter o dossiê durante o trabalho, use a skill `feature-dossier`.
Se o comando `aidevkit` não for encontrado, diga ao usuário para rodar `aidevkit install` no clone do AIDevKit e pare.
