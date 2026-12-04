---
name: impact-analysis
description: Use antes de mudar assinatura, contrato, comportamento público ou código com muitos chamadores (inclusive o que atravessa HTTP, fila ou DI). Monta o impacto em 6 passos com Serena e o índice de fronteiras do AIDevKit e entrega um resumo de até 25 linhas. Gatilhos - "mudar a assinatura", "alterar contrato", "quem usa isso", "o que quebra se".
---

# Impact analysis (S3)

Mudança em contrato sem mapa de impacto é a forma mais cara de quebrar o que não estava na tela.
O H8 entrega um resumo automático na 1ª edição de cada arquivo; esta skill é o roteiro completo,
para quando a mudança é deliberada e grande.

## Pré-requisito
- Índice de fronteiras atualizado: `aidevkit index` (gera `.aidevkit/boundaries.json` e
  `.aidevkit/graph.merged.json`). Se o `IMPACT` mostrar `(desatualizado)`, rode `graphify update .`
  e `aidevkit index` antes de confiar nos chamadores.

## Roteiro
1. **Contrato**: o que muda exatamente (assinatura, DTO, rota, tópico, chave de config, semântica).
   Abra o símbolo com Serena (`find_symbol`), não com leitura do arquivo inteiro.
2. **Chamadores no código**: Serena `find_referencing_symbols` no símbolo alterado; e
   `aidevkit impact <símbolo|arquivo>` para o resumo com chamadores do grafo mesclado
   (inclui quem chega por DI e por HTTP).
3. **Fronteiras**:
   - rota HTTP: `aidevkit route <MÉTODO> <path>` (servidor, DTO e clientes do front);
   - interface em DI: `aidevkit impl <interface>` (implementações e lifetime);
   - fluxo ponta a ponta: `aidevkit flow <origem> <destino>` (saltos `calls`, `di_binds`,
     `http_calls`, `publishes`, `consumes`). Aresta marcada `(guess)` é heurística: confirme no código.
4. **Testes**: quais testes cobrem o caminho (busque por símbolo com Serena; o mapa de testes do
   kit entra numa fase posterior). Sem teste no caminho → escreva o de caracterização antes de mudar.
5. **Invariantes e lições**: `.aidevkit/lessons.md` (o `IMPACT` já cita as que mencionam o arquivo)
   e regras de arquitetura do projeto.
6. **Riscos**: liste o que pode quebrar fora do compilador (cliente TS, consumidor de fila,
   config, serialização) e como cada risco será verificado.

## Saída (≤ 25 linhas)
```
IMPACTO <símbolo>
contrato: <antes> → <depois>
chamadores (<n>): <lista curta> (+<k>)
fronteiras: <rotas | DI | tópicos | config>
clientes externos: <front/consumidores afetados ou "nenhum">
testes: <cobrem | faltam: ...>
lições/invariantes: <...>
riscos: <1 por linha, com como verificar>
plano: <ordem das mudanças: contrato compatível primeiro, depois chamadores, depois remoção>
```

## Regras
- Não edite antes de fechar os passos 1–3.
- DI com 0 ou várias implementações: `aidevkit impl` lista o que o índice viu; para o resto use
  Serena `find_implementations`.
- Chamador que só aparece no grafo (não na Serena) ou vice-versa: trate como risco, não como ruído.
