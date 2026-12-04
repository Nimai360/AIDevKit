---
name: architecture-rules
description: Use quando o usuário pedir regras de arquitetura, camadas, "dependência proibida", "domínio não pode depender de infraestrutura", ou ao rodar aidevkit init num projeto sem regras. Detecta camadas, propõe regras, grava como teste automatizado e prova que a regra pega.
---

# Regras de arquitetura como teste

Regra de camada que só existe em documento apodrece. Aqui ela vira teste que roda no `verify-gate`.

## Passos
1. **Detectar camadas.** Estrutura de pastas/projetos (`Domain`, `Application`, `Infrastructure`, `Api`; `src/domain`, `src/infrastructure`...). Se existir `.aidevkit/boundaries.json` (gerado por `aidevkit index`), use-o como ponto de partida: ele já lista as fronteiras observadas.
2. **Propor regras pequenas** em tabela `camada → pode depender de → não pode depender de`. Poucas e certeiras: a regra clássica é "Domain não referencia Infrastructure". Não proponha regra que o código atual já viola sem avisar quais violações existem.
3. **O usuário faz a revisão antes de commitar.** Mostre a tabela e as violações atuais; só grave depois do aceite. Violação antiga aceita vira exceção explícita e comentada no teste, nunca regra afrouxada em silêncio.
4. **Gravar como teste** na stack do projeto:
   - .NET: [references/dotnet-netarchtest.md](references/dotnet-netarchtest.md)
   - TypeScript/JavaScript: [references/ts-dependency-cruiser.md](references/ts-dependency-cruiser.md)
5. **Provar que a regra pega.** Insira uma violação de propósito (um `using`/`import` proibido), rode o teste, confirme que **falha** com mensagem que nomeia a violação, e desfaça a violação. Regra que nunca falhou não está provada.
6. **Plugar no `verify-gate`.** O comando de teste de arquitetura entra no que o gate roda (`npm run arch`, `dotnet test --filter Architecture`). Confirme com o gate rodando de fato.

## Não faça
- Gravar a regra sem a revisão do usuário.
- Trocar versão fixada nas referências sem conferir `engines` e pacote publicado.
- Escrever teste de arquitetura que passa vazio (assembly/pasta errados): o passo 5 existe para pegar isso.
