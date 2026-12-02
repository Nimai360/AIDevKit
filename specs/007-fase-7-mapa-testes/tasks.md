# Tasks: Fase 7 — Mapa de testes (testmap)

**Input**: `specs/007-fase-7-mapa-testes/` (spec.md, plan.md, research.md, data-model.md, contracts/)

**Convenções**: testes `node:test`; comando de teste com glob/arquivo explícito (no Windows `node --test <dir>` falha);
fixtures só com `Acme.*`; zero dependências npm; toda saída ao usuário em pt-BR; paths com `/` no JSON.
**Toolchain real** (dotnet/dotnet-coverage/vitest): testes só rodam se a ferramenta existe **e**
`DEVIAKIT_TOOLCHAIN_TESTS=1` (restore/install precisam de rede); caso contrário `t.skip('motivo')`.
**Dependência entre fases** (ordem de implementação 3 → 4 → 5 → 6 → 7: tudo abaixo já existe): T006/T007/T013 usam o contrato de verificador da Fase 3 (`verifiers/index.mjs`, `localBin`, `testArgv`; **nomes fixados lá**, sem `fallbackCommands`/`test-fallback.mjs`); T012 edita `index.mjs` e `bin` da Fase 5 e remove `tests-for` de `RESERVED`; T016 usa o `projectChecks` da Fase 4; T018 usa `impact-brief.mjs` da Fase 5.
Antes de T012/T013, abrir os arquivos reais com Serena (`find_symbol`) e ajustar FILES se o nome divergir;
registrar o desvio em `specs/007-fase-7-mapa-testes/research.md` (seção D9/D10).

## Phase 1: Fundações

- [ ] T001 [P] Config `testmap` (defaults + schema + manifest)
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/config.mjs` (só acrescentar a chave `testmap` em `DEFAULTS`, conforme data-model.md), `cli/schema/config.schema.json` (só acrescentar a propriedade `testmap`), `cli/test/manifest.test.mjs` (acrescentar caso), `cli/test/doctor.test.mjs` (só acrescentar `'dotnet-coverage': '18.12.0'` à constante `TOOLS`), `deviakit.manifest.json` (só acrescentar **ao fim** de `tools` `{ "name": "dotnet-coverage", "check": "dotnet-coverage --version", "pin": "18.12.0", "optional": true, "install": { "any": "dotnet tool install -g dotnet-coverage --version 18.12.0" } }` em `tools`; se `manifest.test.mjs` exigir campos, seguir o esquema existente), `plugins/deviakit-core/hooks/lib/config.test.mjs` (acrescentar casos)
  - **DO_NOT_CHANGE**: chaves/valores existentes de `DEFAULTS`; assinatura `loadConfig({cwd,home})`; ordem das ferramentas existentes no manifest; `verifyGate` (Fase 3 é dona)
  - **ACCEPT** (testes a criar em `config.test.mjs`):
    - `testmap defaults`: `loadConfig({cwd: tmpSemConfig, home: tmpHome}).config.testmap` deepEqual `{enabled:true, staleAfterDays:14, heuristicFallback:true, dotnet:{coverageTool:'dotnet-coverage', maxFilterClasses:50, coverageTimeoutSec:900}, ts:{runner:'auto', coverageTimeoutSec:900}}`
    - `testmap override parcial`: `.deviakit/config.json` = `{"testmap":{"dotnet":{"maxFilterClasses":10}}}` → `maxFilterClasses===10` e `staleAfterDays===14`
    - `testmap tipo errado`: `{"testmap":{"enabled":"sim"}}` → `enabled===true` e `errors` contém texto `testmap.enabled`
    - `manifest dotnet-coverage`: `manifest.tools` **termina** com `dotnet-coverage` (as ferramentas das Fases 2/6 antes dela, ordem preservada), `pin==='18.12.0'`, `optional===true`; `doctor.test.mjs` verde com a `TOOLS` nova
    - `schema testmap`: `config.schema.json` tem `properties.testmap.properties.dotnet.properties.maxFilterClasses.minimum === 1`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/config.test.mjs cli/test/manifest.test.mjs`

- [x] T002 Fixtures `.NET` e `TS` com verdade-terreno
  - **FILES**: criar `cli/test/fixtures/testmap/dotnet/**` e `cli/test/fixtures/testmap/ts/**`, `cli/test/testmap/fixtures.test.mjs`
  - **Conteúdo dotnet**: `src/Acme.Calc/{Acme.Calc.csproj,Calc.cs,Formatter.cs,Unused.cs}` (`Calc.Add/Mul`, `Formatter.Money`, `Unused.Nop`); `tests/Acme.Calc.Tests/{Acme.Calc.Tests.csproj (ProjectReference ../../src/Acme.Calc/Acme.Calc.csproj, xunit), CalcTests.cs (usa Calc.Add), FormatterTests.cs (usa Formatter), PipelineTests.cs (usa Calc e Formatter), SlowTests.cs (3 fatos com Thread.Sleep(1500), sem usar nada do src)}`; `truth.json` = `{"src/Acme.Calc/Calc.cs":["Acme.Calc.Tests.CalcTests","Acme.Calc.Tests.PipelineTests"],"src/Acme.Calc/Formatter.cs":["Acme.Calc.Tests.FormatterTests","Acme.Calc.Tests.PipelineTests"],"src/Acme.Calc/Unused.cs":[]}`; `coverage/<Classe>.cobertura.xml` gravados à mão (formato Cobertura mínimo: `<class filename=... ><methods><method name=...><lines><line number hits/>`), um por classe de teste.
  - **Conteúdo ts**: `web/{package.json (devDeps vitest 5.1.1 e @vitest/coverage-v8 5.1.1), tsconfig.json, src/{math.ts (sum, mul), format.ts (money), unused.ts, index.ts (reexporta math)}, test/{math.test.ts, format.test.ts, index.test.ts (importa sum de ../src/index), slow.test.ts}}`; `truth.json` análogo (math.ts → math.test.ts, index.test.ts; format.ts → format.test.ts; unused.ts → []); `coverage/<teste>.json` gravados à mão no formato Istanbul (`coverage-final.json`: chave = caminho absoluto fictício `/work/web/src/math.ts`, `s` com contagens).
  - **DO_NOT_CHANGE**: `cli/test/repo-hygiene.test.mjs` (fixtures não podem violar: nada de `C:\Users`, caminho home Unix, e-mail); `.gitattributes` (já tem `cli/test/fixtures/** -text`)
  - **ACCEPT** (`fixtures.test.mjs`):
    - `fixture dotnet consistente`: para cada chave de `dotnet/truth.json`, o arquivo existe; para cada classe listada existe `tests/Acme.Calc.Tests/<Classe>.cs` declarando `class <Classe>`; `Unused.cs` não é citado por nenhum `.cs` de teste (regex `\bUnused\b`)
    - `fixture ts consistente`: idem para `ts/truth.json` (arquivos existem; `unused.ts` não importado por teste)
    - `coverage gravada cobre a verdade`: para cada par (arquivo→testes) da `truth.json` há um arquivo de cobertura do teste que cita o arquivo (xml: `filename` termina com o path; json: chave termina com o path)
  - **VALIDATE**: `node --test cli/test/testmap/fixtures.test.mjs cli/test/repo-hygiene.test.mjs`

- [x] T003 Leitura, validação e índice invertido do testmap
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/testmap.mjs`, `plugins/deviakit-core/hooks/lib/testmap.test.mjs`
  - **Exporta**: `validateTestmap(doc) -> {ok, errors[]}`; `loadTestmap({root}) -> {testmap|null, warnings[]}` (lê `.deviakit/testmap.json`; nunca lança); `indexTestmap(testmap) -> {byTestId, byCoveredFile: Map<file,TestEntry[]>, byTestFile: Map<file,TestEntry>, projectsById}`; `ageDays(testmap, now)`.
  - **DO_NOT_CHANGE**: `contracts/testmap.schema.json` (fonte do formato); `paths.mjs`
  - **ACCEPT**:
    - `valida documento do data-model`: o exemplo de `data-model.md` (parseado de uma cópia em fixture inline) → `ok:true`
    - `recusa version 2`: `{...,version:2}` → `ok:false`, erro contém `version`
    - `recusa test sem filter`: remove `filter` → `ok:false`, erro cita `tests[0].filter`
    - `concorda com o JSON Schema`: para 6 documentos (3 válidos/3 inválidos) numa lista local, `validateTestmap(...).ok` coincide com a validação do schema feita por um mini-validador de teste (required/enum/const/type) — o teste aborta se divergir
    - `loadTestmap ausente`: dir sem arquivo → `{testmap:null, warnings:[]}`
    - `loadTestmap corrompido`: arquivo `{` → `testmap:null`, warnings[0] em pt-BR contendo `testmap`
    - `loadTestmap com BOM`: arquivo com BOM UTF-8 carrega
    - `indexa byCoveredFile`: fixture com 2 testes cobrindo `Calc.cs` → `byCoveredFile.get('src/Acme.Calc/Calc.cs').length===2`
    - `ageDays`: `generatedAt` 20 dias antes de `now` → 20
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/testmap.test.mjs`

- [x] T004 [P] Heurístico por referência de símbolo
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/test-heuristic.mjs`, `plugins/deviakit-core/hooks/lib/test-heuristic.test.mjs`
  - **Exporta**: `declaredSymbols(filePath, text) -> string[]` (cs: class/record/struct/interface/enum; ts: `export` class/function/const/let/interface/type/enum, `export default function Nome`); `referencingTests({symbols, testFiles: [{file, text}]}) -> Map<testFile, string[] símbolos citados>` (`\bNome\b`, ignora comentários `//` e `/* */`; símbolos com < 3 caracteres ignorados).
  - **DO_NOT_CHANGE**: nada existente (arquivo novo)
  - **ACCEPT**:
    - `cs declara tipos`: texto de `Calc.cs` da fixture → `['Calc']`; com `public record Money(...)` + `internal enum Kind` → inclui `Money`, `Kind`
    - `ts declara exports`: `math.ts` da fixture → `['sum','mul']`; `export default function foo()` → `['foo']`
    - `referencia direta`: `CalcTests.cs` cita `Calc` → mapa contém `CalcTests.cs`; `SlowTests.cs` não
    - `ignora comentário`: teste com `// Calc` somente → sem referência
    - `reexport`: `index.test.ts` cita `sum` → referencia `math.ts`
    - `símbolo curto ignorado`: símbolo `Id` não gera referência
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/test-heuristic.test.mjs`

- [x] T005 REMOVIDA (reconciliação 2026-11-23): o fallback sem testmap **é o da Fase 3** — `resolveGroups`, `fallbackTestCommands` e `artifactsDirFor` de `plugins/deviakit-core/hooks/lib/verifiers/index.mjs` (o verificador .NET acha o projeto de teste pelo `ProjectReference`; o Node usa `vitest related`/`jest --findRelatedTests`/`node --test`). **Não existe `test-fallback.mjs`** nem `fallbackCommands`. O "projeto de teste inteiro" das regras 3 e 4 de D6 vem dos `projects[]` do próprio testmap (T006/T007).

## Phase 2: Seleção e comandos

- [ ] T006 `selectTests` puro (regra D6)
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/test-selection.mjs`, `plugins/deviakit-core/hooks/lib/test-selection.test.mjs`
  - **Exporta**: `selectTests({root, changedFiles, config, testmap, artifactsDir = artifactsDirFor(root), readText?, readdir?}) -> Selection` (data-model.md). `readText(file)`/`readdir` injetáveis (default `fs`); só lê arquivos de teste para o heurístico. Sem efeitos colaterais, sem spawn. Os comandos de fallback vêm de `fallbackTestCommands(resolveGroups(changedFiles, {root}), {root, artifactsDir, config})` (Fase 3); os de seleção/projeto inteiro vêm de T007 (`stack` = id do verificador, `cwd` absoluto). Override `config.verifyGate.commands[stack].tests` (array ou `null`) vence: aquele stack usa só o fallback da Fase 3 e o testmap não é consultado para ele.
  - **DO_NOT_CHANGE**: assinaturas de T003/T004; contrato de verificador da Fase 3 (`Command`, `fallbackTestCommands`, `resolveGroups`) e `verifyGate.commands`; tipos de `Selection` do data-model.md
  - **ACCEPT** (usa fixtures de T002 com testmap montado a partir de `coverage/*` gravados via helper de teste que chama o parser real de T008 se existir; antes de T008, testmap literal no teste):
    - `código coberto → coverage`: alterado `src/Acme.Calc/Calc.cs` → ids selecionados ⊇ `truth.json[Calc.cs]` e não contêm `SlowTests`
    - `recall total na fixture`: para TODA chave de `dotnet/truth.json` e `ts/truth.json`, seleção ⊇ verdade (laço único, mensagem cita o arquivo)
    - `arquivo sem uso → vazio sem projeto inteiro`: `Unused.cs` coberto com `covers` vazio e nenhuma referência → `mode:'testmap'`, 0 testes e `perFile['src/Acme.Calc/Unused.cs']==='none'` (decisão: código existente e conhecido pela cobertura como não coberto por teste algum não dispara projeto inteiro)
    - `código novo sem referência → projeto`: `src/Acme.Calc/New.cs` (não está em `sources`) sem citação em testes → `mode:'project'` com o comando do projeto de teste **inteiro** (o de `projects[]` do testmap cujo `sourceRoots` contém o arquivo; .NET = `testArgv` sem `--filter`, TS = `localBin` + `run` sem arquivos)
    - `código novo com referência → heuristic`: `New.cs` declara `class NewThing` e `PipelineTests.cs` (via `readText`) o cita → seleciona `PipelineTests`, origem `heuristic`
    - `teste alterado entra`: alterado `CalcTests.cs` → seleciona `CalcTests`, origem `changed`
    - `teste novo no disco entra`: `readdir` injetado devolve `NewTests.cs` ausente do testmap → selecionado, origem `new`
    - `csproj alterado → projeto`: `Acme.Calc.csproj` → comando do projeto de teste inteiro (idem acima)
    - `testmap null → fallback`: `mode:'fallback'` e `commands` deepEqual `fallbackTestCommands(resolveGroups(changedFiles,{root}), ctx)` da Fase 3 (mesma função, nome real)
    - `testmap inválido → fallback com warning`
    - `override do usuário vence`: `config.verifyGate.commands.dotnet.tests=['dotnet','test','X']` → comandos do stack dotnet deepEqual aos de `fallbackTestCommands` (`reason:'config'`), mesmo com testmap válido; `tests:null` → nenhum comando de teste para o stack
    - `Command compatível com a Fase 3`: todo `commands[i]` tem `stack ∈ {'dotnet','node'}` (TS → `'node'`), `cwd` absoluto e `normalizeCommand(c)` o devolve com `kind:'tests'` sem perder campos
    - `heuristicFallback=false`: código novo sem cobertura → projeto (não usa heurístico)
    - `idade`: testmap com 20 dias, `staleAfterDays:14` → `warnings` contém `20 dias`
    - `determinístico`: duas chamadas com mesma entrada → `deepEqual` (ordem estável por id)
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/test-selection.test.mjs`

- [ ] T007 Construção de `Command` por stack (filtro .NET, limites) sobre os helpers da Fase 3
  - **Depende de**: Fase 3 T007/T008 (`localBin` em `verifiers/node.mjs`, `testArgv` em `verifiers/dotnet.mjs`)
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/test-commands.mjs`, `plugins/deviakit-core/hooks/lib/test-commands.test.mjs`; integrar chamada em `test-selection.mjs` (editar só o ponto que monta `commands`)
  - **Exporta**: `buildDotnetTestArgv({testProject, classes, config, artifactsDir}) -> string[]|null` = `[...testArgv(testProject, artifactsDir), '--filter', expr]` (`testArgv` da Fase 3; `null` = rodar o projeto inteiro, i.e. o chamador usa `testArgv` sem filtro: > `maxFilterClasses`, filtro > 6000 chars, ou nome com caractere fora do conjunto A-Za-z0-9_.+ e crase); `buildTsTestArgv({runner, projectDir, files}) -> string[]|null` (vitest: `[process.execPath, localBin(projectDir,'vitest'), 'run', ...files]`; jest: `[process.execPath, localBin(projectDir,'jest'), ...files, '--ci']`; `localBin` nulo → `null` + aviso "runner não instalado": **sem `npx`**, o H10 não usa shell); `toCommand({ stack, cwd, argv, reason, estimatedMs })` devolvendo a forma `Command` da Fase 3 (`contracts/verifier.md`): `stack` = **id do verificador** (`'dotnet'` ou `'node'`; o rótulo `'ts'` do testmap vira `'node'`), `kind:'tests'`, `cwd` **absoluto**, `label` curto, `reason`.
  - **DO_NOT_CHANGE**: o `selectTests` não pode spawnar; argv é array (nunca string de shell); `testArgv`/`localBin` da Fase 3 (só importar)
  - **ACCEPT**:
    - `filtro de 2 classes`: argv contém o item `FullyQualifiedName~Acme.Calc.Tests.CalcTests|FullyQualifiedName~Acme.Calc.Tests.PipelineTests` após `--filter`
    - `prefixo = testArgv da Fase 3`: o argv começa exatamente com `testArgv(testProject, artifactsDir)` (inclui `-nologo`, `--artifacts-path <dir>` e `--logger console;verbosity=minimal`)
    - `51 classes → null`
    - `filtro > 6000 chars → null`
    - `nome inválido (ex.: "X;rm") → null`
    - `ts vitest` e `ts jest`: argv exatos `[execPath, <tmp>/node_modules/vitest/vitest.mjs, 'run', 'web/test/math.test.ts']` / `[execPath, <bin jest>, 'web/test/math.test.ts', '--ci']` (fixture de `node_modules` como no teste da Fase 3); sem o pacote instalado → `null`
    - `Command compatível`: `toCommand(...)` tem `stack ∈ {'dotnet','node'}`, `kind:'tests'`, `cwd` absoluto e `normalizeCommand` (Fase 3) o devolve igual
    - `selectTests` retorna `argv` de `buildDotnetTestArgv` para a fixture (integração) e comando com `reason` `2 classes`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/test-commands.test.mjs plugins/deviakit-core/hooks/lib/test-selection.test.mjs`

## Phase 3: Geração

- [x] T008 [P] Parsers de cobertura (Cobertura XML, Istanbul JSON)
  - **FILES**: criar `cli/src/testmap/cobertura.mjs`, `cli/src/testmap/istanbul.mjs`, `cli/test/testmap/parsers.test.mjs`
  - **Exporta**: `parseCobertura(xmlText, {root}) -> [{file, methods:string[]}]` (só classes/arquivos com ≥ 1 linha `hits>0`; método coberto = ≥ 1 linha com hits; `filename` absoluto → relativo a `root` com `/`; dedupe por arquivo; regex/tokenizer próprio, sem lib XML); `parseIstanbul(jsonText, {root}) -> [{file, methods}]` (`s` com valor > 0; método via `fnMap`/`f` quando presente).
  - **DO_NOT_CHANGE**: formato de retorno acima (T009/T010/T011 dependem)
  - **ACCEPT**:
    - `cobertura da fixture`: `coverage/CalcTests.cobertura.xml` → `[{file:'src/Acme.Calc/Calc.cs', methods:['Add']}]` (sem `Formatter.cs`, sem `Unused.cs`)
    - `cobertura ignora hits zero`: classe com todas linhas `hits="0"` → ausente
    - `cobertura caminho absoluto Windows` (`<fixture>\\src\\...`) → relativo com `/`
    - `cobertura xml inválido` → lança `Error` com mensagem pt-BR contendo `Cobertura`
    - `istanbul da fixture`: `coverage/math.test.json` → inclui `web/src/math.ts`, exclui arquivos com `s` tudo 0 e `node_modules`
    - `istanbul json inválido` → lança com `Istanbul`
  - **VALIDATE**: `node --test cli/test/testmap/parsers.test.mjs`

- [ ] T009 Módulo de stack .NET (descoberta + coleta)
  - **FILES**: criar `cli/src/testmap/stacks/dotnet.mjs`, `cli/test/testmap/dotnet.test.mjs`
  - **Interface do módulo de stack** (documentar no topo): `detect(root) -> projects[]`; `discoverTests(project, root) -> [{id,file,files,filter,className}]`; `async collect({project, tests, root, config, run, tmp}) -> Map<testId,{covers,durationMs,ok,warning?}>`; `declaredSymbolsFile` via T004. `run` = runner injetável `(argv,{cwd,timeoutMs}) -> {code,stdout,stderr,durationMs}` (default em `cli/src/lib/exec.mjs`, que resolve `.cmd`/`.exe` no Windows).
  - Passos de `collect`: 1 `dotnet build <testproj> -v q -clp:ErrorsOnly [--artifacts-path <tmp>]` (conferir flags com `dotnet build --help`); 2 por classe: `dotnet-coverage collect -f cobertura -o <tmp>/<Classe>.xml "dotnet test <testproj> --no-build --filter FullyQualifiedName~<ClassFqn>"` (conferir com `dotnet-coverage collect --help` na versão 18.12.0); 3 parse com T008; falha/timeout → `ok:false` + aviso, sem lançar.
  - **DO_NOT_CHANGE**: `cli/src/lib/exec.mjs` (usar como está); csproj do usuário (nunca escrever)
  - **ACCEPT**:
    - `detect acha projeto de teste`: fixture → 1 projeto com `references:['src/Acme.Calc/Acme.Calc.csproj']` e `sourceRoots:['src/Acme.Calc']`
    - `discoverTests`: 4 classes (`CalcTests`, `FormatterTests`, `PipelineTests`, `SlowTests`) com FQN `Acme.Calc.Tests.<Classe>` e `filter` `FullyQualifiedName~Acme.Calc.Tests.<Classe>`
    - `collect com runner falso`: runner devolve o XML gravado de cada classe e `durationMs` fixo → `covers` de `PipelineTests` = `Calc.cs` + `Formatter.cs`; chamadas ao runner: 1 build + 4 coletas, argv da coleta contém `dotnet-coverage`,`collect`,`cobertura`
    - `falha de uma coleta`: runner `code:1` para `SlowTests` → `ok:false`, outros intactos, sem lançar
    - `ferramenta ausente`: runner lança ENOENT p/ `dotnet-coverage` → retorno com `warning` pt-BR citando `dotnet-coverage` e instrução `dotnet tool install -g dotnet-coverage --version 18.12.0`
    - `toolchain real` (skip sem `DEVIAKIT_TOOLCHAIN_TESTS=1` + dotnet + dotnet-coverage): copia fixture p/ tmp, `collect` real → recall: `covers` de cada teste ⊇ verdade da fixture (T014 reforça)
  - **VALIDATE**: `node --test cli/test/testmap/dotnet.test.mjs`

- [ ] T010 [P] Módulo de stack TS (descoberta + coleta)
  - **FILES**: criar `cli/src/testmap/stacks/ts.mjs`, `cli/test/testmap/ts.test.mjs`
  - **Interface**: a mesma de T009. Autodetecção do runner por `package.json` (`ts.runner: auto`); descoberta de testes por padrão `**/*.{test,spec}.{ts,tsx,js,jsx,mts}` fora de `node_modules`; `collect` por arquivo: vitest `npx vitest run <arquivo> --coverage.enabled --coverage.provider=v8 --coverage.reporter=json --coverage.reportsDirectory=<tmp>/<n> --coverage.all=false` ; jest `npx jest <arquivo> --coverage --coverageReporters=json --coverageDirectory=<tmp>/<n>` (conferir flags com `--help` da versão instalada antes; divergência → `--help` vence); parse com T008. Pacote de cobertura ausente (saída contém `Cannot find dependency '@vitest/coverage-v8'` ou equivalente) → `ok:false` + aviso pt-BR "instale @vitest/coverage-v8@<mesma versão do vitest> no projeto"; nada é instalado automaticamente.
  - **DO_NOT_CHANGE**: `package.json`/config do usuário (nunca escrever)
  - **ACCEPT**:
    - `detect + runner auto`: fixture ts → projeto `ts:web`, runner `vitest`; package.json só com jest → `jest`; sem nenhum → `null` + aviso
    - `discoverTests`: 4 arquivos de teste, `filter` = caminho relativo
    - `collect com runner falso`: devolve `coverage/<teste>.json` → `index.test.ts` cobre `web/src/index.ts` e `web/src/math.ts`; `slow.test.ts` cobre nada de `src/`
    - `pacote de cobertura ausente` → `ok:false`, aviso cita `@vitest/coverage-v8`
    - `toolchain real` (skip sem `DEVIAKIT_TOOLCHAIN_TESTS=1` + npm): copia fixture p/ tmp, `npm install --no-audit --no-fund`, `collect` real → cobre a verdade
  - **VALIDATE**: `node --test cli/test/testmap/ts.test.mjs`

- [ ] T011 Orquestrador `buildTestmap` (incremental, atômico, heurístico de reserva)
  - **FILES**: criar `cli/src/testmap/build.mjs`, `cli/test/testmap/build.test.mjs`
  - **Exporta**: `async buildTestmap({root, config, stacks, run, now, force}) -> {testmap, written:boolean, warnings, stats:{collected, cached, heuristicOnly}}`. Fluxo: detectar stacks → descobrir testes → hash sha256 de testes/códigos (`sources`) → reaproveitar entrada anterior cuja hash do teste e de todos `covers[].file` não mudou e `tools` igual → coletar o resto → entradas com falha de coleta ou sem ferramenta recebem `source:'heuristic'` (T004: `covers` = arquivos de código cujos símbolos o teste cita, `methods:[]`) → validar (T003) → escrever `.deviakit/testmap.json` por arquivo temporário + rename, **só se o conteúdo (exceto `generatedAt`) mudou**.
  - **DO_NOT_CHANGE**: schema do testmap; nada fora de `.deviakit/` (e tmp) é escrito
  - **ACCEPT** (runner falso, fixtures T002):
    - `gera testmap válido`: `validateTestmap(testmap).ok` e 4 testes .NET + 4 TS, todos `source:'coverage'`
    - `idempotente`: 2ª execução → `written:false`, `stats.collected===0`, arquivo byte-idêntico, runner não chamado
    - `invalida só o que mudou`: após alterar o hash de `Formatter.cs` (cópia tmp), só `FormatterTests` e `PipelineTests` recoletam (`stats.collected===2`)
    - `sem dotnet-coverage`: runner ENOENT → todos .NET `source:'heuristic'`, `warnings` cita a ferramenta, `CalcTests.covers` contém `Calc.cs`
    - `não toca o projeto`: snapshot (path+hash) da árvore de fixture tmp fora de `.deviakit/` igual antes/depois
    - `incremental < 2 s` (cache quente, sem toolchain): duração medida < 2000 ms
    - `escrita atômica`: falha simulada no rename não deixa `testmap.json` parcial (arquivo anterior intacto)
  - **VALIDATE**: `node --test cli/test/testmap/build.test.mjs`

## Phase 4: Superfícies

- [ ] T012 CLI `tests-for` e `index --tests`
  - **FILES**: criar `cli/src/tests-for.mjs`, `cli/src/testmap/cli.mjs`, `cli/test/testmap/tests-for.test.mjs`; editar `cli/bin/deviakit.mjs` (só acrescentar `'tests-for'` em `COMMANDS` **e remover `'tests-for'` de `RESERVED`** — criado pela Fase 5 T023), `cli/test/query/acceptance.test.mjs` (**só** remover o caso `tests-for reservado`, que deixa de valer), `cli/src/index.mjs` (**arquivo da Fase 5**, já existente: só adicionar o tratamento da flag `--tests` chamando `runTestmapIndex`, sem quebrar `main(args)`/`runIndex`)
  - **Exporta**: `main(args)` de `tests-for` (`<arquivo|símbolo> [--json] [--root <dir>]`); `runTestmapIndex({root, args, io})` de `cli.mjs`. `tests-for` resolve símbolo → arquivo(s) por `declaredSymbols` (T004) sobre os arquivos de código do testmap; chama `selectTests` (T006) com `changedFiles:[alvo]` — **mesma função do H10**; saída humana ≤ 25 linhas pt-BR (cabeçalho, linhas `<id>  <origem>`, comando); `--json` = `Selection`.
  - **DO_NOT_CHANGE**: formato `Selection`; as demais entradas de `COMMANDS`/`RESERVED`; códigos de saída existentes (`main` retorna número, como os demais comandos)
  - **ACCEPT**:
    - `tests-for arquivo`: `tests-for src/Acme.Calc/Calc.cs --root <fixture+testmap>` → saída lista `CalcTests` e `PipelineTests`, não `SlowTests`; exit 0
    - `tests-for --json`: JSON parseável com `tests[].id` ⊇ verdade
    - `tests-for símbolo`: `Calc.Add` → mesmos testes (via `methods` contendo `Add` ∪ heurístico)
    - `saída ≤ 25 linhas` com testmap sintético de 200 testes afetados (trunca com `… +N`)
    - `alvo desconhecido` → exit 1, stderr pt-BR `não encontrado`
    - `sem testmap` → usa heurístico/fallback, exit 0, aviso `testmap ausente; rode deviakit index --tests`
    - `COMMANDS inclui tests-for`: `node cli/bin/deviakit.mjs tests-for` sem arg → exit 2 com uso, não "Comando desconhecido"
    - `tests-for não é mais reservado`: `RESERVED` não contém `tests-for` (a mensagem "planejado para a Fase 7" some) e `acceptance.test.mjs` da Fase 5 segue verde sem o caso removido
    - `index --tests`: com runner falso gera `.deviakit/testmap.json`; `deviakit index` sem a flag continua igual (regressão dos testes da Fase 5)
  - **VALIDATE**: `node --test cli/test/testmap/tests-for.test.mjs cli/test/testmap/build.test.mjs`

- [ ] T013 H10 usa testes afetados
  - **FILES**: editar `plugins/deviakit-core/hooks/verify-gate.mjs` e `verify-gate.test.mjs` (Fase 3 T010; **só** o corpo de `testCommandsFor([group], ctx)`). **Não** editar `hooks.json` (o `Stop` já foi registrado pela Fase 3)
  - **Mudança**: no corpo de `testCommandsFor([group], ctx)` (ponto único, `specs/003-fase-3-feedback-licao/contracts/verifier.md`), chamar `loadTestmap` + `selectTests({ root, changedFiles: group.files, config: ctx.config, artifactsDir: ctx.artifactsDir, testmap })` (T003/T006); `selection.commands` (normalizados por `normalizeCommand`) substituem o fallback; qualquer exceção na seleção → fallback da Fase 3 + linha em `hooks.log` (fail-open); `testmap.enabled=false` → comportamento da Fase 3 intacto. Typecheck do H10 e o limite de 2 rodadas/30 linhas não mudam.
  - **DO_NOT_CHANGE**: protocolo de saída do Stop (`decision:block`, ≤ 30 linhas, `maxRounds`); contrato de fail-open; ordem typecheck → testes; timeout próprio < declarado
  - **ACCEPT** (acrescentar aos testes do H10, usando o mesmo helper de payload/fixture da Fase 3):
    - `H10 com testmap roda só afetados`: fixture dotnet + testmap, editado `Calc.cs` → comandos de teste registrados pelo runner falso = 1 `dotnet test` com filtro contendo `CalcTests` e `PipelineTests`, sem `SlowTests`
    - `H10 sem testmap = Fase 3`: sem arquivo → argv de teste deepEqual ao que `fallbackTestCommands([group], ctx)` da Fase 3 devolve (regressão SC-005)
    - `H10 testmap corrompido → fail-open`: arquivo `{` → gate roda fallback, não bloqueia, linha em `hooks.log` com `testmap`
    - `H10 seleção lança → fail-open`: `selectTests` falso lança → fallback + log
    - `H10 enabled=false`: ignora testmap mesmo existindo
    - `H10 override vence`: `verifyGate.commands.dotnet.tests` configurado → o comando do usuário roda e o testmap não é consultado para o stack
    - `H10 usa o failures do stack`: comando vindo do testmap falha → o resumo do bloqueio usa o `failures` do verificador `dotnet`/`node` (nome do teste presente), provando que `Command.stack` é o id do verificador
    - `H10 falha de teste afetado bloqueia` (teste falhando de propósito dentro da seleção): `decision:block`, ≤ 30 linhas, nome do teste presente
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/verify-gate.test.mjs` (ajustar ao arquivo real) e `node --test plugins/deviakit-core/hooks/lib/test-selection.test.mjs`

## Phase 5: Aceite da fase

- [ ] T014 Recall: nenhum teste afetado é perdido
  - **FILES**: criar `cli/test/testmap/recall.test.mjs`
  - **ACCEPT**:
    - `recall com cobertura gravada` (sempre roda): para cada arquivo de código de `dotnet/truth.json` e `ts/truth.json`, monta o testmap pelo `buildTestmap` real com runner falso (saídas gravadas) e roda `selectTests` real → seleção ⊇ verdade; zero testes perdidos, laço único com mensagem por arquivo
    - `recall sem ferramenta de cobertura` (só heurístico): idem, seleção ⊇ verdade (garante FR-004)
    - `recall por mutação .NET` (skip sem `DEVIAKIT_TOOLCHAIN_TESTS=1` + dotnet): para cada arquivo de código da cópia tmp da fixture, injeta `throw new System.Exception("mut")` no corpo do 1º método, roda `dotnet test` do projeto inteiro, coleta classes com falha F; `selectTests` (testmap gerado de verdade por T009) ⊇ F
    - `recall por mutação TS` (skip sem toolchain): idem com `vitest run` e `throw` injetado
    - `anti-vácuo`: o teste falha se a verdade-terreno de qualquer fixture tiver 0 pares não vazios
  - **VALIDATE**: `node --test cli/test/testmap/recall.test.mjs`

- [ ] T015 Benchmark: verify-gate com testmap < projeto inteiro
  - **FILES**: criar `cli/test/testmap/benchmark.test.mjs`
  - **ACCEPT**:
    - `benchmark simulado determinístico` (sempre roda): runner falso cuja duração de cada comando = soma de `durationMs` dos testes alvo do testmap da fixture (SlowTests = 4500 ms, os demais 100–300 ms; escala 1:1000 com `sleep` real de `ms/1000` ou relógio injetado), 3 repetições, mediana: `tempo(selectTests→comandos)` com `Calc.cs` alterado / `tempo(projeto inteiro)` ≤ 0.6 e o tempo de `selectTests` + `loadTestmap` ≤ 50 ms (testmap sintético de 2.000 testes)
    - `benchmark real .NET` (skip sem `DEVIAKIT_TOOLCHAIN_TESTS=1` + dotnet): cronometra `dotnet test --no-build --filter <seleção>` vs projeto inteiro na cópia tmp (SlowTests ≈ 4,5 s) → razão < 1.0 (mediana de 3)
    - `benchmark real TS` (skip análogo): `vitest run <selecionados>` vs `vitest run` → razão < 1.0
    - O resultado numérico (razões) é impresso em `t.diagnostic()` para o relatório da fase
  - **VALIDATE**: `node --test cli/test/testmap/benchmark.test.mjs`

- [ ] T016 Doctor, docs e README
  - **FILES**: criar `cli/src/doctor/testmap-check.mjs`; editar `cli/src/doctor/checks.mjs` (**compartilhado**: só **1 linha** `checks.push(...(await testmapChecks(ctx)))` logo depois da linha `projectChecks` da Fase 4), `cli/test/doctor.test.mjs` (casos novos), criar `docs/components/testmap.md`, editar `README.md` (uma linha na lista de comandos: `tests-for`, `index --tests`)
  - **Check `project:testmap`** (id na família `project:*` da Fase 4, mas em arquivo próprio para não alterar o "exatamente 1 check" de `projectChecks` quando falta `.deviakit`; `warn`, nunca `fail`): sem `.deviakit/testmap.json` num projeto com stack detectada (`*.csproj`/`*.sln` ou `package.json`+`tsconfig.json`, `maxDepth 3`) → `warn` com dica `deviakit index --tests`; idade > `staleAfterDays` → `warn` com dias; versão ≠ 1/inválido → `warn`; tudo ok → `ok`. **`dotnet-coverage` ausente não é avaliado aqui**: já é o check genérico `tool:dotnet-coverage` (ferramenta opcional do manifest, T001) com o comando de instalação pinado. Saída ≤ 40 linhas total do doctor preservada **com** os checks `project:*` (Fase 4) e os de ferramentas/MCP (Fase 6) presentes.
  - **DO_NOT_CHANGE**: formato do resultado dos checks existentes e ids existentes (`project:*`, `tool:*`, `mcp:*`, …); limite de 40 linhas; `--json`; `projectChecks` da Fase 4
  - **ACCEPT**:
    - `doctor testmap ausente`: root com `*.csproj` e sem testmap → item `project:testmap` status `warn`
    - `doctor testmap velho`: `generatedAt` 30 dias → `warn` contém `30`
    - `doctor testmap ok` → `ok`
    - `doctor sem stack` → item omitido
    - `doctor dotnet-coverage`: sem `dotnet-coverage` no runner falso → `tool:dotnet-coverage` `warn` (do manifest) e **nenhum** segundo item sobre a ferramenta em `project:testmap`
    - `≤ 40 linhas`: `formatText` com todos os plugins/ferramentas habilitados e `project:*` presentes continua ≤ 40
    - `docs/components/testmap.md` existe e contém os comandos `deviakit index --tests` e `deviakit tests-for`, a versão pinada `18.12.0` e a nota das decisões D1/D4/D8 (teste lê o arquivo e checa as 4 strings)
    - `repo-hygiene` continua verde
  - **VALIDATE**: `node --test cli/test/doctor.test.mjs cli/test/doctor-project.test.mjs cli/test/repo-hygiene.test.mjs`

- [ ] T018 [US1] Impact brief (H8/`deviakit impact`) mostra os testes afetados
  - **Depende de**: T003, T006; Fase 5 T022 (`lib/impact-brief.mjs`, que deixa `brief.tests = null` até aqui)
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/impact-brief.mjs` (**só** preencher `brief.tests` e a linha `testes:` de `formatImpactBrief`), `plugins/deviakit-core/hooks/lib/impact-brief.test.mjs` (acrescentar casos e **trocar** o caso `testmap não é lido nesta fase` da Fase 5)
  - **Mudança**: se `.deviakit/testmap.json` existir e `testmap.enabled`: `brief.tests = nomes curtos de selectTests({ root, changedFiles:[target], config, testmap }).tests` (máx. 3 + `(+N)`; só `mode` `testmap`/`heuristic`; **mesma função** do H10 e do `tests-for`); senão `null`. Linha `testes: CalcTests, PipelineTests (+1)`. O cache do impacto já invalida por `testmapMtimeMs` (Fase 5 data-model §6).
  - **DO_NOT_CHANGE**: formato ≤ 12 linhas, ordem das linhas e fail-open do brief; sem testmap nenhuma I/O extra
  - **ACCEPT**: `com testmap: linha testes` (fixture dotnet + testmap, alvo `Calc.cs` → `testes: CalcTests, PipelineTests`); `sem testmap → sem linha`; `testmap corrompido → sem linha e sem lançar`; `testmap.enabled=false → sem linha`; `≤ 12 linhas` preservado com 10 testes afetados (trunca em 3 + `(+7)`)
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/impact-brief.test.mjs plugins/deviakit-core/hooks/lib/test-selection.test.mjs`

- [ ] T019 Alinhar a spec de design com as decisões da fase
  - **Depende de**: T016
  - **FILES**: editar `docs/specs/2026-11-17-deviakit-design.md` (**só** os trechos desta fase: §8.2 cobertura por **classe** (.NET) e **arquivo** (TS) — D1 —, heurístico por regex em Node — D4 —, módulos de stack em `cli/src/testmap/` — D8 —, `dotnet-coverage` 18.12.0 no manifest, `testmap.*` em §9, `tests-for` e `index --tests`); criar `cli/test/spec-fase7.test.mjs`. Reler o arquivo antes: as outras fases também o editam.
  - **DO_NOT_CHANGE**: qualquer outra seção
  - **ACCEPT** (`spec-fase7.test.mjs`): o texto contém `dotnet-coverage`, `tests-for`, `testmap.staleAfterDays` e a expressão `por classe`; não contém mais "(Serena/Roslyn)" no heurístico de §8.2; `repo-hygiene` verde
  - **VALIDATE**: `node --test cli/test/spec-fase7.test.mjs cli/test/repo-hygiene.test.mjs`

- [ ] T017 **MANUAL (usuário)** — projeto real
  - **Procedimento exato**: (1) num projeto real .NET e num TS do usuário: `dotnet tool install -g dotnet-coverage --version 18.12.0`; no TS, conferir `@vitest/coverage-v8` na mesma versão do vitest; (2) `deviakit index --tests` e anotar tempo de geração e o `warnings`; (3) editar 1 arquivo de código conhecido e rodar `deviakit tests-for <arquivo>`; conferir contra o conhecimento do usuário se algum teste que quebraria está fora da lista; (4) provocar uma quebra de propósito nesse arquivo e verificar que o H10 bloqueia citando o teste; (5) comparar tempo do Stop com testmap (`verifyGate`) vs `testmap.enabled=false`, em ≥ 5 turnos; (6) registrar números no dossiê/relatório de Fase 7 (`deviakit metrics` vs baseline).
  - **ACCEPT (humano)**: nenhum teste que falharia ficou fora da seleção em ≥ 5 edições; tempo médio do gate com testmap < sem testmap. Falha → abrir bug com o par (arquivo, teste perdido) e converter em fixture/teste de T014 antes de fechar.
  - **VALIDATE**: n/a (manual)

## Dependências e paralelismo

- Ordem: T001, T002 → T003 → T004 [P] → T006 → T007 (T005 removida; T006/T007 também precisam dos verificadores da Fase 3); T008 [P] pode começar junto de T003 (só usa fixtures de T002); T009/T010 após T008; T011 após T009+T010+T004; T012 após T011+T006; T013 após T006/T007 (+ Fase 3); T014/T015 após T011+T013; T016 após T012; T018 após T006 (+ Fase 5 T022); T019 após T016; T017 por último.
- `[P]` marcados não compartilham FILES. T001 também é `[P]` com T002.
- Arquivos compartilhados com outras fases e quem os toca nesta: `config.mjs`/`config.schema.json`/`deviakit.manifest.json` (T001), `cli/bin/deviakit.mjs` (T012), `cli/src/index.mjs` (T012), H10 da Fase 3 (T013, só `testCommandsFor`), `cli/src/doctor/checks.mjs` (T016, 1 linha), `impact-brief.mjs` da Fase 5 (T018), `cli/test/query/acceptance.test.mjs` (T012), spec de design (T019), `README.md` (T016).
