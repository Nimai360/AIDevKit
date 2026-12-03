# Data model — testmap

Arquivo: `.deviakit/testmap.json` (gerado, ignorado no git; ver `deviakit init`). Esquema formal em
`contracts/testmap.schema.json`. Caminhos relativos à raiz do projeto, separador `/`.

```json
{
  "version": 1,
  "generatedAt": "2026-11-23T12:00:00.000Z",
  "commit": "<sha ou null>",
  "tools": { "dotnet-coverage": "18.12.0", "vitest": "5.1.1" },
  "projects": [
    { "id": "dotnet:tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj", "stack": "dotnet",
      "root": "tests/Acme.Calc.Tests", "manifest": "tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj",
      "references": ["src/Acme.Calc/Acme.Calc.csproj"], "sourceRoots": ["src/Acme.Calc"] },
    { "id": "ts:web", "stack": "ts", "root": "web", "manifest": "web/package.json",
      "references": [], "sourceRoots": ["web/src"] }
  ],
  "tests": [
    { "id": "dotnet:Acme.Calc.Tests.CalcTests",
      "project": "dotnet:tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj",
      "file": "tests/Acme.Calc.Tests/CalcTests.cs",
      "filter": "FullyQualifiedName~Acme.Calc.Tests.CalcTests",
      "source": "coverage",
      "durationMs": 840,
      "covers": [ { "file": "src/Acme.Calc/Calc.cs", "methods": ["Add", "Mul"] } ] }
  ],
  "sources": { "src/Acme.Calc/Calc.cs": { "hash": "<sha256>" },
               "tests/Acme.Calc.Tests/CalcTests.cs": { "hash": "<sha256>" } }
}
```

## Regras
- `version` = 1; leitor recusa (com aviso) versão desconhecida → fallback.
- `tests[].source`: `coverage` (cobertura real) | `heuristic` (só referência de símbolo; `covers[].methods` pode ser `[]`).
- `tests[].file`: arquivo declarante (para .NET, o `.cs` que declara a classe; classes parciais → todos os
  arquivos em `files[]` opcional).
- `tests[].filter`: TS = caminho do arquivo de teste (argumento posicional do runner); .NET = expressão `FullyQualifiedName~...`.
- `sources[path].hash` = sha256 do conteúdo (cache incremental: teste só é recoletado se seu arquivo, ou
  qualquer arquivo em `covers[]`, mudou de hash, ou se `tools` mudou).
- `durationMs` (opcional) = tempo medido da execução do teste na coleta (alimenta `estimatedMs`).
- Validação sem dependência: validador manual em `lib/testmap.mjs` espelha o JSON Schema; teste confere
  que ambos concordam sobre uma lista de documentos válidos/inválidos.

## Selection (em memória, também saída de `tests-for --json`)
```json
{ "mode": "testmap|heuristic|project|fallback",
  "commands": [ { "stack": "dotnet", "cwd": "<abs>/tests/Acme.Calc.Tests", "argv": ["dotnet","test","..."], "reason": "2 classes", "estimatedMs": 1700 } ],
  "tests": [ { "id": "dotnet:Acme.Calc.Tests.CalcTests", "origin": "coverage|heuristic|changed|new|project", "via": ["src/Acme.Calc/Calc.cs"] } ],
  "perFile": { "src/Acme.Calc/Calc.cs": "coverage" },
  "warnings": ["testmap com 21 dias"] }
```

`Selection.commands[]` é aceito como `Command` da Fase 3 (`specs/003-fase-3-feedback-licao/contracts/verifier.md`): `stack` = **id do
verificador** (`dotnet` ou `node`; o rótulo `ts` de `projects[].stack` é do testmap e vira `node` ao montar o comando), `cwd` **absoluto**,
`kind` ausente = `tests`, `label` ausente = `argv` (2 primeiros) — `normalizeCommand` da Fase 3 preenche.

## Config (`.deviakit/config.json`, seção nova `testmap`; defaults em `config.mjs` e no schema)
```json
{ "testmap": { "enabled": true, "staleAfterDays": 14, "heuristicFallback": true,
    "dotnet": { "coverageTool": "dotnet-coverage", "maxFilterClasses": 50, "coverageTimeoutSec": 900 },
    "ts": { "runner": "auto", "coverageTimeoutSec": 900 } } }
```
