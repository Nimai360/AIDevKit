# Contrato — adapter de fronteiras

## Invocação

```
<run.cmd> <run.args...> --root <dir absoluto> --config <arquivo JSON absoluto> --out <arquivo absoluto>
```

- `--config`: JSON com `{ boundaries: <config.boundaries.<lang> efetivo>, guards: { syncedPaths } }`
  (o núcleo resolve a precedência projeto > global > defaults e grava num temporário).
- `--out`: o núcleo passa `<root>/.deviakit/state/boundaries.<lang>.json`. O adapter escreve
  em `<out>.tmp` e renomeia (atômico).
- stdout: livre (ignorado); stderr: avisos de uma linha (`aviso: ...`), repassados pelo
  `index` (máx. 5).
- Exit: `0` ok (mesmo com avisos); `3` = pré-requisito do projeto ausente (ex.: projeto não
  restaurado) — o núcleo mostra o stderr como correção; outro ≠ 0 = falha do adapter.
- Timeout: `index.adapterTimeoutSec` (default 300) — estourou → mata o processo, aviso, segue.
- Saída MUST validar em `cli/schema/boundaries.schema.json` com `lang` preenchido; o núcleo
  recusa saída inválida (aviso com o 1º erro) e não a mescla.
- Determinismo: mesma entrada → saída byte-idêntica exceto `generatedAt` (o núcleo compara
  ignorando `generatedAt`).

## Adapter .NET (`adapters/dotnet`)

- Projeto `src/Deviakit.Boundaries.Dotnet/Deviakit.Boundaries.Dotnet.csproj`, `net8.0`,
  `RollForward=Major`, `Nullable=enable`; pacotes: `Microsoft.Build.Locator 1.11.2`,
  `Microsoft.CodeAnalysis.Workspaces.MSBuild 5.6.0`, `Microsoft.CodeAnalysis.CSharp.Workspaces
  5.6.0`. Saída JSON com `System.Text.Json` (inbox).
- Abre `*.sln`/`*.slnx` da raiz (o 1º em ordem alfabética) ou, sem solução, cada `*.csproj`.
- Projeto sem `obj/project.assets.json` → exit 3 `aviso: rode dotnet restore em <proj>`.
- Raiz dentro de `guards.syncedPaths` → global properties `UseArtifactsOutput=true`,
  `ArtifactsPath=<temp>` no `MSBuildWorkspace`.
- Extrai (spec §8.1): `services.Add{Singleton,Scoped,Transient}<I,T>()` e formas
  `(typeof(I), typeof(T))`, `TryAdd*`, `AddHostedService<T>()`; `[Route]`, `[Http{Get,Post,Put,
  Delete,Patch}]` (com `[controller]`/`[action]`), `Map{Get,Post,Put,Delete,Patch}` em
  `WebApplication`/`IEndpointRouteBuilder` (handler = método nomeado ou lambda → nó
  `cs:<arquivo>#lambda@<linha>`); DTO = tipo do parâmetro `[FromBody]` ou 1º parâmetro complexo;
  `messagePatterns` (research D11) + MassTransit `IPublishEndpoint.Publish<T>` / `IConsumer<T>` e
  `Channel<T>.Writer.WriteAsync` / `Reader.ReadAsync` (tópico = `T`); `IOptions<T>` +
  `Configure<T>(GetSection("X"))` e `GetSection("X")`.

## Adapter TS (`adapters/ts`)

- `package.json` próprio: `"type": "module"`, `"private": true`, `"dependencies": { "ts-morph":
  "28.0.0" }`, `package-lock.json` versionado; `bin/boundaries-ts.mjs` (entrada) +
  `src/extract.mjs` (lógica, exporta `extractBoundaries({ root, config }) → Boundaries`).
- Projeto: `tsconfig.json` mais próximo da raiz (sem tsconfig → todos `**/*.{ts,tsx,js,mjs}`
  fora de `node_modules`, `dist`, `build`).
- Extrai: chamadas cujo callee casa `boundaries.ts.httpClients` (`fetch`, `axios`, `axios.<verbo>`,
  `api.*` → glob sobre o texto do callee). Método: `axios.<verbo>`/`api.<verbo>` → verbo;
  `fetch(url, { method: 'X' })` literal → X; sem método → `GET`. URL: literal → `exact`; template
  com só substituições de parâmetro no path → `template`; prefixo não literal
  (`${BASE}/api/x`, `BASE + '/api/x'`) → path a partir do 1º `/` literal, `template` (template)
  ou `guess` (concatenação); sem parte literal → sem aresta, `stats.unresolved++`.
- `from` = função/método que contém a chamada (`ts:<relpath>#<nome>`; topo do módulo →
  `#<module>`).
