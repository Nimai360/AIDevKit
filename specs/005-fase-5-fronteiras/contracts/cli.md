# Contrato — comandos do CLI (Fase 5)

Todos: `main(args) → exitCode`, `--root <dir>` (default `process.cwd()`), `--json`.
Saída humana em pt-BR, ≤ 25 linhas (impact ≤ 12), sem corpo de código. Exit: `0` ok;
`1` não encontrado / sem caminho / índice ausente / graphify ausente; `2` uso inválido ou
consulta ambígua.

## `deviakit index [--root] [--json] [--force]`

Exporta também `runIndex({ root, kitRoot, home, runner, now, force }) → IndexReport` (usado pelo
passo 70 do `init`).

```
index: dotnet ✓ (6 arquivos, 14 arestas) | ts ✓ (5 arquivos, 3 arestas)
rotas ligadas: 1 server↔client (2 chamadas) | sem par: 1
grafo mesclado: .deviakit/graph.merged.json (+5 nós, +9 arestas, 0 sem nó no graphify)
aviso: graphify-out/graph.json ausente — rode `graphify update .`
```

Sem mudança: `index: sem mudanças (cache)`. `--force` ignora o cache.
`IndexReport = { adapters: [{ lang, status: 'ok'|'cached'|'skipped'|'failed', files, edges,
warnings[] }], merged: { written: bool, addedNodes, addedLinks, unresolved }, warnings[] }`.

## `deviakit route <MÉTODO> <path>`

Lê só `.deviakit/boundaries.json`.

```
POST /api/receive
servidor: ReceiveController.Post  Acme.Receive/Controllers.cs:15  DTO: ReceiveRequest
clientes (2):
  sendReceive  src/api/receive.ts:4  [fetch, exact]
  uploadAll    src/upload.ts:6  [axios, template]
```

Path de entrada normalizado como D12 (`/api/files/42` não casa; `/api/files/{id}` casa
`/api/files/{}`). `--json`: `{ route, servers: [{id,file,line,request,response}], clients:
[{id,file,line,client,confidence}] }`.

## `deviakit impl <interface>`

```
IFileProcessor (1 implementação)
  FileProcessor  Scoped  registrado em Acme.Receive/Program.cs:9 (AddScoped)
```

Aceita nome simples ou qualificado; ambíguo → exit 2 com candidatos.

## `deviakit flow <origem> [<destino>]`

Resolve cada argumento para um label único do grafo mesclado (D4), roda
`graphify path "<a>" "<b>" --graph .deviakit/graph.merged.json` e anota cada salto:

```
ReceiveController.Post → ConvertedHandler.Handle (5 saltos)
  ReceiveController.Post()  --calls-->  IFileProcessor.ProcessFile()
  IFileProcessor.ProcessFile()  --di_binds (Scoped)-->  FileProcessor.ProcessFile()
  FileProcessor.ProcessFile()  --publishes-->  msg FileConverted
  msg FileConverted  --consumes-->  ConvertedHandler.Handle()
```

Sem destino: expansão a partir da origem seguindo arestas de saída do grafo mesclado até o 1º
nó de fronteira externa (rota, tópico, config) ou profundidade 6 — **esta expansão é leitura do
JSON**, não travessia geral; com destino, só `graphify path`. `--json`: `{ from, to, hops:
[{ from, to, relation, kind, confidence }] }`.

## `deviakit impact <símbolo|arquivo>`

Formato §7.4 via `formatImpactBrief` (mesma função do H8). Arquivo → símbolos com `source_file` igual
(até 3 de maior grau) → `graphify affected "<label>" --graph <mesclado> --depth 1` (fallback
`graphify-out/graph.json`). Símbolo → `affected` dele.

## `deviakit tests-for`

Reservado: `tests-for planejado para a Fase 7`, exit 2.
