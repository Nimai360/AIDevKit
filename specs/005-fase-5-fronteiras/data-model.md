# Data model — Fase 5: Fronteiras

Todos os caminhos dentro dos JSONs são relativos à raiz do projeto e usam `/`.

## 1. Boundaries (`boundaries.<lang>.json` do adapter → `.deviakit/boundaries.json` mesclado)

Esquema publicado em `cli/schema/boundaries.schema.json` (draft-07) e validado em código por
`cli/src/index/schema.mjs` (sem dependência). Os enums do código e do JSON Schema MUST ser
iguais (teste).

```json
{
  "version": 1,
  "generatedAt": "2026-11-23T12:00:00.000Z",
  "commit": "<sha|null>",
  "lang": "dotnet",                       // só no arquivo do adapter; ausente no mesclado
  "adapters": ["dotnet", "ts"],          // só no mesclado
  "nodes": [
    { "id": "cs:Acme.Receive.Services.FileProcessor", "kind": "type",
      "name": "FileProcessor", "file": "Acme.Receive/Services.cs", "line": 12, "lang": "cs" },
    { "id": "cs:Acme.Receive.Controllers.ReceiveController.Post", "kind": "method",
      "name": "Post", "owner": "ReceiveController", "file": "Acme.Receive/Controllers.cs", "line": 15, "lang": "cs" },
    { "id": "ts:src/api/receive.ts#sendReceive", "kind": "method", "name": "sendReceive",
      "file": "src/api/receive.ts", "line": 3, "lang": "ts" },
    { "id": "http:POST /api/receive", "kind": "route", "method": "POST", "path": "/api/receive" },
    { "id": "msg:FileConverted", "kind": "topic", "name": "FileConverted" },
    { "id": "cfg:Converter", "kind": "config", "name": "Converter" }
  ],
  "edges": [
    { "from": "cs:Acme.Receive.Services.IFileProcessor", "to": "cs:Acme.Receive.Services.FileProcessor",
      "kind": "di_binds", "meta": { "lifetime": "Scoped", "at": "Acme.Receive/Program.cs:9", "registration": "AddScoped" } },
    { "from": "cs:Acme.Receive.Services.IFileProcessor.ProcessFile", "to": "cs:Acme.Receive.Services.FileProcessor.ProcessFile",
      "kind": "di_binds", "meta": { "member": true, "lifetime": "Scoped", "at": "Acme.Receive/Program.cs:9" } },
    { "from": "cs:Acme.Receive.Controllers.ReceiveController.Post", "to": "http:POST /api/receive",
      "kind": "http_serves", "meta": { "request": "Acme.Receive.Controllers.ReceiveRequest", "response": null, "at": "Acme.Receive/Controllers.cs:14" } },
    { "from": "ts:src/api/receive.ts#sendReceive", "to": "http:POST /api/receive",
      "kind": "http_calls", "meta": { "confidence": "exact", "at": "src/api/receive.ts:4", "client": "fetch" } },
    { "from": "cs:Acme.Receive.Services.FileProcessor.ProcessFile", "to": "msg:FileConverted",
      "kind": "publishes", "meta": { "pattern": "IAcmeBus.Publish*", "at": "Acme.Receive/Services.cs:20" } },
    { "from": "msg:FileConverted", "to": "cs:Acme.Receive.Messaging.ConvertedHandler.Handle",
      "kind": "consumes", "meta": { "pattern": "IAcmeHandler<*>.Handle" } },
    { "from": "cs:Acme.Receive.Services.ConverterOptions", "to": "cfg:Converter",
      "kind": "reads_config", "meta": { "at": "Acme.Receive/Program.cs:12" } }
  ],
  "stats": { "files": 6, "unresolved": 0 }
}
```

| Campo | Regra |
|---|---|
| `version` | `1` (const) |
| `nodes[].kind` | enum `type | method | route | topic | config` |
| `edges[].kind` | enum `di_binds | http_serves | http_calls | publishes | consumes | reads_config` |
| `meta.confidence` | obrigatório em `http_calls` (`exact | template | guess`); opcional nos outros (default `exact`) |
| `meta.lifetime` | em `di_binds`: `Singleton | Scoped | Transient` (`AddHostedService` → `Singleton` + `meta.hosted: true`, `from` = `cs:Microsoft.Extensions.Hosting.IHostedService`) |
| ids | `cs:<Namespace.Tipo[.Membro]>` (nome qualificado aceito pela Serena); `ts:<relpath>#<função>`; `http:<MÉTODO> <path normalizado>`; `msg:<tópico>`; `cfg:<Seção[:Chave]>` |
| arestas | `from`/`to` MUST existir em `nodes` (validação) |
| ordenação | adapter e merge escrevem `nodes` por `id` e `edges` por (`kind`,`from`,`to`) → saída determinística |

**Merge (`cli/src/index/merge.mjs`)**: união de nós por `id` (o primeiro com `file` vence);
arestas deduplicadas por (`kind`,`from`,`to`); rota é a junção server↔client (mesmo id `http:`
após normalização D12). `generatedAt` do mesclado = maior dos adapters (não `Date.now()`, para
idempotência).

## 2. Grafo mesclado (`.deviakit/graph.merged.json`)

Cópia de `graphify-out/graph.json` (formato node-link, research D2) com:

1. **Labels de método qualificados**: para cada link `relation: "method"` (tipo → método),
   `target.label = source.label + target.label` (`.Post()` → `ReceiveController.Post()`);
   `norm_label` em minúsculas.
2. **Resolução boundary → nó do graphify** (`resolveNode`): por `file` == `source_file` e
   nome (`name` para tipo; `owner.name()` para método) — se > 1, o de `source_location` mais
   próximo de `line`. Sem match → nó novo.
3. **Nós novos**: `{ id, label, norm_label, file_type: "code", source_file, source_location,
   _origin: "deviakit", deviakit_kind }`:
   - rota: id `http_<método>_<path>` (minúsculas; `/`→`_`; `{}`→`p`; ex. `http_get_api_files_p`),
     label `GET /api/files/{}`;
   - tópico: `msg_<nome snake>`, label `msg FileConverted`;
   - config: `cfg_<chave snake>`, label `cfg Converter`;
   - símbolo não indexado pelo graphify: id `deviakit_<lang>_<snake do id>`, label como no item 1.
4. **Arestas injetadas** (`_origin: "deviakit"`, `weight: 1`, `source_file`,
   `source_location` de `meta.at`):

| boundaries | link no mesclado (`source → target`) | `relation` | `context` |
|---|---|---|---|
| `http_calls` cliente→rota | cliente → rota | `calls` | `http_calls` |
| `http_serves` handler→rota | **rota → handler** (invertido) | `calls` | `http_served_by` |
| `di_binds` tipo | interface → impl | `implements` | `di_binds` |
| `di_binds` membro | `IFoo.M()` → `Foo.M()` | `calls` | `di_binds` |
| `publishes` | publisher → tópico | `calls` | `publishes` |
| `consumes` | tópico → handler | `calls` | `consumes` |
| `reads_config` | leitor → config | `references` | `reads_config` |

   `confidence`/`confidence_score` (research D6): extraído sem heurística → `EXTRACTED`/1.0;
   `exact` → `INFERRED`/0.9; `template` → `INFERRED`/0.7; `guess` → `AMBIGUOUS`/0.4;
   `deviakit_confidence` guarda o valor original.
5. Topo ganha `"deviakit": { "version": 1, "sourceGraph": "graphify-out/graph.json",
   "sourceBuiltAt": "<built_at_commit|mtime ISO>", "boundariesSha1": "<sha1>", "unresolved": N }`.
6. Sem `graph.json`: `{ directed: false, multigraph: false, graph: {}, nodes: [...novos],
   links: [...injetadas], hyperedges: [], deviakit: {..., sourceGraph: null} }`.

## 3. Descritor de adapter (`adapters/<lang>/adapter.json`)

```json
{
  "lang": "dotnet",
  "detect": ["*.sln", "*.slnx", "**/*.csproj"],
  "inputs": ["**/*.cs", "**/*.csproj", "**/*.sln", "**/*.slnx", ".deviakit/config.json"],
  "exclude": ["**/bin/**", "**/obj/**", "**/node_modules/**", ".git/**"],
  "requires": { "cmd": "dotnet", "versionArgs": ["--version"] },
  "run": { "cmd": "dotnet", "args": ["run", "--project", "${ADAPTER_DIR}/src/Deviakit.Boundaries.Dotnet", "-c", "Release", "--artifacts-path", "${ARTIFACTS}", "--"] }
}
```

O núcleo acrescenta `--root <abs> --config <abs json temporário> --out <abs>` ao fim de `args`.
`${ADAPTER_DIR}` = pasta do descritor; `${ARTIFACTS}` = `<kitHome>/adapters/<lang>/artifacts`
(fora de pasta sincronizada por construção). Para TS:
`{ "cmd": "node", "args": ["${ADAPTER_DIR}/bin/boundaries-ts.mjs"] }`,
`requires: { "path": "${ADAPTER_DIR}/node_modules/ts-morph" }` (ausente → aviso
`npm ci --prefix adapters/ts`).

## 4. Cache do index (`.deviakit/state/index-cache.json`)

```json
{ "version": 1,
  "adapters": { "dotnet": { "fingerprint": "<sha1 de relpath|size|mtimeMs ordenados>", "outputSha1": "<sha1>" } },
  "merge": { "boundariesSha1": "<sha1>", "graphBuiltAt": "<valor>" } }
```

## 5. Estado do H8 (`<kitHome>/state/<sid>.impact.json`)

Arquivo **próprio** do H8, no mesmo diretório que a Fase 3 usa (`<kitHome>/state/`, `kitHome` =
`<home>/.claude/deviakit/`). A Fase 3 grava `<sid>.changed` e `<sid>.verify.json` (um arquivo por assunto,
não um JSON compartilhado por sessão): o H8 nunca os toca. `sid` = `session_id` validado por
`validSessionId` (`hooks/lib/session-state.mjs`, Fase 3: `^[A-Za-z0-9_-]{1,128}$`); inválido → o H8 não
lê nem grava e libera (fail-open, linha `error` no log).

```json
{ "version": 1, "seen": ["acme.receive/services.cs"] }
```

Chave = caminho relativo à raiz do projeto, `/`, minúsculo no Windows. Escrita atômica (tmp + rename).

## 6. Cache de impacto (`.deviakit/state/impact-cache.json`)

```json
{ "version": 1, "mergedMtimeMs": 0, "lessonsMtimeMs": 0, "testmapMtimeMs": 0, "files": { "acme.receive/services.cs": { "lines": ["..."], "callers": 5, "boundaryEdges": 2 } } }
```

`mergedMtimeMs` diferente do mtime atual de `graph.merged.json` → cache inteiro descartado. O cache também guarda
`lessonsMtimeMs` e `testmapMtimeMs` (`0` se o arquivo não existe): mudança em qualquer um descarta o cache
(lição nova ou testmap regerado aparecem no próximo brief).

## 7. Impact brief (objeto antes de formatar; `plugins/deviakit-core/hooks/lib/impact-brief.mjs`)

```js
{ target: 'Foo.cs', graphAge: '2h' | null, boundariesAge: '2h' | null, stale: false,
  symbols: ['ProcessFile(string path, CancellationToken) -> Task<Result>'],   // só se a fonte tiver assinatura; senão nomes
  callers: { total: 5, shown: ['ReceiveController.Post [HTTP POST /api/receive]', 'WorkerJob.Run'], more: 3 },
  boundaries: ['DI IFileProcessor->FileProcessor (Scoped)', 'publica: FileConverted'],
  tests: [...] | null,                                // sempre null até a Fase 7 T018 (que lê .deviakit/testmap.json); formato é da Fase 7
  lessons: ['2026-11-12 premissa-errada — path sempre absoluto'] | null }   // formatLesson da Fase 3 (lib/lessons.mjs); só entradas que citam o arquivo
```

`formatImpactBrief(brief) → string` (≤ 12 linhas, formato §7.4; linha cuja fonte está ausente some).
