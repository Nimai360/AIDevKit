# Fronteiras: index, adapters, consultas e H8

Como o DevIAKit enxerga o que o AST do Graphify não vê: rotas HTTP, filas, DI e configuração, atravessando o limite entre projetos e linguagens.

## Comandos

| comando | o que faz |
|---|---|
| `deviakit index [--force]` | roda os adapters aplicáveis, mescla os boundaries e gera o grafo mesclado (incremental por fingerprint; `--force` ignora o cache) |
| `deviakit route <MÉTODO> <path>` | servidor e clientes de uma rota (lê só `boundaries.json`) |
| `deviakit impl <interface>` | implementações e registros de DI |
| `deviakit flow <origem> [<destino>]` | caminho entre dois pontos atravessando HTTP, fila e DI (`/dk-flow`) |
| `deviakit impact <arquivo ou símbolo>` | resumo de impacto (o mesmo que o H8 entrega) |

O passo 70 do `deviakit init` roda `deviakit index` quando o projeto tem stack com adapter (`dotnet`, `ts`). Falha de adapter vira aviso, nunca derruba o `init`.

## Arquivos gerados

Todos em `.deviakit/` e já ignorados pelo bloco do `.gitignore` da Fase 4:

- `.deviakit/state/boundaries.<lang>.json`: saída bruta de cada adapter.
- `.deviakit/boundaries.json`: boundaries mesclados e rotas ligadas.
- `.deviakit/graph.merged.json`: grafo do Graphify (`graphify-out/graph.json`, intocado) mais os nós e arestas de fronteira. Decisão e aceite: `docs/decisions/0001-graphify-merged-graph.md`.

Versão do Graphify validada pelo teste de contrato: `0.9.65`.

## Adapters

`adapters/<lang>/adapter.json` declara `lang`, `detect`, `inputs`, `exclude` e o comando. O adapter `dotnet` usa Roslyn; o `ts` usa ts-morph (precisa de `npm ci --prefix adapters/ts`). Adapter sem a ferramenta fica `skipped`, com aviso.

## H8 `impact-brief`

Hook PreToolUse em `Edit|MultiEdit`. Antes de editar um arquivo com impacto (chamadores acima de `impactBrief.minCallers` ou fronteira no arquivo), mostra o resumo ao modelo.

- Modo padrão `denyOnce`: a 1ª tentativa de edição do arquivo na sessão é negada com o resumo; a seguinte passa. Motivo: o PreToolUse aceita `additionalContext`, mas ele chega ao modelo junto do resultado da ferramenta, isto é, depois da edição aplicada (documentação oficial em `code.claude.com/docs/en/hooks`, lida em 2026-11-23). Só o `deny` entrega o resumo antes.
- Modo `additionalContext`: sem round-trip; o resumo chega com o resultado da 1ª edição.
- Fail-open: erro, graphify ausente ou sessão com id inválido liberam a edição e registram em `hooks.log`.
- Com `.deviakit/testmap.json` (Fase 7), o resumo ganha a linha `testes:`.

## Latências medidas

- `graphify affected <id> --depth 1` num grafo de 12 nós: 454 a 540 ms (Windows, 3 execuções).
- H8 com cache frio: orçamento total de 1,2 s para até 3 símbolos em paralelo; o que estourar some da linha de chamadores.
- Sem `.deviakit/graph.merged.json` nem `graphify-out/graph.json`: libera em menos de 300 ms, sem processo filho.

## Limitações

- DI com 0 ou várias implementações, registro explícito e factories: o grafo não decide; use Serena `find_implementations`.
- Chamadas HTTP com URL dinâmica entram como `guess` e podem não ligar a uma rota.
- O índice é um instantâneo: rode `deviakit index` depois de mudanças estruturais.
