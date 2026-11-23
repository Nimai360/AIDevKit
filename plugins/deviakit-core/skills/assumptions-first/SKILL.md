---
name: assumptions-first
description: Use antes de implementar uma tarefa não trivial (endpoint, regra de negócio, integração, refatoração). Lista as premissas verificáveis e verifica cada uma com ferramenta antes de escrever código. Gatilhos - "vou implementar", "nova feature", "tarefa não trivial", "antes de começar".
---

# Assumptions first

Premissa não verificada é a causa mais comum de retrabalho. Liste e verifique antes de codar.

## Formato
Uma linha por premissa: `premissa → como verificar → resultado (✓ / ✗ / não verificada)`.

## Passos
1. Liste as premissas que a implementação assume (nulidade, formato, ordem, existência de API, comportamento de dependência).
2. Verifique cada uma com ferramenta, não de memória: Serena (símbolo, chamadores), teste existente ou novo, schema/migration, documentação da biblioteca (Context7).
3. Marque o resultado. `✗`: ajuste o plano antes de implementar.
4. `não verificada`: pergunte ao usuário ou registre como risco explícito no plano/dossiê. Nunca trate como verdadeira em silêncio.

## Exemplo (Acme)
- `Acme.Orders.Total` nunca é nulo → `find_symbol` + teste de contrato → ✓ (`decimal`, não anulável)
- O worker recebe path absoluto → ler `FileProcessor.Run` e chamadores → ✗ (um chamador passa relativo): normalizar na borda
- A API de frete aceita CEP sem hífen → doc da Acme Shipping → não verificada: perguntar ao usuário
