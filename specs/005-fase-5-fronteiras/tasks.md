# Tasks: Fase 5 — Fronteiras

**Input**: `specs/005-fase-5-fronteiras/` (spec.md, plan.md, research.md, data-model.md, contracts/)

**Convenções**: testes `node:test`, comando com arquivo/glob explícito (no Windows `node --test <dir>`
falha); fixtures só com `Acme.*`/`acme-*`, caminhos relativos, sem e-mail; núcleo e hook só stdlib;
saída ao usuário em pt-BR; paths com `/` nos JSON. Antes de editar arquivo existente, abrir o símbolo
com Serena (`find_symbol`/`get_symbols_overview`) e relações com `graphify path` quando houver grafo.
**Skips permitidos** (com `t.skip('<motivo>')`, nunca `return` mudo): sem `graphify --version` → testes
de contrato; sem `dotnet --version` → testes do adapter .NET; sem `adapters/ts/node_modules/ts-morph`
→ testes do adapter TS.
**Dependências de outras fases**: T028 depende do registro de passos da Fase 4
(`cli/src/init/registry.mjs`); T025 usa o shim `plugins/deviakit-core/bin/deviakit` da Fase 4. Se
ausentes ao implementar, seguir o fallback descrito na tarefa e registrar a pendência em
`research.md` (D15/D19).

---

## Phase 1: Setup

- [x] T001 ADRs 0001 e 0002
  - **FILES**: `docs/decisions/0001-graphify-merged-graph.md`, `docs/decisions/0002-no-rag-for-code.md` (gravados no planejamento)
  - **DO_NOT_CHANGE**: —
  - **ACCEPT**: arquivos existem; 0001 contém as seções "Decisão" e "Aceite"; 0002 contém "Gatilho para reabrir" (verificado em T030 por teste de docs)
  - **VALIDATE**: `node --test cli/test/repo-hygiene.test.mjs`

- [x] T002 [P] Fixture de projeto .NET `Acme.Receive` (Controller + DI + Worker + handler)
  - **FILES**: criar `adapters/dotnet/test/fixtures/Acme.Receive/{Acme.Receive.csproj, Program.cs, Controllers.cs, Services.cs, Messaging.cs}`, `adapters/dotnet/test/fixtures/adapter-config.json`
  - **Conteúdo**: csproj `Microsoft.NET.Sdk.Web`, `net8.0`, `Nullable enable`, **sem PackageReference**. `Program.cs` (top-level, nesta ordem): `AddControllers()`; `AddScoped<IFileProcessor, FileProcessor>()`; `AddSingleton<IAcmeBus, InMemoryBus>()`; `AddTransient<IAcmeHandler<FileConverted>, ConvertedHandler>()`; `AddHostedService<WorkerJob>()`; `Configure<ConverterOptions>(builder.Configuration.GetSection("Converter"))`; `MapControllers()`; `app.MapGet("/api/health", () => "ok")`. `Controllers.cs` (ns `Acme.Receive.Controllers`): `record ReceiveRequest(string Path)`; `[ApiController][Route("api/[controller]")] ReceiveController(IFileProcessor processor)` com `[HttpPost] Task<IActionResult> Post([FromBody] ReceiveRequest req, CancellationToken ct)` chamando `processor.ProcessFile(req.Path, ct)`; `[ApiController][Route("api/files")] FilesController` com `[HttpGet("{id:int}")] IActionResult Get(int id)`. `Services.cs` (ns `Acme.Receive.Services`): `IFileProcessor.ProcessFile(string path, CancellationToken ct) : Task`; `FileProcessor(IAcmeBus bus)` cujo `ProcessFile` faz `await bus.Publish(new FileConverted(path))`; `ConverterOptions { bool Enabled }`; `WorkerJob(IServiceScopeFactory f) : BackgroundService` com `ExecuteAsync` → `Run(ct)` e `Run` resolvendo `IFileProcessor` e chamando `ProcessFile`. `Messaging.cs` (ns `Acme.Receive.Messaging`): `IAcmeBus.Publish<T>(T message) : Task`; `InMemoryBus : IAcmeBus`; `IAcmeHandler<T>.Handle(T message) : Task`; `record FileConverted(string Path)`; `ConvertedHandler : IAcmeHandler<FileConverted>`. `adapter-config.json` = `{"boundaries":{"messagePatterns":[{"publish":"IAcmeBus.Publish*","topicFrom":"typeArg"},{"consume":"IAcmeHandler<*>.Handle","topicFrom":"typeArg"}]},"guards":{"syncedPaths":[]}}`
  - **DO_NOT_CHANGE**: `cli/test/repo-hygiene.test.mjs`; `.gitattributes`
  - **ACCEPT** (`adapters/dotnet/test/fixture.test.mjs`, roda sempre, sem dotnet):
    - `fixture tem as 5 peças`: textos contêm `AddScoped<IFileProcessor, FileProcessor>`, `AddHostedService<WorkerJob>`, `[Route("api/[controller]")]`, `[HttpGet("{id:int}")]`, `MapGet("/api/health"`, `class ConvertedHandler : IAcmeHandler<FileConverted>`
    - `fixture sem dado pessoal`: nenhum arquivo casa `/C:[\\/]Users/i`, `/\/home\//` nem e-mail
    - com dotnet presente: `dotnet build <cópia temp da fixture> -v q` sai 0 (`skip` sem dotnet)
  - **VALIDATE**: `node --test adapters/dotnet/test/fixture.test.mjs cli/test/repo-hygiene.test.mjs`

- [x] T003 [P] Fixture de projeto TS `acme-web` (cliente fetch/axios)
  - **FILES**: criar `adapters/ts/test/fixtures/acme-web/{package.json, tsconfig.json, src/api/receive.ts, src/upload.ts, src/files.ts}`
  - **Conteúdo**: `package.json` `{"name":"acme-web","private":true,"type":"module"}` (sem deps); `tsconfig.json` `{"compilerOptions":{"target":"ES2022","module":"ESNext","strict":true},"include":["src"]}`; `receive.ts`: `export async function sendReceive(path: string) { return fetch('/api/receive', { method: 'POST', body: JSON.stringify({ path }) }); }`; `upload.ts`: `import axios from 'axios'; const BASE = import.meta.env?.API ?? ''; export async function uploadAll(paths: string[]) { for (const p of paths) await axios.post(\`${BASE}/api/receive\`, { path: p }); }`; `files.ts`: `export function getFile(id: number) { return fetch(\`/api/files/${id}\`); }` e `export function dynamicCall(url: string) { return fetch(url); }`
  - **DO_NOT_CHANGE**: `cli/test/repo-hygiene.test.mjs`
  - **ACCEPT** (`adapters/ts/test/fixture.test.mjs`, sem ts-morph): os 3 `.ts` existem; `receive.ts` contém `fetch('/api/receive'`; `upload.ts` contém `axios.post(`; `files.ts` contém `` `/api/files/${id}` `` e `fetch(url)`
  - **VALIDATE**: `node --test adapters/ts/test/fixture.test.mjs`

---

## Phase 2: Foundational

- [x] T004 [P] Esquema `boundaries` + validador zero-deps
  - **FILES**: criar `cli/schema/boundaries.schema.json`, `cli/src/index/schema.mjs`, `cli/test/index/schema.test.mjs`
  - **Exporta**: `NODE_KINDS` (`['type','method','route','topic','config']`), `EDGE_KINDS` (`['di_binds','http_serves','http_calls','publishes','consumes','reads_config']`), `CONFIDENCE` (`['exact','template','guess']`), `LIFETIMES`, `validateBoundaries(doc) → { ok, errors: string[] }` (erros com caminho JSON, ex. `edges[2].kind`)
  - **DO_NOT_CHANGE**: data-model.md §1 (formato); `cli/schema/config.schema.json`
  - **ACCEPT**:
    - `exemplo do data-model valida`: o JSON de data-model §1 (cópia inline sem comentários) → `ok:true`
    - `kind de aresta desconhecido`: `edges[0].kind='calls'` → `ok:false`, erro contém `edges[0].kind`
    - `http_calls sem confidence`: remove `meta.confidence` → erro contém `edges[3].meta.confidence`
    - `aresta para nó inexistente`: `to:'http:GET /x'` sem nó → erro contém `edges[0].to`
    - `version 2` → erro contém `version`
    - `enums do schema = enums do código`: `boundaries.schema.json` → enum de `nodes.items.properties.kind` deepEqual `NODE_KINDS`; idem arestas e confidence
  - **VALIDATE**: `node --test cli/test/index/schema.test.mjs`

- [x] T005 [P] Lib graphify: execução + parsers de `path`/`affected`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/graphify.mjs`, `plugins/deviakit-core/hooks/lib/graphify.test.mjs`, `plugins/deviakit-core/hooks/fixtures/graphify/{path-ok.txt, path-none.txt, path-ambiguous.txt, affected-ok.txt, affected-nomatch.txt}` (conteúdo = blocos de research D3, byte a byte)
  - **Exporta**: `parsePath(text) → { status: 'ok'|'no-path'|'no-match'|'unknown', hops: [{from,to,relation,context,confidence}], warnings[] }`; `parseAffected(text) → { status: 'ok'|'none'|'no-match'|'unknown', target, relations[], depth, nodes: [{label,relation,file,line}] }`; `graphifyPath({ from, to, graph, run, timeoutMs })`, `graphifyAffected({ label, graph, depth, run, timeoutMs })`; `defaultRun(cmd, args, { timeoutMs })` (execFile, sem shell; comando = `process.env.DEVIAKIT_GRAPHIFY || 'graphify'`; ENOENT → `{ notFound: true }`); `graphifyVersion(run)`
  - **DO_NOT_CHANGE**: `runtime.mjs`, `config.mjs`, `paths.mjs`
  - **ACCEPT**:
    - `parsePath ok`: `path-ok.txt` → `status:'ok'`, 2 hops, `hops[0]` = `{from:'sendReceive()', to:'POST /api/receive', relation:'calls', confidence:'INFERRED'}`
    - `parsePath relation/context`: linha `A --calls/dispatches_to [INFERRED]--> B` → `relation:'calls', context:'dispatches_to'`
    - `parsePath sem caminho`: `path-none.txt` → `status:'no-path'`; `path-ambiguous.txt` → `warnings` com `ambiguous`
    - `parseAffected ok`: `affected-ok.txt` → 2 nós; `nodes[1]` = `{label:'sendReceive()', relation:'calls', file:'src/client.ts', line:1}`; nó com `-` → `file:null`
    - `parseAffected no-match`: `No unique node match for Nope` → `status:'no-match'` (exit 0 do graphify não vira sucesso)
    - `formato desconhecido`: texto `xyz` → `status:'unknown'`
    - `graphify ausente`: `run` falso com `{notFound:true}` → `graphifyPath` resolve `{ status:'missing' }` sem lançar
    - `argumentos exatos`: `graphifyAffected({label:'X()', graph:'g.json', depth:1, run})` chama `run('graphify', ['affected','X()','--graph','g.json','--depth','1'], …)`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/graphify.test.mjs`

- [x] T006 [P] Config: modo do H8, messagePatterns, index (arquivos compartilhados)
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/config.mjs` (**só** `DEFAULTS.impactBrief.mode` → `'denyOnce'`, `DEFAULTS.boundaries.dotnet.messagePatterns` → `[]`, acrescentar `DEFAULTS.index = { adapterTimeoutSec: 300 }`), `cli/schema/config.schema.json` (**só** `impactBrief.mode.default`, item de `messagePatterns` com `publish`, `consume`, `topicFrom: enum ['typeName','typeArg','firstArgLiteral']`, propriedade `index.adapterTimeoutSec` integer ≥ 1), `plugins/deviakit-core/hooks/lib/config.test.mjs` (acrescentar casos)
  - **DO_NOT_CHANGE**: assinatura `loadConfig({cwd, home})`; demais chaves de `DEFAULTS` (inclusive as acrescentadas por Fases 3/4/7); semântica de precedência
  - **ACCEPT**:
    - `impactBrief default denyOnce`: `loadConfig` sem arquivos → `config.impactBrief` deepEqual `{enabled:true, mode:'denyOnce', minCallers:1}`
    - `messagePatterns default vazio`: `config.boundaries.dotnet.messagePatterns` deepEqual `[]`
    - `index default`: `config.index.adapterTimeoutSec === 300`
    - `projeto sobrescreve modo`: `.deviakit/config.json` `{"impactBrief":{"mode":"additionalContext"}}` → `mode==='additionalContext'`, `minCallers===1`
    - `schema`: `properties.impactBrief.properties.mode.default === 'denyOnce'`; enum de `topicFrom` deepEqual `['typeName','typeArg','firstArgLiteral']`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/config.test.mjs cli/test/doctor.test.mjs`

- [x] T007 [P] Normalização de rota
  - **FILES**: criar `cli/src/index/routes.mjs`, `cli/test/index/routes.test.mjs`
  - **Exporta**: `normalizeRoute(method, rawPath) → { method, path, confidence } | null`; `routeId(method, path) → 'http:<M> <path>'`; `routeNodeId(method, path) → 'http_<m>_<...>'`; `routeLabel`
  - **DO_NOT_CHANGE**: regras de research D12
  - **ACCEPT** (tabela de casos):
    - `('post','/API/Receive/')` → `{method:'POST', path:'/api/receive', confidence:'exact'}`
    - `('GET','/api/files/{id:int}')` → path `/api/files/{}`; `('GET','api/files/{*rest}')` → `/api/files/{}`; `('GET','/users/:id')` → `/users/{}`
    - `('GET','/api/files/${id}')` → `/api/files/{}`, `confidence:'template'`
    - `('POST','${BASE}/api/receive')` → `/api/receive`, `template`
    - `('GET','https://acme.example/api/x?q=1#f')` → `/api/x`
    - `('GET','')` e `('GET','${url}')` → `null`
    - `routeNodeId('GET','/api/files/{}') === 'http_get_api_files_p'`; `routeId('POST','/api/receive') === 'http:POST /api/receive'`; `routeLabel` → `'POST /api/receive'`
  - **VALIDATE**: `node --test cli/test/index/routes.test.mjs`

- [x] T008 Fixtures do núcleo: grafo gravado + boundaries esperados (fonte única dos snapshots)
  - **Depende de**: T002, T003, T004
  - **FILES**: criar `cli/test/fixtures/fronteiras/graph.json`, `cli/test/fixtures/fronteiras/boundaries.dotnet.json`, `cli/test/fixtures/fronteiras/boundaries.ts.json`, `cli/test/fixtures/fronteiras/README.md` (3 linhas: como regenerar), `cli/test/index/fixtures.test.mjs`
  - **Procedimento** (`graph.json`): copiar `adapters/dotnet/test/fixtures/Acme.Receive/` e `adapters/ts/test/fixtures/acme-web/` para um dir temporário `T/` (mesmos nomes), rodar `graphify update T` com graphify **0.9.65**, copiar `T/graphify-out/graph.json` (apagar campo de caminho absoluto, se houver). `boundaries.*.json`: escritos à mão conforme data-model §1, com raiz = `T/` (paths `Acme.Receive/...`, `acme-web/src/...`), ids `cs:Acme.Receive.*` / `ts:acme-web/src/...#fn`, `generatedAt: "2026-11-23T00:00:00.000Z"`, `commit: null`. Conteúdo mínimo: dotnet = 4 `di_binds` de tipo (IFileProcessor, IAcmeBus, IAcmeHandler<FileConverted>, IHostedService→WorkerJob) + `di_binds` de membro `IFileProcessor.ProcessFile→FileProcessor.ProcessFile`, 3 `http_serves` (`POST /api/receive` com `request: Acme.Receive.Controllers.ReceiveRequest`, `GET /api/files/{}`, `GET /api/health`), 1 `publishes`, 1 `consumes`, 1 `reads_config`; ts = 3 `http_calls` (sendReceive exact, uploadAll template, getFile template) e `stats.unresolved: 1`
  - **DO_NOT_CHANGE**: fixtures de T002/T003 (se precisar mudar, volta para lá)
  - **ACCEPT** (`fixtures.test.mjs`):
    - `boundaries de fixture validam`: `validateBoundaries` → `ok:true` nos dois
    - `graph.json é node-link`: tem `nodes`, `links`; existe nó com `label === '.Post()'` e `source_file` terminando em `Controllers.cs`; existe nó `sendReceive()`
    - `cada nó de boundaries com file aponta para source_file existente no grafo` (mesma string)
    - `sem caminho absoluto`: nenhum valor string do `graph.json` casa `/^[A-Za-z]:[\\/]|^\//`
  - **VALIDATE**: `node --test cli/test/index/fixtures.test.mjs cli/test/repo-hygiene.test.mjs`

---

## Phase 3: User Story 1 — Grafo mesclado (P1) 🎯 MVP

**Goal**: ADR 0001 implementado e provado. **Independent Test**: T010 + T011.

- [x] T009 [US1] Merge de boundaries por adapter
  - **Depende de**: T004, T007, T008
  - **FILES**: criar `cli/src/index/merge.mjs`, `cli/test/index/merge.test.mjs`
  - **Exporta**: `mergeBoundaries(list: Boundaries[]) → Boundaries` (sem `lang`, com `adapters`, ordenação data-model §1); `joinRoutes(b) → { pairs: [{route, servers[], clients[]}], orphans: { servers[], clients[] } }`
  - **DO_NOT_CHANGE**: `schema.mjs` exports
  - **ACCEPT**:
    - `merge das fixtures`: `mergeBoundaries([dotnet, ts])` → `adapters` deepEqual `['dotnet','ts']`; contém nó `http:POST /api/receive` uma vez; `validateBoundaries(...).ok`
    - `joinRoutes`: par `POST /api/receive` com 1 server (`cs:Acme.Receive.Controllers.ReceiveController.Post`) e 2 clients; par `GET /api/files/{}` com 1+1; `orphans.servers` contém `http:GET /api/health`
    - `determinístico`: `JSON.stringify(merge([a,b])) === JSON.stringify(merge([b,a]))`
    - `generatedAt = maior dos adapters`; aresta duplicada (mesmo kind/from/to) aparece 1×
  - **VALIDATE**: `node --test cli/test/index/merge.test.mjs`

- [x] T010 [US1] Construção do grafo mesclado (ADR 0001)
  - **Depende de**: T009
  - **FILES**: criar `cli/src/index/graph-merge.mjs`, `cli/test/index/graph-merge.test.mjs`
  - **Exporta**: `qualifyMethodLabels(graph) → graph` (cópia); `resolveNode(graph, bNode) → nodeId|null`; `buildMergedGraph({ graph, boundaries, sourceGraph, sourceBuiltAt, boundariesSha1 }) → { merged, stats: { addedNodes, addedLinks, unresolved } }` — **pura**, nunca muta `graph`
  - **DO_NOT_CHANGE**: tabela de mapeamento de data-model §2; ADR 0001
  - **ACCEPT**:
    - `não muta o original`: `structuredClone(graph)` antes; depois deepEqual
    - `labels qualificados`: no `merged`, o nó antes `.Post()` de `Controllers.cs` tem `label === 'ReceiveController.Post()'`; `.ProcessFile()` da interface vira `IFileProcessor.ProcessFile()` e o da classe `FileProcessor.ProcessFile()` (labels únicos)
    - `rota injetada`: existe nó `id:'http_post_api_receive'`, `label:'POST /api/receive'`, `_origin:'deviakit'`; link `sendReceive() → rota` com `relation:'calls', context:'http_calls'`; link `rota → ReceiveController.Post()` com `context:'http_served_by'`
    - `DI`: link `IFileProcessor → FileProcessor` `relation:'implements', context:'di_binds'`; link `IFileProcessor.ProcessFile() → FileProcessor.ProcessFile()` `relation:'calls', context:'di_binds'`
    - `mensageria`: `FileProcessor.ProcessFile() → msg_file_converted` (`publishes`) e `msg_file_converted → ConvertedHandler.Handle()` (`consumes`)
    - `confiança`: link do `uploadAll` tem `confidence:'INFERRED', confidence_score:0.7, deviakit_confidence:'template'`
    - `sem graph.json`: `graph:null` → `merged.nodes` só com nós `_origin:'deviakit'`, `merged.deviakit.sourceGraph === null`
    - `símbolo fora do grafo`: boundary com `file:'Acme.Receive/Nope.cs'` → nó `deviakit_*` novo e `stats.unresolved === 1`
    - `determinístico`: duas chamadas → `JSON.stringify` igual
  - **VALIDATE**: `node --test cli/test/index/graph-merge.test.mjs`

- [x] T011 [US1] Teste de contrato com o graphify real + saídas gravadas
  - **Depende de**: T005, T010
  - **FILES**: criar `cli/test/index/graphify-contract.test.mjs`, `cli/test/fixtures/fronteiras/graphify/{path-client-handler.txt, affected-post.txt, path-post-handler.txt, affected-processfile.txt}` (saídas reais de 0.9.65 sobre o mesclado da fixture, gravadas por quem implementa)
  - **DO_NOT_CHANGE**: `cli/test/fixtures/fronteiras/graph.json`
  - **ACCEPT** (todo o arquivo `skip` se `graphifyVersion()` falhar; motivo `graphify ausente`):
    - `aceite ADR: path cliente→handler`: mesclado gravado em tmp; `graphify path "sendReceive()" "ReceiveController.Post()" --graph tmp` → `parsePath` `status:'ok'`, 2 hops, `hops[0].to === 'POST /api/receive'`
    - `aceite ADR: affected handler`: `graphify affected "ReceiveController.Post()" --graph tmp --depth 2` → `nodes` contém `sendReceive()` e `uploadAll()`
    - `aceite ADR: original intocado`: sha1 de `cli/test/fixtures/fronteiras/graph.json` igual antes/depois
    - `cadeia DI + mensageria`: `path "ReceiveController.Post()" "ConvertedHandler.Handle()"` → hops incluem `FileProcessor.ProcessFile()` e `msg FileConverted`
    - `saídas gravadas = reais`: para cada `.txt` gravado, a saída real normalizada (CRLF→LF, trim) é igual
    - `versão`: `graphify --version` contém `0.9.65`; se diferente → falha com mensagem "atualize pin e fixtures gravadas (ADR 0001 item 7)"
  - **VALIDATE**: `node --test cli/test/index/graphify-contract.test.mjs`

- [x] T012 [US1] Descoberta/execução de adapters + cache incremental
  - **Depende de**: T004, T006
  - **FILES**: criar `cli/src/index/adapters.mjs`, `cli/src/index/cache.mjs`, `cli/test/index/adapters.test.mjs`, `cli/test/fixtures/fake-adapters/fake/{adapter.json, fake-adapter.mjs}`
  - **Exporta**: `discoverAdapters(adaptersDir) → Descriptor[]`; `detectAdapters(root, descriptors) → Descriptor[]`; `runAdapter({ descriptor, root, config, out, runner, timeoutMs, kitHome }) → { status, warnings[], doc? }` (substitui `${ADAPTER_DIR}`/`${ARTIFACTS}`, acrescenta `--root --config --out`, valida a saída); `fingerprint(root, inputs, exclude) → sha1`; `readCache(root)`, `writeCache(root, cache)`
  - **DO_NOT_CHANGE**: contrato `contracts/adapter.md`; `cli/src/lib/exec.mjs` (`createRunner` é reutilizado, não alterado)
  - **ACCEPT**:
    - `descobre por adapter.json`: dir com `fake/adapter.json` → 1 descriptor `lang:'fake'`; dir sem descritor válido (JSON quebrado) → ignorado com aviso
    - `detect`: root com `x.fake` e `detect:['*.fake']` → aplicável; root vazio → nenhum
    - `run real com fake-adapter`: `fake-adapter.mjs` (node, stdlib) escreve um boundaries válido em `--out`; `runAdapter` → `status:'ok'`, `doc.lang==='fake'`
    - `saída inválida`: fake com env `FAKE_INVALID=1` → `status:'failed'`, aviso contém `edges[0].kind`
    - `exit 3`: fake com `FAKE_EXIT=3` → `status:'failed'`, aviso = stderr do adapter
    - `requires ausente`: `requires.cmd:'nao-existe-xyz'` → `status:'skipped'`, aviso cita o comando
    - `fingerprint estável e sensível`: 2 chamadas iguais → mesmo sha1; `touch` com novo mtime em input → muda; arquivo em `exclude` → não muda
  - **VALIDATE**: `node --test cli/test/index/adapters.test.mjs`

- [x] T013 [US1] Comando `deviakit index`
  - **Depende de**: T009, T010, T012
  - **FILES**: criar `cli/src/index.mjs`, `cli/test/index/index.test.mjs`; editar `cli/bin/deviakit.mjs` (**só** acrescentar `'index'` em `COMMANDS`)
  - **Exporta**: `main(args)`, `runIndex({ root, kitRoot, home, runner, now, force }) → IndexReport` (contracts/cli.md)
  - **DO_NOT_CHANGE**: forma de despacho do `deviakit.mjs` (`import ../src/${cmd}.mjs` + `main(rest)`); nunca escrever em `graphify-out/`
  - **ACCEPT** (adapters = `cli/test/fixtures/fake-adapters/`, via parâmetro `adaptersDir` de teste; graph = cópia de `fronteiras/graph.json` em `<tmp>/graphify-out/`):
    - `gera os 3 arquivos`: `.deviakit/state/boundaries.fake.json`, `.deviakit/boundaries.json`, `.deviakit/graph.merged.json` existem e validam; `graphify-out/graph.json` byte-idêntico
    - `idempotente e incremental`: 2ª execução sem mudança → todos os adapters `status:'cached'`, `merged.written:false`, mtimes dos 3 arquivos iguais, duração < 2000 ms
    - `--force` reexecuta (`status:'ok'`)
    - `graph.json ausente`: merged gerado com `sourceGraph:null` e aviso contendo `graphify update`
    - `sem adapter aplicável`: exit 0, saída `nenhum adapter aplicável`
    - `--json`: stdout é JSON parseável com `adapters[0].lang === 'fake'`
    - `CLI`: `node cli/bin/deviakit.mjs index --root <tmp vazio>` sai 0
  - **VALIDATE**: `node --test cli/test/index/index.test.mjs cli/test/exec.test.mjs`

**Checkpoint**: grafo mesclado gerado e atravessável (T011 com graphify).

---

## Phase 4: User Story 2 — Adapter .NET (P1)

- [x] T014 [US2] Projeto do adapter .NET (esqueleto, I/O, modelo)
  - **FILES**: criar `adapters/dotnet/adapter.json` (data-model §3), `adapters/dotnet/src/Deviakit.Boundaries.Dotnet/Deviakit.Boundaries.Dotnet.csproj`, `.../Program.cs` (args `--root --config --out`, `MSBuildLocator.RegisterDefaults()`, abre solução/projetos, `syncedPaths` → `UseArtifactsOutput`/`ArtifactsPath` temp, exit 3 sem `project.assets.json`, escrita atômica), `.../Model.cs` (records de nó/aresta + serialização ordenada camelCase), `adapters/dotnet/test/boundaries.test.mjs`; editar `.gitignore` (**só** acrescentar `adapters/dotnet/**/bin/`, `adapters/dotnet/**/obj/`, `adapters/ts/node_modules/`)
  - **Versões**: `net8.0`, `RollForward Major`, `Microsoft.Build.Locator 1.11.2`, `Microsoft.CodeAnalysis.Workspaces.MSBuild 5.6.0`, `Microsoft.CodeAnalysis.CSharp.Workspaces 5.6.0` (research D7). `Microsoft.Build*` transitivos com `ExcludeAssets="runtime"` se o build avisar.
  - **DO_NOT_CHANGE**: `contracts/adapter.md`; esquema `boundaries`
  - **ACCEPT** (`boundaries.test.mjs`; `skip` sem dotnet; `before`: copia `adapters/dotnet/test/fixtures/` para tmp e roda `dotnet restore` nela):
    - `build sem warning`: `dotnet build adapters/dotnet/src/Deviakit.Boundaries.Dotnet -c Release --artifacts-path <tmp2>` sai 0 e stdout sem `warning MSB`
    - `saída válida`: rodar com `--root <tmp> --config adapters/dotnet/test/fixtures/adapter-config.json --out <tmp>/o.json` → exit 0; `validateBoundaries` ok; `lang === 'dotnet'`; nós de tipo `cs:Acme.Receive.Services.FileProcessor` com `file:'Acme.Receive/Services.cs'` e `line` = linha de `class FileProcessor` (calculada no teste)
    - `sem restore`: cópia sem `obj/` → exit 3, stderr contém `dotnet restore`
    - `determinístico`: 2 execuções → JSON igual ignorando `generatedAt`
  - **VALIDATE**: `dotnet build adapters/dotnet/src/Deviakit.Boundaries.Dotnet -c Release` e `node --test adapters/dotnet/test/boundaries.test.mjs`

- [x] T015 [US2] Extrator de DI
  - **Depende de**: T014
  - **FILES**: criar `adapters/dotnet/src/Deviakit.Boundaries.Dotnet/DiExtractor.cs`; editar `Program.cs` (só registrar o extrator), `adapters/dotnet/test/boundaries.test.mjs` (casos)
  - **DO_NOT_CHANGE**: `Model.cs` (formato), I/O do `Program.cs`
  - **ACCEPT** (sobre a fixture):
    - `di_binds IFileProcessor`: aresta `cs:Acme.Receive.Services.IFileProcessor → cs:Acme.Receive.Services.FileProcessor`, `meta.lifetime:'Scoped'`, `meta.registration:'AddScoped'`, `meta.at === 'Acme.Receive/Program.cs:<linha do AddScoped>'`
    - `di_binds membro`: `cs:...IFileProcessor.ProcessFile → cs:...FileProcessor.ProcessFile`, `meta.member:true`
    - `genérico fechado`: `IAcmeHandler<FileConverted> → ConvertedHandler` `Transient` (id do from = `cs:Acme.Receive.Messaging.IAcmeHandler<Acme.Receive.Messaging.FileConverted>`)
    - `hosted`: `cs:Microsoft.Extensions.Hosting.IHostedService → cs:Acme.Receive.Services.WorkerJob`, `lifetime:'Singleton'`, `meta.hosted:true`
    - `Singleton IAcmeBus → InMemoryBus`; total de `di_binds` de tipo = 4
  - **VALIDATE**: `node --test adapters/dotnet/test/boundaries.test.mjs`

- [x] T016 [US2] Extrator HTTP (controllers + minimal API + DTO)
  - **Depende de**: T015 (mesmo test file) e T007 (regras de rota espelhadas em C#)
  - **FILES**: criar `adapters/dotnet/src/Deviakit.Boundaries.Dotnet/HttpExtractor.cs`; editar `Program.cs` (registro), `adapters/dotnet/test/boundaries.test.mjs`
  - **DO_NOT_CHANGE**: normalização D12 (o teste compara com `normalizeRoute` do núcleo)
  - **ACCEPT**:
    - `controller com [controller]`: `http_serves cs:Acme.Receive.Controllers.ReceiveController.Post → http:POST /api/receive`, `meta.request:'Acme.Receive.Controllers.ReceiveRequest'`
    - `parâmetro de rota`: `FilesController.Get → http:GET /api/files/{}`
    - `minimal API`: lambda de `MapGet("/api/health")` → nó `kind:'method'` id começando com `cs:Acme.Receive/Program.cs#lambda@` e aresta para `http:GET /api/health`
    - `ids de rota = núcleo`: para cada nó `route`, `routeId(n.method, n.path) === n.id` usando `cli/src/index/routes.mjs`
  - **VALIDATE**: `node --test adapters/dotnet/test/boundaries.test.mjs`

- [x] T017 [US2] Extratores de mensageria e config + snapshot final
  - **Depende de**: T016, T008
  - **FILES**: criar `adapters/dotnet/src/Deviakit.Boundaries.Dotnet/MessagingExtractor.cs`, `.../ConfigExtractor.cs`; editar `Program.cs` (registro), `adapters/dotnet/test/boundaries.test.mjs`; editar `cli/test/fixtures/fronteiras/boundaries.dotnet.json` **só se** a diferença for de campo não previsto em T008 (justificar no relatório)
  - **DO_NOT_CHANGE**: research D11 (semântica dos padrões)
  - **ACCEPT**:
    - `publishes`: `cs:Acme.Receive.Services.FileProcessor.ProcessFile → msg:FileConverted`, `meta.pattern:'IAcmeBus.Publish*'`
    - `consumes`: `msg:FileConverted → cs:Acme.Receive.Messaging.ConvertedHandler.Handle`
    - `sem padrão no config`: `--config` com `messagePatterns: []` → nenhuma aresta `publishes/consumes` (fixture não usa MassTransit/Channel)
    - `reads_config`: `cs:Acme.Receive.Services.ConverterOptions → cfg:Converter`
    - `snapshot`: saída com raiz = cópia de `adapters/dotnet/test/fixtures/` ignorando `generatedAt`/`commit` deepEqual `cli/test/fixtures/fronteiras/boundaries.dotnet.json`
  - **VALIDATE**: `node --test adapters/dotnet/test/boundaries.test.mjs cli/test/index/fixtures.test.mjs`

---

## Phase 5: User Story 3 — Adapter TS (P1)

- [x] T018 [US3] Adapter TS: pacote, entrada e `fetch`
  - **Depende de**: T003, T004, T007
  - **FILES**: criar `adapters/ts/package.json` (`"ts-morph": "28.0.0"` exato, `type: module`, `private`), `adapters/ts/package-lock.json` (gerado por `npm install --prefix adapters/ts`), `adapters/ts/adapter.json`, `adapters/ts/bin/boundaries-ts.mjs`, `adapters/ts/src/extract.mjs`, `adapters/ts/test/boundaries.test.mjs`
  - **Exporta** (`extract.mjs`): `extractBoundaries({ root, config }) → Boundaries`; importa `normalizeRoute`/`routeId` de `../../../cli/src/index/routes.mjs` (mesma regra do núcleo, sem cópia)
  - **DO_NOT_CHANGE**: `contracts/adapter.md`; `routes.mjs`; raiz `package.json` (sem deps)
  - **ACCEPT** (`skip` sem `adapters/ts/node_modules/ts-morph`):
    - `fetch literal`: aresta `ts:acme-web/src/api/receive.ts#sendReceive → http:POST /api/receive`, `meta.confidence:'exact'`, `meta.client:'fetch'`, `meta.at:'acme-web/src/api/receive.ts:<linha>'`
    - `fetch template`: `getFile → http:GET /api/files/{}`, `template`
    - `não resolvido`: `dynamicCall` não gera aresta; `stats.unresolved === 1`
    - `bin`: `node adapters/ts/bin/boundaries-ts.mjs --root adapters/ts/test/fixtures --config <tmp cfg> --out <tmp>/o.json` sai 0 e `validateBoundaries` ok
  - **VALIDATE**: `npm ci --prefix adapters/ts` e `node --test adapters/ts/test/boundaries.test.mjs`

- [x] T019 [US3] Adapter TS: axios/clientes configurados, snapshot e CI
  - **Depende de**: T018, T008
  - **FILES**: editar `adapters/ts/src/extract.mjs`, `adapters/ts/test/boundaries.test.mjs`, `.github/workflows/ci.yml` (**só** acrescentar, antes de "Testes", o passo `- name: Deps do adapter TS` / `run: npm ci --prefix adapters/ts`)
  - **DO_NOT_CHANGE**: demais passos/pins do CI; job gitleaks
  - **ACCEPT**:
    - `axios.post com prefixo`: `uploadAll → http:POST /api/receive`, `template`, `client:'axios'`
    - `httpClients configurável`: config `{httpClients:['api.*']}` + arquivo temp com `api.get('/api/x')` → aresta `GET /api/x`; com `httpClients:['fetch']` o `axios.post` some
    - `snapshot`: saída sobre `adapters/ts/test/fixtures` ignorando `generatedAt`/`commit` deepEqual `cli/test/fixtures/fronteiras/boundaries.ts.json`
    - `ci.yml`: contém `npm ci --prefix adapters/ts` antes de `npm test` (teste lê o YAML como texto)
  - **VALIDATE**: `node --test adapters/ts/test/boundaries.test.mjs cli/test/index/fixtures.test.mjs`

---

## Phase 6: User Story 4 — Consultas (P2)

- [x] T020 [P] [US4] `resolveQuery` + `deviakit route` + `deviakit impl`
  - **Depende de**: T009
  - **FILES**: criar `cli/src/query/resolve.mjs`, `cli/src/route.mjs`, `cli/src/impl.mjs`, `cli/test/query/route-impl.test.mjs`, `cli/test/query/resolve.test.mjs`
  - **Exporta**: `resolveQuery(merged, q) → { status:'ok'|'none'|'ambiguous', label?, id?, candidates? }` (aceita `ReceiveController.Post`, `ReceiveController.Post()`, nome simples único, id `cs:...`, caminho de arquivo); `main(args)` em `route.mjs`/`impl.mjs`
  - **DO_NOT_CHANGE**: contracts/cli.md (formato); `merge.mjs` exports
  - **ACCEPT** (`.deviakit/boundaries.json` = merge das fixtures em tmp):
    - `aceite §8.1 route`: `route POST /api/receive` → exit 0; stdout contém `ReceiveController.Post`, `DTO: ReceiveRequest`, `clientes (2)`, `sendReceive`, `uploadAll`; `uploadAll` marcado `template`; ≤ 25 linhas
    - `route --json`: `servers.length===1`, `clients.length===2`, `servers[0].request === 'Acme.Receive.Controllers.ReceiveRequest'`
    - `route normaliza`: `route get /api/files/{id}` → casa `GET /api/files/{}`; `route GET /nada` → exit 1 `rota não encontrada`
    - `aceite §8.1 impl`: `impl IFileProcessor` → contém `FileProcessor`, `Scoped`, `Acme.Receive/Program.cs:<linha do AddScoped>`
    - `impl ambíguo`: boundaries com `cs:A.IX` e `cs:B.IX` → `impl IX` exit 2 listando os 2
    - `resolve`: no mesclado da fixture `resolveQuery(m,'ReceiveController.Post')` → `label:'ReceiveController.Post()'`; `resolveQuery(m,'ProcessFile')` → `ambiguous` com 2 candidatos; `'Nada'` → `none`
    - `sem índice`: sem `.deviakit/boundaries.json` → exit 1 `rode deviakit index`
  - **VALIDATE**: `node --test cli/test/query/route-impl.test.mjs cli/test/query/resolve.test.mjs`

- [x] T021 [US4] `deviakit flow`
  - **Depende de**: T005, T010, T020
  - **FILES**: criar `cli/src/flow.mjs`, `cli/test/query/flow.test.mjs`
  - **Exporta**: `main(args)`, `runFlow({ root, from, to, run }) → { status, hops }` (anota `kind`/`lifetime`/`confidence` de cada salto pelo `boundaries.json`, não pelo texto do graphify)
  - **DO_NOT_CHANGE**: `lib/graphify.mjs` exports
  - **ACCEPT** (run falso devolvendo `cli/test/fixtures/fronteiras/graphify/path-post-handler.txt`):
    - `aceite §8.1 flow`: `runFlow({from:'ReceiveController.Post', to:'ConvertedHandler.Handle'})` → `status:'ok'`; `hops` com ≥ 1 `kind:'di_binds'`, 1 `publishes`, 1 `consumes`; o `run` recebeu `['path','ReceiveController.Post()','ConvertedHandler.Handle()','--graph', <root>/.deviakit/graph.merged.json]`
    - `saída humana` ≤ 25 linhas, contém `di_binds (Scoped)`
    - `ambíguo`: `flow ProcessFile X` → exit 2 com candidatos, `run` não chamado
    - `sem caminho`: run devolve `path-none.txt` → exit 1 `sem caminho dirigido`
    - `graphify ausente`: run `{notFound:true}` → exit 1 `graphify ausente`
    - `sem destino`: `flow ReceiveController.Post` → expansão por leitura do mesclado até o 1º nó de fronteira; contém `msg FileConverted`; `run` não chamado
    - `real` (skip sem graphify): mesmo aceite com `defaultRun` sobre o mesclado da fixture
  - **VALIDATE**: `node --test cli/test/query/flow.test.mjs`

- [x] T022 [P] [US4] Impact brief (lib compartilhada) + `deviakit impact`
  - **Depende de**: T005, T010; Fase 3 T022 (`hooks/lib/lessons.mjs`) e Fase 4 T005 (`fmtAge` em `hooks/lib/session-brief.mjs`) — importar, não reimplementar
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/impact-brief.mjs`, `plugins/deviakit-core/hooks/lib/impact-brief.test.mjs`, `cli/src/impact.mjs`, `cli/test/query/impact.test.mjs`
  - **Exporta**: `buildImpactBrief({ root, target, run, budgetMs, now }) → Brief` (data-model §7); `formatImpactBrief(brief) → string`; `impactKey(root, file)`. `impact.mjs`: `main(args)` usando as mesmas funções
  - **DO_NOT_CHANGE**: formato §7.4; `lib/graphify.mjs` exports
  - **ACCEPT** (run falso devolvendo `affected-processfile.txt`):
    - `brief de Services.cs`: `buildImpactBrief({target:'Acme.Receive/Services.cs'})` → `callers.shown` contém `ReceiveController.Post`; `boundaries` contém `DI IFileProcessor->FileProcessor (Scoped)` e `publica: FileConverted`
    - `formato`: `formatImpactBrief` → 1ª linha começa com `IMPACT Services.cs`; ≤ 12 linhas; nenhuma linha contém `{` de corpo de código
    - `fonte ausente some`: sem `testmap.json` → nenhuma linha `testes:`; sem `lessons.md` → nenhuma `invariantes/lições:`
    - `lições`: `.deviakit/lessons.md` no formato da Fase 3 (`## 2026-11-12 · premissa-errada · path sempre absoluto` + bullet `aplicada em: teste Services.cs`, mais uma entrada que não cita o arquivo e uma dentro de comentário HTML) → `brief.lessons` = `['2026-11-12 premissa-errada — path sempre absoluto']` e linha `invariantes/lições:` com esse texto (via `parseLessonEntries` + `lessonsMentioning` + `formatLesson`)
    - `idade com fmtAge`: `graphAge`/`boundariesAge` saem de `fmtAge` (mesma função do H6); mtime de 2 h → `2h`
    - `testmap não é lido nesta fase`: com `.deviakit/testmap.json` presente, `brief.tests === null` e nenhuma linha `testes:` (a linha nasce na Fase 7 T018; o formato do testmap é dela)
    - `desatualizado`: mtime de `Services.cs` > mtime do `graph.merged.json` → 1ª linha contém `(desatualizado)`
    - `fallback`: sem mesclado, com `graphify-out/graph.json` → `run` recebe `--graph <root>/graphify-out/graph.json`
    - `orçamento`: run que demora 2 s com `budgetMs:300` → resolve em < 800 ms sem linha `chamadores`
    - `CLI`: `impact Acme.Receive/Services.cs` exit 0, saída = `formatImpactBrief` do mesmo brief (mesma função)
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/impact-brief.test.mjs cli/test/query/impact.test.mjs`

- [x] T023 [US4] Registrar comandos + reservar `tests-for` + aceites ponta a ponta
  - **Depende de**: T013, T020, T021, T022
  - **FILES**: editar `cli/bin/deviakit.mjs` (**só** acrescentar `'route','impl','flow','impact'` em `COMMANDS` e `const RESERVED = { 'tests-for': 'Fase 7' }` tratado antes do erro de comando desconhecido); criar `cli/test/query/acceptance.test.mjs`
  - **DO_NOT_CHANGE**: despacho dinâmico; mensagem/exit 2 de comando desconhecido; a Fase 7 (T012) removerá `tests-for` de `RESERVED` ao adicioná-lo a `COMMANDS` **e removerá o caso `tests-for reservado` de `acceptance.test.mjs`** (o caso só vale até lá)
  - **ACCEPT** (via `node cli/bin/deviakit.mjs`, cwd = tmp com fixtures indexadas):
    - `tests-for reservado`: `deviakit tests-for x` → exit 2, stderr contém `Fase 7`
    - `route/impl ponta a ponta`: mesmos aceites de T020 pela CLI
    - `flow ponta a ponta` (skip sem graphify): `flow ReceiveController.Post ConvertedHandler.Handle` exit 0, contém `di_binds` e `publishes`
    - `index sem mudança < 2 s` pela CLI (2ª execução)
  - **VALIDATE**: `node --test cli/test/query/acceptance.test.mjs`

---

## Phase 7: User Story 5 — H8 impact-brief (P2)

- [x] T024 [US5] Hook H8 `impact-brief`
  - **Depende de**: T006, T022; Fase 3 T002 (`validSessionId`, `kitHome(...)/state`)
  - **FILES**: criar `plugins/deviakit-core/hooks/impact-brief.mjs`, `plugins/deviakit-core/hooks/impact-brief.test.mjs`, `plugins/deviakit-core/hooks/fixtures/impact-brief/{edit-services.json, edit-other.json, invalid.txt}`; editar `plugins/deviakit-core/hooks/hooks.json` (**só** +1 entrada, contracts/h8-hook.md), `cli/test/plugin-manifest.test.mjs` (**só** acrescentar `'Edit|MultiEdit': node('impact-brief')` ao mapa esperado)
  - **DO_NOT_CHANGE**: `runtime.mjs` (`runHook` e o protocolo de saída); entradas existentes de `hooks.json` (inclusão: Fases 2–4 já acrescentaram H12, H9/H10/H11, H6/H7); arquivos `<sid>.changed` e `<sid>.verify.json` (Fase 3)
  - **ACCEPT** (processo real `node impact-brief.mjs` com payload no stdin, `DEVIAKIT_HOME=<tmp>`, `cwd` do payload = tmp com fixture indexada, `DEVIAKIT_GRAPHIFY` apontando para executável inexistente quando o teste é de fail-open; para chamadores usar a injeção de `run` do handler exportado):
    - `1ª edição nega com resumo` (aceite §7.1): handler com `edit-services.json` → `{decision:'deny'}`, `reason` contém `ReceiveController.Post` e termina com `a próxima tentativa de edição deste arquivo passa.`
    - `2ª edição passa`: mesma sessão, mesmo arquivo → `undefined` (sem saída do processo)
    - `outra sessão nega de novo`: `session_id` diferente → `deny`
    - `sem impacto libera`: arquivo sem chamadores nem fronteira → sem saída; e não nega depois
    - `modo additionalContext`: config do projeto `{"impactBrief":{"mode":"additionalContext"}}` → stdout JSON com `hookSpecificOutput.additionalContext` contendo `IMPACT` e **sem** `permissionDecision`
    - `desligado`: `enabled:false` → sem saída
    - `fail-open`: stdin `invalid.txt` → exit 0, sem stdout, `hooks.log` com `impact-brief` e `error`; graphify ausente → ainda nega só se houver fronteira (via boundaries), senão libera; sem `.deviakit/` → sem saída
    - `session id hostil`: `session_id:'../../x'` → `validSessionId` falso: libera (sem `deny`), linha `error` no `hooks.log` e nenhum arquivo criado fora de `<DEVIAKIT_HOME>/.claude/deviakit/state/`
    - `não toca o estado da Fase 3`: `<sid>.changed` e `<sid>.verify.json` pré-existentes ficam byte-idênticos; o H8 grava só `<sid>.impact.json` (`{version:1, seen:[...]}`)
    - `lição nova invalida o cache`: `impact-cache.json` válido + `lessons.md` com mtime posterior ao `lessonsMtimeMs` gravado → brief recalculado (a lição aparece)
    - `latência`: 20 execuções sem `.deviakit/` → p95 ≤ p95 de `node -e 0` + 150 ms (mesmo método de `docs/components/hooks.md`); com índice e run falso instantâneo → p95 ≤ 1500 ms
    - `hooks.json`: `plugin-manifest.test.mjs` passa com o novo matcher
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/impact-brief.test.mjs cli/test/plugin-manifest.test.mjs`

- [x] T025 [P] [US5] Skill S3 `impact-analysis` + comandos `/dk-flow` e `/dk-impact`
  - **Depende de**: T023 (nomes de comando)
  - **FILES**: criar `plugins/deviakit-core/skills/impact-analysis/SKILL.md`, `plugins/deviakit-core/commands/dk-flow.md`, `plugins/deviakit-core/commands/dk-impact.md`, `cli/test/commands-fase5.test.mjs`
  - **Conteúdo**: SKILL.md com frontmatter `name: impact-analysis` e `description` de gatilho ("antes de mudar assinatura, contrato, comportamento público ou código com muitos chamadores"); corpo ≤ 200 linhas com o roteiro §7.3 S3 (contrato → chamadores via Serena + `deviakit impact` → fronteiras via `deviakit route/impl/flow` → testes → invariantes/lições → riscos) e template de saída ≤ 25 linhas. Comandos: frontmatter `description` + `argument-hint`; corpo roda `deviakit flow $ARGUMENTS` / `deviakit impact $ARGUMENTS` (shim da Fase 4; fallback `node "<kitRoot>/cli/bin/deviakit.mjs"` documentado na própria página) e repassa a saída sem reinterpretar
  - **DO_NOT_CHANGE**: skills migradas; `cli/test/skills.test.mjs` (deve passar sem edição)
  - **ACCEPT** (`commands-fase5.test.mjs`):
    - `skill S3`: frontmatter `name === 'impact-analysis'`; corpo ≤ 200 linhas; contém `deviakit impact`, `deviakit flow`, `find_referencing_symbols`
    - `comandos finos`: `dk-flow.md` contém `deviakit flow $ARGUMENTS`; `dk-impact.md` contém `deviakit impact $ARGUMENTS`; cada um ≤ 20 linhas
    - `higiene`: S3, `dk-flow.md` e `dk-impact.md` não casam `PRIVATE` nem termos de `loadDenylist()` (importados de `cli/test/helpers/privacy.mjs`, Fase 3 T015); `skills.test.mjs` só cobre as skills da lista dele, então a higiene destes 3 arquivos é verificada aqui
    - `skills.test.mjs` continua verde
  - **VALIDATE**: `node --test cli/test/commands-fase5.test.mjs cli/test/skills.test.mjs`

---

## Phase 8: User Story 6 — Empacotamento (P3)

- [x] T026 [P] [US6] Documentação de componentes
  - **Depende de**: T024 (latência medida)
  - **FILES**: criar `docs/components/boundaries.md` (index/adapters/consultas/H8: comandos, arquivos gerados, modo `denyOnce` e por quê — research D1 com a citação da doc —, latências medidas, limitações); editar `docs/components/hooks.md` (**só** +1 linha na tabela para H8 e 1 parágrafo do modo), `README.md` (**só** 1 linha na lista de comandos: `index`, `flow`, `impact`, `impl`, `route`); criar `cli/test/docs-fase5.test.mjs`
  - **DO_NOT_CHANGE**: demais linhas de `hooks.md`/`README.md`
  - **ACCEPT**: `boundaries.md` contém `deviakit index`, `graph.merged.json`, `denyOnce`, `0.9.65`, `docs/decisions/0001-graphify-merged-graph.md`; `hooks.md` contém `impact-brief`; ADR 0001 contém `## Decisão` e `## Aceite`; ADR 0002 contém `Gatilho para reabrir`; `repo-hygiene.test.mjs` verde
  - **VALIDATE**: `node --test cli/test/docs-fase5.test.mjs cli/test/repo-hygiene.test.mjs`

- [x] T027 [US6] Plugins `deviakit-dotnet` e `deviakit-ts` no marketplace
  - **Depende de**: T024 (mesmo `plugin-manifest.test.mjs`)
  - **FILES**: criar `plugins/deviakit-dotnet/.claude-plugin/plugin.json`, `plugins/deviakit-ts/.claude-plugin/plugin.json` (mesmos campos do core: `name`, `version: "0.1.0"`, `description` pt-BR, `author: { "name": "DevIAKit contributors" }`, `license: "MIT"`); editar `.claude-plugin/marketplace.json` (**só** +2 entradas `{ name, source: "./plugins/<nome>", description }`), `cli/test/plugin-manifest.test.mjs` (**só** acrescentar teste)
  - **DO_NOT_CHANGE**: entrada `deviakit-core`; ids do manifest `deviakit-dotnet@deviakit` / `deviakit-ts@deviakit`
  - **ACCEPT**:
    - `marketplace lista os 3 plugins`: nomes ⊇ `['deviakit-core','deviakit-dotnet','deviakit-ts']` (inclusão, não igualdade: a Fase 6 T014 acrescenta `deviakit-db`); cada `source` tem `.claude-plugin/plugin.json` com `name` igual, `version` semver, `license:'MIT'`
    - `manifest coerente`: todo `plugins[].id` `*@deviakit` de `deviakit.manifest.json` exceto `deviakit-db` tem pasta em `plugins/`
    - se `claude` existir: `claude plugin validate plugins/deviakit-dotnet` e `.../deviakit-ts` saem 0 (skip sem `claude`)
  - **VALIDATE**: `node --test cli/test/plugin-manifest.test.mjs cli/test/manifest.test.mjs`

- [x] T028 [US6] Passo 70 do `deviakit init` (`index`)
  - **Depende de**: T013; Fase 4 (`cli/src/init/registry.mjs`)
  - **FILES**: criar `cli/src/init/steps/index.mjs`, `cli/test/init/index-step.test.mjs`
  - **Exporta**: `id = 'index'`, `order = 70`, `run(ctx) → Outcome[]` (contrato da Fase 4: `specs/004-fase-4-contexto-sessao/contracts/init-steps.md`), chamando `runIndex` de `cli/src/index.mjs`
  - **DO_NOT_CHANGE**: nenhum arquivo da Fase 4 (registro descobre o arquivo sozinho); `runIndex`
  - **ACCEPT**:
    - `sem adapter`: `ctx.stacks = ['python']` → `[{level:'ok', action:'index', detail: contém 'sem adapter'}]`, nada escrito
    - `dry-run`: `ctx.stacks=['dotnet'], flags.dryRun=true` → `level:'warn', detail:'dry-run'`, `.deviakit/` inexistente depois
    - `executa`: `ctx.stacks=['fake']` com `adaptersDir` de teste → `level:'ok'` e `.deviakit/graph.merged.json` existe (mesmo resultado de `runIndex` direto)
    - `adapter falha não derruba`: fake com `FAKE_EXIT=1` → `level:'warn'` (não `fail`)
    - `registro da Fase 4` (skip se `cli/src/init/registry.mjs` ausente): `loadSteps()` inclui `{id:'index', order:70}` entre `gitignore` (60) e `suggest` (80)
  - **VALIDATE**: `node --test cli/test/init/index-step.test.mjs`

- [x] T029 [US6] Conferir o pin do graphify 0.9.65 (**sem editar o manifest**: o pin é da Fase 3 T021)
  - **Depende de**: T011 verde com graphify 0.9.65 na máquina; Fase 3 T021
  - **FILES**: nenhum (só verificação). Se `graphify.pin` ainda não for `0.9.65` (Fase 3 não aplicada), parar e executar a T021 da Fase 3 antes — não duplicar a edição
  - **ACCEPT**: o teste `manifest: graphify fixado` da Fase 3 T021 passa; `graphify-contract.test.mjs` (T011) passa na máquina
  - **VALIDATE**: `node --test cli/test/manifest.test.mjs cli/test/index/graphify-contract.test.mjs`

- [x] T030 [US6] Rodada completa de validação da fase
  - **Depende de**: T001–T029 e T033
  - **FILES**: nenhum novo (só correções pontuais dentro dos FILES das tarefas de origem)
  - **ACCEPT**: `npm test` verde na raiz (com skips justificados listados no relatório); `dotnet build adapters/dotnet/src/Deviakit.Boundaries.Dotnet -c Release` sai 0; `git diff --stat` só toca arquivos listados nas tarefas; `graphify-out/` não aparece no diff
  - **VALIDATE**: `npm ci --prefix adapters/ts && npm test`

- [x] T031 Atualizar a spec de design com as decisões da fase
  - **Depende de**: T030
  - **FILES**: editar `docs/specs/2026-11-17-deviakit-design.md` (**só** §7.1 linha H8, §7.4 fontes, §8.1 integração/ADR itens 2–5, §9 `impactBrief.mode`/`messagePatterns`/`index`, §13 Q2 → resolvido com fonte e data; itens de research "Mudanças na spec de design")
  - **DO_NOT_CHANGE**: seções de outras fases
  - **ACCEPT**: §13 Q2 marcado resolvido citando `code.claude.com/docs/en/hooks` e 2026-11-23; §9 mostra `"mode": "denyOnce"`; `repo-hygiene.test.mjs` verde
  - **VALIDATE**: `node --test cli/test/repo-hygiene.test.mjs`

---

- [x] T033 [P] [US4] Roteamento: linha `deviakit flow` na skill `code-navigation` e no CLAUDE.md do kit
  - **Depende de**: T023 (o comando existe); Fase 2 T005 (cria a skill) e T013 (cria `home/CLAUDE.md` com a tabela `Pergunta | Ferramenta`)
  - **FILES**: editar `plugins/deviakit-core/skills/code-navigation/SKILL.md` (**só** +1 linha na tabela de roteamento e 1 parágrafo curto abaixo dela), `home/CLAUDE.md` (**só** +1 linha na tabela de roteamento), criar `cli/test/routing-fase5.test.mjs`
  - **Linha** (mesma redação nos dois): ``| como A chega em B atravessando HTTP/fila/DI | `deviakit flow <origem> <destino>` (exige `deviakit index`; `/dk-flow`) |``. Parágrafo na skill: `deviakit route|impl|impact` e que DI com 0 ou várias implementações segue sendo Serena `find_implementations`.
  - **DO_NOT_CHANGE**: o resto dos dois arquivos; os testes `skills-content`, `claude-md-budget` e `claude-md-migration` da Fase 2 seguem verdes; a tabela mantém **3 a 6** linhas de dados (Fase 2 D5; a Fase 6 T026 acrescenta ast-grep e Context7 → 6 no total)
  - **ACCEPT** (`routing-fase5.test.mjs`): `skill cita deviakit flow` (SKILL.md casa `/deviakit flow/` e a linha está sob o cabeçalho de roteamento); `CLAUDE.md do kit cita deviakit flow` (mesmo); `tabela entre 3 e 6 linhas` em `home/CLAUDE.md`; `orçamento`: `measureClaudeMd` (Fase 2 T001) de `home/CLAUDE.md` ≤ 120 linhas e 6144 bytes
  - **VALIDATE**: `node --test cli/test/routing-fase5.test.mjs cli/test/skills-content.test.mjs cli/test/claude-md-budget.test.mjs cli/test/claude-md-migration.test.mjs`

---

## Phase 9: User Story 7 — Validação real

- [ ] T032 MANUAL (usuário) — `flow` em projeto real + H8 no dia a dia
  - **Procedimento exato**:
    1. Num projeto real (.NET + front TS, se houver): `graphify update .` e `node "<kit>/cli/bin/deviakit.mjs" index`; anotar duração e avisos (`unresolved`, adapters `skipped/failed`). Rodar `index` de novo e anotar a duração (meta < 2 s).
    2. Escolher **um fluxo que você conhece** ponta a ponta (ex.: endpoint → serviço → fila → handler). Rodar `deviakit flow <origem> <destino>` e conferir cada salto contra o código real. Registrar: saltos corretos / errados / faltando, e arestas `(guess)`.
    3. `deviakit route <método> <path>` de uma rota que o front chama: conferir servidor, clientes e DTO. `deviakit impl <interface>` de uma interface com DI: conferir lifetime e linha.
    4. Trabalhar ≥ 3 sessões com o H8 ligado (default `denyOnce`). Anotar: quantas vezes negou, se o resumo ajudou (sim/não por caso), latência percebida. Se incomodar, testar `"impactBrief": { "mode": "additionalContext" }` em `.deviakit/config.json` e comparar.
    5. Rodar `deviakit metrics --since <início da fase>` e comparar com o baseline: Reads/Greps antes da 1ª edição em tarefas que cruzam fronteira.
    6. Registrar resultado (aceite = passo 2 confere) no dossiê da fase / relatório; achado de erro vira teste com fixture anonimizada (`Acme.*`) antes de corrigir.

---

## Dependências e paralelismo

- Setup/fundação em paralelo: T002, T003, T004, T005, T006, T007 (FILES disjuntos). T008 depois de T002–T004.
- US1: T009 → T010 → T011; T012 em paralelo a T009–T011; T013 depois de T009, T010, T012.
- US2 (T014 → T015 → T016 → T017) e US3 (T018 → T019) em paralelo entre si e com US1 (após T004/T007/T008).
- US4: T020 e T022 em paralelo; T021 depois de T020; T023 por último.
- US5: T024 depois de T022; T025 depois de T023. US6: T026 depois de T024; T027 depois de T024; T028 depois de T013; T029 depois de T011. T033 depois de T023 (em paralelo com T024/T025).
- Arquivos compartilhados e quem os toca: `config.mjs`/`config.schema.json` (T006), `cli/bin/deviakit.mjs` (T013, T023), `hooks.json` (T024), `plugin-manifest.test.mjs` (T024, T027), `marketplace.json` (T027), `code-navigation/SKILL.md` e `home/CLAUDE.md` (T033), `ci.yml` (T019), `.gitignore` (T014), `README.md` e `docs/components/hooks.md` (T026), spec de design (T031).

---

## Converge (2026-12-02)

Conferido (código + teste pelo caminho de produção): FR-001..FR-014 e SC-001..SC-003 (schema, index/cache/<2 s, merge ADR 0001 com original byte-idêntico, route/impl/flow/impact com exit codes e `--json`, adapters .NET/TS incl. `meta.request` e URL não resolvida, H8 denyOnce/additionalContext/fail-open/1× por sessão, S3 + comandos, plugins/marketplace, passo 70, `tests-for` reservado, ADRs, contrato com graphify real com skip). SC-004/SC-005 são manuais (T032). Única lacuna construível:

- [x] T034 [P] [US5] Teste do gate `minCallers` do H8 (hoje só o default 1 é coberto, em `config.test.mjs`)
  - **FILES**: editar `plugins/deviakit-core/hooks/impact-brief.test.mjs` (só acrescentar casos)
  - **DO_NOT_CHANGE**: `impact-brief.mjs` (linhas 84-85: `callers < minCallers && boundaryEdges === 0` → libera), esquema de config, demais testes
  - **ACCEPT**: `minCallers=3 com 1 chamador e 0 fronteira libera sem deny`; `minCallers=3 com 1 chamador e ≥1 aresta de fronteira ainda nega com resumo`; `minCallers=1 (default) com 1 chamador nega` — todos via `.deviakit/config.json` da fixture e o processo/handler real do hook
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/impact-brief.test.mjs`
