# Mapa de testes (testmap)

O testmap liga cada teste aos arquivos de código que ele exercita. Com ele, o verify-gate (H10) roda só os testes afetados pelo que a IA editou, em vez do projeto de teste inteiro.

## Comandos

| comando | o que faz |
|---|---|
| `deviakit index --tests [--force] [--json]` | gera ou atualiza `.deviakit/testmap.json`. É incremental (hash por arquivo): rodar de novo sem mudança não recoleta nada e não regrava o arquivo. `--force` ignora o cache |
| `deviakit tests-for <arquivo\|símbolo> [--json] [--root <dir>]` | lista os testes afetados pelo alvo, a origem (`coverage`, `heuristic`, `new`, `changed`, `project`) e o comando para rodá-los. A saída tem até 25 linhas; `--json` devolve a `Selection` |

`tests-for`, o H10 e o impact brief (H8 e `deviakit impact`) usam a mesma função de seleção (`selectTests`).

Sem testmap, `tests-for` avisa `testmap ausente; rode deviakit index --tests` e usa o fallback da Fase 3, que roda o projeto de teste inteiro.

## Ferramentas

- .NET: `dotnet-coverage` **18.12.0**, opcional no manifest, instalado com `dotnet tool install -g dotnet-coverage --version 18.12.0`. O `deviakit doctor` acusa a falta dele no check `tool:dotnet-coverage`.
- TS: vitest, ou jest se não houver vitest, com o pacote de cobertura do próprio projeto (`@vitest/coverage-v8` na mesma versão do vitest). O DevIAKit não instala nada no projeto analisado.
- Sem a ferramenta, o teste entra no testmap com `source: "heuristic"` e o motivo aparece nos avisos do `index --tests`.

## Decisões (specs/007-fase-7-mapa-testes/research.md)

- **D1**: a cobertura é por classe de teste no .NET e por arquivo de teste no TS, não por método. Essa é a menor unidade que `--filter` e `vitest run <arquivo>` aceitam de forma estável.
- **D4**: o heurístico é uma regex em Node. Ele pega os símbolos declarados no arquivo de código e procura testes que os citam. Não usa Serena nem Roslyn. Selecionar testes a mais é aceitável; deixar de fora um teste afetado, não.
- **D8**: a leitura e a seleção ficam em `plugins/deviakit-core/hooks/lib/` (o H10 roda do cache do plugin). A geração fica em `cli/src/testmap/`, com módulos de stack em `cli/src/testmap/stacks/{dotnet,ts}.mjs`. Hooks nunca geram cobertura.

## Configuração (`.deviakit/config.json`, seção `testmap`)

| chave | default | efeito |
|---|---|---|
| `testmap.enabled` | `true` | `false` volta ao comportamento da Fase 3 |
| `testmap.staleAfterDays` | `14` | a partir dessa idade, a seleção e o `doctor` (`project:testmap`) avisam que o testmap está velho |
| `testmap.heuristicFallback` | `true` | soma o heurístico à cobertura |
| `testmap.dotnet.maxFilterClasses` | `50` | acima disso, ou com filtro maior que 6.000 caracteres, roda o projeto de teste inteiro |
| `testmap.dotnet.coverageTimeoutSec` / `testmap.ts.coverageTimeoutSec` | `900` | tempo máximo de cada coleta |
| `testmap.ts.runner` | `auto` | `vitest`, `jest` ou `auto` |

Um `verifyGate.commands.<stack>.tests` definido pelo usuário vence o testmap para aquele stack.

## Doctor

`project:testmap` só avisa (`warn`), nunca falha. Ele aparece em projeto com `*.csproj`/`*.sln`, ou com `package.json` e `tsconfig.json`, até 3 níveis de profundidade, quando:

- o testmap está ausente, inválido ou numa versão diferente de 1;
- o testmap tem mais de `staleAfterDays` dias.

A correção sugerida é `deviakit index --tests`.
