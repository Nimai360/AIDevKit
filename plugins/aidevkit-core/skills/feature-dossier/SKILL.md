---
name: feature-dossier
description: Use ao iniciar ou retomar uma feature (/dk-dossier) e ao fim de cada etapa de trabalho, para manter o dossiê de estado vivo em .aidevkit/dossiers/. Evita reler tudo depois de /clear ou de uma nova sessão, porque o hook H6 reinjeta o dossiê ativo.
---

# Feature dossier

O dossiê guarda só o **estado vivo** da feature: onde parei, o que falta, o que decidi e por quê. Objetivo e requisitos ficam na spec do Spec Kit (link, não cópia).

## Quando usar
- Ao iniciar uma feature: `/dk-dossier <nome>` (ou `aidevkit dossier <nome>`).
- Ao retomar: o hook H6 já injeta o dossiê ativo no início da sessão e depois de `/clear`/compact. Não releia o que o dossiê resume.
- Ao fim de cada etapa (tarefa concluída, decisão tomada, bloqueio encontrado).

## Passos
1. Criar/ativar: rode `aidevkit dossier <nome>`. O CLI cria `.aidevkit/dossiers/<slug>.md` com o modelo e grava o ponteiro `.aidevkit/active-dossier`. Só o CLI grava esse ponteiro; não o edite à mão.
2. Em `## Spec`, coloque o caminho (link) da spec do Spec Kit. Não copie objetivo nem requisitos.
3. Ao fim de cada etapa, atualize as seções do arquivo do dossiê:
   - `## Tarefa atual`: id e título da tarefa do `tasks.md`.
   - `## Próximo passo`: uma ação concreta.
   - `## Pendências`: bloqueios, dúvidas, itens adiados.
   - `## Decisões`: decisão — porquê (data).
   - `## Arquivos tocados`: caminho — o que mudou.
   - `## Testes`: testes criados/alterados e como rodar.
   - `## Premissas`: premissa — como foi verificada.
4. Trocar de feature: `aidevkit dossier <outro-nome>`; o dossiê anterior permanece em disco. `aidevkit dossier --list` mostra todos (`*` marca o ativo).

## Regras
- Só estado vivo, no máximo 1 linha por item. Histórico detalhado pertence ao git e ao `tasks.md`.
- Remova o que deixou de valer (item de Pendências resolvido sai da lista).
- Comentários HTML do modelo (`<!-- ... -->`) são ignorados pelo H6; seção sem itens não aparece no brief.
- O brief mostra até 3 linhas de `Spec`, `Tarefa atual`, `Próximo passo` e `Pendências`; no compact (resumo após compactação) o dossiê entra inteiro.
- O dossiê fica fora do git por padrão (`dossier.versioned = false` em `.aidevkit/config.json`).
