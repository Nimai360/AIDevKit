---
name: characterization-test
description: Use antes de refatorar ou alterar código legado sem teste. Congela o comportamento atual com testes golden/snapshot, confirma que passam e só então altera. Gatilhos - "refatorar", "mexer em código legado", "sem testes", "não quebrar o que funciona".
---

# Characterization test

Código legado sem teste: o comportamento atual é a especificação até alguém decidir o contrário.

## Passos
1. **Localize o comportamento público** a preservar (Serena: `find_symbol`, `find_referencing_symbols`): entradas, saídas, efeitos, exceções.
2. **Escreva testes golden/snapshot do comportamento ATUAL**, inclusive bugs. Marque cada bug conhecido no próprio teste (comentário `BUG-ATUAL: ...`); não o corrija ainda.
3. **Rode e veja passar** contra o código sem alteração. Teste que falha aqui descreve o comportamento errado: ajuste o teste, não o código.
4. **Só então altere** o código (refatoração ou mudança).
5. **Rode de novo.** Diferença no golden = mudança de comportamento. Não corrija o golden só para passar, sem decisão explícita do usuário; mostre a diferença e pergunte.

## Exemplo (Acme)
`Acme.Pricing.Round(10.005m)` hoje devolve `10.00` (arredondamento bancário). Golden: `Assert.Equal(10.00m, Round(10.005m))`, com `BUG-ATUAL` se o esperado de negócio é `10.01`. A mudança para `10.01` só entra com decisão registrada.
