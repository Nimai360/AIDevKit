---
description: "Tarefas da Fase 3 — Assertividade I (feedback + lição)"
---

# Tasks: Fase 3 — Assertividade I (feedback + lição)

**Input**: `specs/003-fase-3-feedback-licao/` (spec, plan, research, data-model, contracts/)

**Tests**: obrigatórios (Constitution III). Cada ACCEPT é um teste `node:test` a criar, com nome,
entrada e saída esperada. Testes de hook spawnam o script real (`spawnSync(process.execPath,
[HOOK], { input, env: { ...process.env, DEVIAKIT_HOME: tmp } })`), como em
`plugins/deviakit-core/hooks/guard-throwaway.test.mjs`.

**Regras para quem implementa**:
- Ler código com Serena (`get_symbols_overview`, `find_symbol`, `find_referencing_symbols`) e
  relações com `graphify path` (rodar `graphify update .` antes se `graphify-out/` existir). Não usar
  grep/Read para achar símbolo em `.mjs`.
- Zero dependências npm. Saída ao usuário em pt-BR. Fixtures com `Acme`, sem caminho de usuário.
- Arquivos compartilhados entre fases — editar só o trecho indicado: `hooks/hooks.json`,
  `hooks/lib/config.mjs` (DEFAULTS), `cli/schema/config.schema.json`, `README.md`,
  `cli/test/skills.test.mjs`.
- `[P]` = FILES sem sobreposição com outra tarefa `[P]` da mesma fase.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup (infra compartilhada)

- [x] T001 [P] Runtime: decisões `block`, `allow` com `message` e `log` extra em `plugins/deviakit-core/hooks/lib/runtime.mjs`
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/runtime.mjs`, `plugins/deviakit-core/hooks/lib/runtime.test.mjs`, `plugins/deviakit-core/hooks/lib/fixtures/hook-fixture.mjs` (modos novos `block`, `allowMessage`, `allowLog`, `denyLog`)
  - **Mudança** (`research.md` D1, `contracts/hook-io.md`): `{decision:'block', reason}` → stdout `{"decision":"block","reason":…}`; `{decision:'allow', message}` → stdout `{"systemMessage":…}`; campo opcional `log` (objeto) mesclado na linha do `hooks.log` em qualquer decisão; `allow` com `log` gera linha `decision:'allow'`. `runHook(name, handler, { timeoutMs })` mantém assinatura.
  - **DO_NOT_CHANGE**: saída de `deny`/`ask`/`context` byte a byte; `allow` sem `message`/`log` = stdout vazio e sem log; campos `ts, hook, event, decision, reason` da linha; watchdog e fail-open; rotação 1 MiB; exit 0 sempre.
  - **ACCEPT** (em `runtime.test.mjs`):
    - `block → decision/reason no topo`: modo `block` → `JSON.parse(stdout)` deepEqual `{decision:'block', reason:'falhou X'}`; log `[{decision:'block', reason:'falhou X', hook:'fixture-hook'}]` (+ts/event)
    - `allow com message → systemMessage`: modo `allowMessage` → stdout `{"systemMessage":"aviso X"}`; sem linha de log
    - `allow com log → linha allow com extras`: modo `allowLog` (`log:{outcome:'pass', round:1}`) → stdout vazio; 1 linha com `decision:'allow', outcome:'pass', round:1`
    - `log extra não sobrescreve campos base`: modo `denyLog` com `log:{decision:'x', hook:'y', extra:1}` → linha tem `decision:'deny'`, `hook:'fixture-hook'`, `extra:1`
    - testes existentes de `runtime.test.mjs` continuam verdes sem alteração
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/runtime.test.mjs` e `node --test plugins/deviakit-core/hooks/guard-read.test.mjs plugins/deviakit-core/hooks/guard-throwaway.test.mjs`

- [x] T002 [P] Estado de sessão em `plugins/deviakit-core/hooks/lib/session-state.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/session-state.mjs`, `plugins/deviakit-core/hooks/lib/session-state.test.mjs`
  - **Exporta** (`data-model.md`): `validSessionId(sid) -> boolean` (`^[A-Za-z0-9_-]{1,128}$`); `appendChanged(home, sid, file)`; `readChanged(home, sid) -> string[]` (linhas, tolera `\r\n`/BOM/sem `\n` final; ausente → `[]`); `readVerifyState(home, sid) -> {verifiedLines, round}` (ausente/ilegível → `{0,0}` + `{corrupt:true}` quando ilegível); `writeVerifyState(home, sid, state)` (atômico `.tmp`+`rename`, grava `updatedAt`). Diretório `kitHome(home)/state` criado sob demanda. sid inválido → `throw new Error('session_id inválido')`.
  - **DO_NOT_CHANGE**: `kitHome` em `lib/paths.mjs`.
  - **ACCEPT**:
    - `sid válido/inválido`: `'abc-123_X'` true; `'../x'`, `''`, `'a/b'`, `'a'.repeat(129)`, `undefined` false
    - `append + read`: 3 appends (`C:\\Acme\\a.cs`, `/acme/b.ts`, `C:\\Acme\\a.cs`) → `readChanged` = as 3 linhas na ordem
    - `read tolera CRLF e BOM`: arquivo `\uFEFFa\r\nb` → `['a','b']`
    - `verify state ausente → zeros`; `ilegível → zeros + corrupt`
    - `write é atômico`: após `writeVerifyState`, não sobra `*.tmp`; releitura devolve `verifiedLines/round`
    - `sid inválido lança e não cria arquivo`: `appendChanged(home,'../x','f')` lança; `state/` sem arquivos
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/session-state.test.mjs`

- [x] T003 [P] Detecção de correção comum em `plugins/deviakit-core/hooks/lib/correction.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/correction.mjs`, `plugins/deviakit-core/hooks/lib/correction.test.mjs`
  - **Exporta**: `matchesCorrection(text, patterns) -> boolean`: substring sem diferenciar maiúsculas (`toLowerCase`), igual ao critério atual de `cli/src/metrics/aggregate.mjs`; `patterns` vazio/ausente → false; `text` não-string → false.
  - **DO_NOT_CHANGE**: semântica atual de detecção do metrics (substring, case-insensitive).
  - **ACCEPT**:
    - `pt e en`: `('Não é isso, volta', ['não é isso'])` true; `('You BROKE it', ['broke'])` true
    - `sem match`: `('ok, segue', ['errado'])` false
    - `entradas vazias`: `(undefined, ['x'])`, `('x', [])`, `('x', undefined)` false
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/correction.test.mjs`

- [x] T004 [P] Config `verifyGate.commands` em `plugins/deviakit-core/hooks/lib/config.mjs` e schema
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/config.mjs` (só `DEFAULTS.verifyGate`: acrescentar `commands: {}`), `plugins/deviakit-core/hooks/lib/config.test.mjs`, `cli/schema/config.schema.json` (só `properties.verifyGate.properties`: acrescentar `commands`)
  - **Schema**: `commands: { type: object, default: {}, additionalProperties: { type: object, properties: { typecheck: { type: [array, null], items: { type: string } }, tests: { type: [array, null], items: { type: string } } }, additionalProperties: false } }`
  - **DO_NOT_CHANGE**: demais chaves de `DEFAULTS` e do schema; `loadConfig`/`merge`.
  - **ACCEPT**:
    - `default verifyGate.commands = {}`: `loadConfig({home: tmp}).config.verifyGate` deepEqual `{enabled:true, timeoutSec:180, maxRounds:2, commands:{}}`
    - `override por projeto`: `.deviakit/config.json` com `{"verifyGate":{"commands":{"node":{"tests":["npm","test"]}}}}` → `config.verifyGate.commands.node.tests` deepEqual `['npm','test']`, `errors` vazio
    - `tipo errado cai no default`: `{"verifyGate":{"commands":[]}}` → `commands` deepEqual `{}` e `errors.length === 1`
    - `schema aceita exemplo`: teste lê `cli/schema/config.schema.json` e confere `properties.verifyGate.properties.commands.type === 'object'`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/config.test.mjs cli/test/doctor.test.mjs`

**Checkpoint**: libs base prontas.

---

## Phase 2: Foundational — contrato de verificador (bloqueia US1)

- [x] T005 Execução de comandos com orçamento em `plugins/deviakit-core/hooks/lib/verifiers/run.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/verifiers/run.mjs`, `plugins/deviakit-core/hooks/lib/verifiers/run.test.mjs`
  - **Exporta** (`contracts/verifier.md` §run.mjs): `runCommand(cmd, {timeoutMs, maxBytes=1048576, env}) -> Promise<{code, stdout, stderr, timedOut, skipped, durationMs}>`; `summarize(header, blocks, max=30) -> string` (blocks = `[{title, lines}]`). `spawn` sem shell, `windowsHide`, `detached` só no POSIX; timeout mata árvore (Windows `taskkill /pid <pid> /T /F`; POSIX `process.kill(-pid,'SIGKILL')`); `ENOENT` → `skipped:true`; remove ANSI (`/\x1b\[[0-9;]*[A-Za-z]/g`) e `\r`; corta captura em `maxBytes`.
  - **DO_NOT_CHANGE**: forma de `Command` (`contracts/verifier.md`).
  - **ACCEPT** (usar `process.execPath -e "<js>"` como comando):
    - `exit 0 captura stdout`: `-e "console.log('ok')"` → `{code:0, stdout:'ok\n', timedOut:false, skipped:false}`
    - `exit 1 captura stderr`: `-e "console.error('ruim');process.exit(1)"` → `code 1`, `stderr` contém `ruim`
    - `timeout mata filho e neto`: `-e` que faz `spawn(process.execPath, ['-e','setInterval(()=>{},1e3)'], {stdio:'inherit'})` e grava o pid do neto num arquivo temp, depois fica em loop; `timeoutMs:500` → `timedOut:true` em < 5 s; depois de 1 s, `process.kill(pidNeto, 0)` lança (neto morto)
    - `binário ausente → skipped`: argv `['deviakit-nao-existe-xyz']` → `skipped:true`, sem throw
    - `ANSI e CR removidos`: saída `"\x1b[31mX\x1b[0m\r\n"` → `stdout === 'X\n'`
    - `maxBytes corta`: saída de 3 MiB com `maxBytes:1024` → `stdout.length <= 1024`
    - `summarize ≤ max`: header + 2 blocos de 40 linhas, `max:30` → resultado tem exatamente 30 linhas, a última casa `/^… \+\d+ linhas omitidas$/`
    - `summarize cabe inteiro`: header + 1 bloco de 3 linhas → 1 + 1 (título) + 3 linhas, sem "omitidas"
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/verifiers/run.test.mjs`

- [x] T006 Registro e resolução de grupos em `plugins/deviakit-core/hooks/lib/verifiers/index.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/verifiers/index.mjs`, `plugins/deviakit-core/hooks/lib/verifiers/index.test.mjs`
  - **Exporta** (`contracts/verifier.md` §Núcleo): `VERIFIERS` (por ora `[]`; T007/T008 acrescentam `dotnet`, `node` nessa ordem), `resolveGroups(files, {root, verifiers})`, `typecheckCommands(groups, ctx)`, `fallbackTestCommands(groups, ctx)`, `expandOverride(argv, {projectDir, files, artifactsDir})`, `normalizeCommand(cmd)` (aceita a forma `Selection.commands` da Fase 7: `kind` ausente → `'tests'`, `label` ausente → `argv.slice(0,2).join(' ')`; o H10 normaliza todo comando antes de rodar), `artifactsDirFor(root)` (= `os.tmpdir()/deviakit-artifacts/<sha1(root) 12 hex>`).
  - Regras: arquivo fora de `root` (comparação case-insensitive no Windows) → ignorado; arquivo inexistente → ignorado; extensão (minúscula) define candidatos; `detect` do candidato → `projectDir`; empate entre verificadores = ordem de `verifiers`; duplicatas removidas; grupos por `verifier.id + projectDir`, `files` ordenados. Override `ctx.config.verifyGate.commands[id][kind]`: array → 1 comando com `argv` expandido e `reason:'config'`; `null` → nenhum comando; ausente → comandos do verificador.
  - **DO_NOT_CHANGE**: nomes `typecheckCommands`/`fallbackTestCommands` (a Fase 7 depende).
  - **ACCEPT** (verificadores falsos definidos no teste):
    - `agrupa por projeto`: falso `fake` com `extensions:['.x']`, `detect` = dirname; arquivos `root/a/1.x`, `root/a/2.x`, `root/b/3.x`, `root/c/4.y` → 2 grupos (`a` com 2 arquivos, `b` com 1); `.y` fora
    - `fora do root e inexistente ignorados`: `outro/1.x` e `root/a/sumiu.x` → 0 grupos
    - `duplicatas`: mesmo arquivo 3× → `files.length === 1`
    - `empate pela ordem`: dois falsos aceitam `.x` → grupo usa o primeiro da lista
    - `override substitui`: `commands.fake.tests = ['run','{project}','{files}']` → 1 comando, `argv` = `['run', projectDir, ...files]`, `reason:'config'`
    - `override null desliga`: `commands.fake.typecheck = null` → `typecheckCommands` = `[]`
    - `normalizeCommand aceita forma da Fase 7`: `{stack:'node', cwd:'/acme', argv:['node','--test'], reason:'x', estimatedMs:1}` → `kind:'tests'`, `label:'node --test'`, demais campos preservados; comando com `kind:'typecheck'` e `label` mantém os dois
    - `artifactsDirFor estável`: mesmo root → mesmo caminho; roots diferentes → caminhos diferentes; começa com `os.tmpdir()`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/verifiers/index.test.mjs`

- [x] T007 Verificador Node/TS em `plugins/deviakit-core/hooks/lib/verifiers/node.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/verifiers/node.mjs`, `plugins/deviakit-core/hooks/lib/verifiers/node.test.mjs`, `plugins/deviakit-core/hooks/fixtures/verify/node/package.json.tpl`, `.../verify/node/src/sum.mjs.tpl`, `.../verify/node/test/sum.test.mjs.tpl`; editar `plugins/deviakit-core/hooks/lib/verifiers/index.mjs` (só acrescentar `node` em `VERIFIERS`)
  - **Fixture** (nome `acme-calc`, `"type":"module"`, `"scripts":{"test":"node --test"}`; `sum.mjs`: `export const sum = (a, b) => a + b;`; teste `soma 2+2` e `soma 0`). Sufixo `.tpl` evita a descoberta do `npm test` do repo; o teste copia para `fs.mkdtempSync` removendo `.tpl`.
  - **Regras** (`research.md` D5): `extensions` `.js .mjs .cjs .jsx .ts .tsx .mts .cts`; `detect` = diretório do `package.json` mais próximo até `root`; `typecheck`: tsconfig mais próximo dentro do projeto + `node_modules/typescript/package.json` com `bin.tsc` → `[execPath, <tsc>, '--noEmit', '-p', <tsconfig>]`; senão `[execPath, '--check', <arquivo>]` por arquivo `.js/.mjs/.cjs`; `tests`: `vitest` local → `[execPath, <bin vitest>, 'related', ...files, '--run']`; `jest` local → `[execPath, <bin jest>, '--findRelatedTests', ...files, '--ci']`; `scripts.test` começando com `node --test` → `[execPath, '--test', '--test-reporter=spec']` em `projectDir`; nenhum → `[]`. Bin resolvido pelo campo `bin` do `package.json` do pacote por `localBin(projectDir, pkgName)` (export nomeado, contrato público de `verifier.md`; a Fase 7 o reutiliza). `failures`: para `node --test`, linhas a partir de `✖ failing tests:` (ou, se ausente, cada linha `✖ …` + até 3 seguintes), sem linhas `^\s+at ` e sem bloco `{ … }` de propriedades do erro; para tsc, linhas `error TS\d+`; para `--check`, `SyntaxError` + linha anterior; outros, últimas 30 linhas não vazias.
  - **DO_NOT_CHANGE**: contrato do módulo (`contracts/verifier.md`).
  - **ACCEPT**:
    - `detect acha package.json mais próximo`: fixture copiada, `detect(<tmp>/src/sum.mjs, {root:tmp})` === `tmp`
    - `detect fora de projeto → null`: arquivo em diretório sem `package.json` até `root` → `null`
    - `tests usa node --test`: fixture → 1 comando `argv` deepEqual `[process.execPath,'--test','--test-reporter=spec']`, `cwd === tmp`
    - `tests prefere vitest local`: criar `node_modules/vitest/package.json` `{"name":"vitest","bin":{"vitest":"vitest.mjs"}}` + `vitest.mjs` vazio → argv = `[execPath, <tmp>/node_modules/vitest/vitest.mjs, 'related', <arquivo>, '--run']`
    - `tests usa jest`: idem com `jest` (`bin` string `bin/jest.js`) → contém `--findRelatedTests`
    - `typecheck JS = node --check`: sem tsconfig → 1 comando `[execPath,'--check',<sum.mjs>]`
    - `typecheck TS = tsc`: `tsconfig.json` + `node_modules/typescript/package.json` `{"bin":{"tsc":"bin/tsc"}}` → argv `[execPath, <tmp>/node_modules/typescript/bin/tsc, '--noEmit','-p', <tmp>/tsconfig.json]`
    - `sem runner → []`: `package.json` sem `scripts.test` e sem node_modules → `tests` = `[]`
    - `localBin`: com o `node_modules/vitest` de cima → `<tmp>/node_modules/vitest/vitest.mjs`; pacote ausente → `null`; `bin` string e `bin` objeto (chave = nome do pacote) ambos resolvem
    - `failures extrai nome do teste` (caminho de produção): quebrar `sum.mjs` (`a - b`), rodar o comando de `tests` com `runCommand` (T005), passar o resultado a `failures` → alguma linha contém `soma 2+2`; nenhuma linha casa `/^\s+at /`; ≤ 15 linhas
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/verifiers/node.test.mjs plugins/deviakit-core/hooks/lib/verifiers/index.test.mjs`

- [x] T008 Verificador .NET em `plugins/deviakit-core/hooks/lib/verifiers/dotnet.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/verifiers/dotnet.mjs`, `plugins/deviakit-core/hooks/lib/verifiers/dotnet.test.mjs`, `plugins/deviakit-core/hooks/fixtures/verify/dotnet/` (`src/Acme.Calc/Acme.Calc.csproj.tpl`, `src/Acme.Calc/Calc.cs.tpl`, `tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj.tpl`, `tests/Acme.Calc.Tests/CalcTests.cs.tpl` — 4 arquivos), `plugins/deviakit-core/hooks/fixtures/verify/dotnet-test-failed.txt` (saída real gravada); editar `plugins/deviakit-core/hooks/lib/verifiers/index.mjs` (só acrescentar `dotnet` antes de `node` em `VERIFIERS`)
  - **Fixture**: `.csproj.tpl` com `<TargetFramework>{{TFM}}</TargetFramework>` (o teste troca por `net<major>.0` de `dotnet --version`); teste com `PackageReference` `Microsoft.NET.Test.Sdk 17.14.1`, `xunit 2.9.3`, `xunit.runner.visualstudio 3.1.4` e `ProjectReference` para `Acme.Calc`; `Calc.Add(a,b) => a + b`; testes xUnit `Add_TwoAndTwo_ReturnsFour` e `Add_Zeros_ReturnsZero`. `dotnet-test-failed.txt`: gerar rodando `dotnet test` na fixture quebrada e trocar o caminho absoluto por `<root>` (sem caminho de usuário).
  - **Regras** (`research.md` D6; export nomeado `testArgv(testProject, artifactsDir)` = o argv base de `tests`, contrato público de `verifier.md`): `extensions` `.cs .csproj .razor .cshtml`; `detect` = diretório do `*.csproj` mais próximo; `typecheck` → `['dotnet','build',<csproj>,'-nologo','-v','q','-clp:ErrorsOnly','--artifacts-path',artifactsDir]`; `tests` → para cada csproj de teste (contém `Microsoft.NET.Test.Sdk`) que é o próprio ou tem `ProjectReference` (normalizar `\`→`/`, resolver relativo) ao csproj do grupo, busca sob `root` até profundidade 6 ignorando `bin obj node_modules .git` → `['dotnet','test',<testproj>,'-nologo','--artifacts-path',artifactsDir,'--logger','console;verbosity=minimal']`; `failures`: linhas `error CS\d+`/`error MSB\d+` (deduplicadas) e `Failed <nome>` + até 3 linhas seguintes.
  - **DO_NOT_CHANGE**: contrato do módulo.
  - **ACCEPT** (sem precisar de `dotnet` instalado):
    - `detect acha csproj`: `<tmp>/src/Acme.Calc/Calc.cs` → `<tmp>/src/Acme.Calc`
    - `typecheck argv`: deepEqual ao argv acima com `artifactsDir` passado
    - `tests acha projeto de teste que referencia`: grupo `Acme.Calc` → 1 comando com `<tmp>/tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj` e `--logger`, `console;verbosity=minimal`
    - `csproj de teste testa a si mesmo`: grupo do projeto de teste → 1 comando para ele mesmo
    - `testArgv`: `testArgv('<tmp>/t.csproj','A')` deepEqual `['dotnet','test','<tmp>/t.csproj','-nologo','--artifacts-path','A','--logger','console;verbosity=minimal']` e é prefixo do argv devolvido por `tests`
    - `ignora bin/obj`: cópia de csproj de teste em `tests/Acme.Calc.Tests/bin/x.csproj` não gera comando extra
    - `failures da saída gravada`: `dotnet-test-failed.txt` → contém linha com `Add_TwoAndTwo_ReturnsFour`; ≤ 15 linhas
    - `failures de build`: texto com 2× a mesma linha `error CS1002` → 1 linha
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/verifiers/dotnet.test.mjs plugins/deviakit-core/hooks/lib/verifiers/index.test.mjs`

**Checkpoint**: contrato de verificador fechado — Fases 5/7 podem planejar sobre ele.

---

## Phase 3: User Story 1 — Erro pego antes do usuário (P1) 🎯 MVP

**Goal**: H9 + H10 com fallback de §8.2, rodadas limitadas, grafo sujo.

**Independent Test**: `verify-gate.test.mjs` na fixture Node (bloqueia/libera/3ª falha).

- [x] T009 [US1] H9 change-tracker em `plugins/deviakit-core/hooks/change-tracker.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/change-tracker.mjs`, `plugins/deviakit-core/hooks/change-tracker.test.mjs`; editar `plugins/deviakit-core/hooks/hooks.json` (só acrescentar a chave `PostToolUse` de `contracts/hook-io.md`; se já existir por outra fase, acrescentar o item no array)
  - **Comportamento**: `runHook('change-tracker', …)`: sem `tool_input.file_path` → allow; `appendChanged(home, session_id, path.resolve(file_path))` (T002); sempre `{decision:'allow'}`.
  - **DO_NOT_CHANGE**: entradas `PreToolUse` do `hooks.json`; `runtime.mjs`.
  - **ACCEPT**:
    - `Edit registra caminho`: payload `{hook_event_name:'PostToolUse', session_id:'s1', tool_name:'Edit', tool_input:{file_path:<tmp>/Acme/a.mjs}}` → stdout vazio, exit 0; `state/s1.changed` tem 1 linha = `path.resolve(file_path)`
    - `Write e MultiEdit também`: duas chamadas → 3 linhas no total na ordem
    - `sem file_path → nada`: `tool_input:{}` → arquivo não existe
    - `session_id inválido → fail-open`: `session_id:'../x'` → exit 0, stdout vazio, log `decision:'error'`, nenhum arquivo fora de `state/`
    - `JSON inválido → fail-open`: stdin `lixo` → exit 0, log `error`
    - `hooks.json registra H9`: `JSON.parse(hooks.json).hooks.PostToolUse` tem item com matcher `Edit|Write|MultiEdit` e comando terminando em `change-tracker.mjs\"`, timeout 10; as entradas de `PreToolUse` que existiam antes da tarefa (lidas do `hooks.json` no início da tarefa e coladas como literal no teste, Fase 1 + H12 da Fase 2) continuam presentes e na mesma ordem relativa — verificação por inclusão, não por igualdade do array (Fases 4/5 acrescentarão mais)
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/change-tracker.test.mjs`

- [x] T010 [US1] H10 verify-gate em `plugins/deviakit-core/hooks/verify-gate.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/verify-gate.mjs`, `plugins/deviakit-core/hooks/verify-gate.test.mjs`; editar `plugins/deviakit-core/hooks/hooks.json` (só acrescentar a chave `Stop` de `contracts/hook-io.md`, timeout 600)
  - **Comportamento** (`plan.md` Fluxo, `data-model.md` transições, `contracts/hook-io.md`): `runHook('verify-gate', handler, {timeoutMs: 590000})`; raiz = `process.env.CLAUDE_PROJECT_DIR ?? payload.cwd`; `verifyGate.enabled === false` → allow; pendentes = `readChanged` a partir de `verifiedLines`; `resolveGroups` → sem grupos: grava `verifiedLines=N`, allow; orçamento = `min(timeoutSec, 570) * 1000`, repartido sequencialmente; typecheck do grupo antes dos testes; testes obtidos só por `testCommandsFor([group], ctx)` — UM grupo por chamada (função local que devolve `fallbackTestCommands`; ponto de troca da Fase 7, `contracts/verifier.md` §Alinhamento; aceita `Command` sem `kind`/`label`; `ctx = { root, artifactsDir, config }`); comando `skipped` não é falha; falha → `summarize` com cabeçalho `verify-gate: falhou (rodada r/M). Corrija e termine de novo.` e blocos `[<stack> <kind>] <label> em <projectDir relativo>`; give-up → `message` `verify-gate: ${r}ª falha seguida; turno liberado sem passar. Pendências ficam para o próximo turno.`; timeout → `message` `verify-gate: tempo esgotado (${s}s); turno liberado sem verificar.`; `log: {outcome, round, stacks, durationMs}`. Env `DEVIAKIT_VERIFY_TIMEOUT_MS` (só teste) substitui o orçamento.
  - **DO_NOT_CHANGE**: contratos `verifier.md`/`hook-io.md`; `runtime.mjs`; entradas existentes do `hooks.json`.
  - **ACCEPT** (fixture Node de T007 copiada para tmp como raiz; `state/<sid>.changed` preparado com `appendChanged`; payload `{hook_event_name:'Stop', session_id:'s1', cwd:tmp, stop_hook_active:false}`):
    - `sem pendências → allow rápido`: sem `.changed` → stdout vazio, sem log
    - `teste quebrado → block ≤30 linhas com nome`: `sum.mjs` quebrado + changed → `JSON.parse(stdout).decision === 'block'`; `reason.split('\n').length <= 30`; `reason` contém `soma 2+2` e `rodada 1/2`; log `outcome:'fail', round:1, stacks:['node']`
    - `corrigido → allow e cursor avança`: após o bloqueio, restaurar `sum.mjs`, payload com `stop_hook_active:true` → stdout vazio; log `outcome:'pass', round:1`; `readVerifyState` = `{verifiedLines:1, round:0}`; 3ª chamada sem novas edições → sem log (nada pendente)
    - `3ª falha seguida libera com aviso`: quebrado; chamadas com `stop_hook_active` false, true, true → `block`, `block` (`rodada 2/2`), depois stdout `{"systemMessage":…}` contendo `3ª falha`; log `outcome:'giveup', round:3`; `verifiedLines` continua 0
    - `nova cadeia zera rodada`: após 1 block, chamada com `stop_hook_active:false` → `reason` contém `rodada 1/2`
    - `desligado`: `.deviakit/config.json` `{"verifyGate":{"enabled":false}}` → stdout vazio mesmo quebrado
    - `arquivo sem stack → marca verificado`: changed só com `<tmp>/README.md` → stdout vazio; `verifiedLines === 1`
    - `timeout → allow com aviso, não conta rodada`: `DEVIAKIT_VERIFY_TIMEOUT_MS=1` → `systemMessage` contém `tempo esgotado`; log `outcome:'timeout'`; `round` inalterado
    - `estado corrompido → fail-open`: `s1.verify.json` = `{` → trata como zeros (bloqueia normalmente se quebrado), log de erro de estado
    - `JSON inválido → allow`: stdin `lixo` → exit 0, stdout vazio, log `error`
    - `hooks.json registra Stop`: item com comando terminando em `verify-gate.mjs\"` e `timeout: 600`  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/verify-gate.test.mjs`

- [x] T011 [US1] H10 em fixture .NET em `plugins/deviakit-core/hooks/verify-gate.dotnet.test.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/verify-gate.dotnet.test.mjs`
  - **Comportamento**: `test(..., { skip: !hasDotnet || process.env.DEVIAKIT_SKIP_DOTNET === '1', timeout: 600000 })`; `hasDotnet` = `spawnSync('dotnet',['--version']).status === 0`. Copia a fixture de T008 (`.tpl` → nome real, `{{TFM}}`), roda `dotnet restore` uma vez no `before` (falha de restore = falha do teste, mensagem pt-BR "restore NuGet falhou; use DEVIAKIT_SKIP_DOTNET=1 sem rede").
  - **DO_NOT_CHANGE**: `verify-gate.mjs` (só consome).
  - **ACCEPT**:
    - `dotnet: teste quebrado bloqueia com nome`: `Calc.cs` com `a - b`, changed = `Calc.cs` → `decision:'block'`, ≤ 30 linhas, contém `Add_TwoAndTwo_ReturnsFour`
    - `dotnet: erro de compilação bloqueia com CS`: `Calc.cs` sem `;` → `reason` contém `error CS1002`; não contém `Failed` (testes não rodaram)
    - `dotnet: corrigido libera`: restaurado + `stop_hook_active:true` → stdout vazio, log `outcome:'pass'`
    - `dotnet: artefatos fora do projeto`: após rodar, não existe `<tmp>/src/Acme.Calc/bin`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/verify-gate.dotnet.test.mjs` (sem SDK: resultado `skip`)

- [x] T012 [US1] Grafo sujo → `graphify update .` em `plugins/deviakit-core/hooks/lib/graph-refresh.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/graph-refresh.mjs`, `plugins/deviakit-core/hooks/lib/graph-refresh.test.mjs`; editar `plugins/deviakit-core/hooks/verify-gate.mjs` (só chamar `refreshGraphIfDirty` no início do handler, antes de `enabled`), `plugins/deviakit-core/hooks/verify-gate.test.mjs` (1 teste novo)
  - **Exporta**: `findProjectRoot(start, maxUp = 8) -> string|null` (sobe de `start` procurando diretório `.deviakit`; mesma regra do H7 em `specs/004-fase-4-contexto-sessao/contracts/graph-dirty.md`; a Fase 4 T003 re-exporta esta função em vez de reimplementar); `refreshGraphIfDirty(root, { spawnFn = spawn, log }) -> Promise<'none'|'started'|'missing'|'error'>` (o H10 passa `findProjectRoot(root) ?? root`): marcador `<root>/.deviakit/state/graph-dirty` ausente → `'none'` sem spawn; presente → `unlinkSync` e `spawnFn('graphify', ['update', '.'], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true })`, espera evento `spawn` ou `error` (≤ 500 ms), `unref()`; `ENOENT` → `'missing'`; nunca lança. H10 loga `{outcome:'graph-refresh', result}` só quando ≠ `'none'` (via `log` da decisão final ou linha própria).
  - **DO_NOT_CHANGE**: marcador da Fase 4 (`specs/004-fase-4-contexto-sessao/spec.md` US4); comportamento do H10 de T010.
  - **ACCEPT**:
    - `findProjectRoot`: `<tmp>/.deviakit` e start `<tmp>/src/a/b` → `<tmp>`; sem `.deviakit` → `null`; `.deviakit` a 9 níveis acima → `null`
    - `sem marcador → none, sem spawn`: `spawnFn` espião não chamado
    - `com marcador → started, marcador apagado`: espião recebe `('graphify', ['update','.'], {cwd: root, detached: true, stdio: 'ignore', windowsHide: true})`; marcador não existe depois
    - `graphify ausente → missing`: `spawnFn` real com `PATH` vazio (`env`) ou espião que emite `error` `ENOENT` → `'missing'`; marcador apagado
    - `hook Stop com marcador e sem pendências`: `verify-gate.mjs` com `PATH` sem graphify e marcador presente → exit 0, stdout vazio, marcador apagado
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/graph-refresh.test.mjs plugins/deviakit-core/hooks/verify-gate.test.mjs`

**Checkpoint**: MVP — verify-gate funcional e testado.

---

## Phase 4: User Story 2 — Correção vira lição (P2)

- [x] T013 [US2] H11 lesson-nudge em `plugins/deviakit-core/hooks/lesson-nudge.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lesson-nudge.mjs`, `plugins/deviakit-core/hooks/lesson-nudge.test.mjs`; editar `plugins/deviakit-core/hooks/hooks.json` (só acrescentar a chave `UserPromptSubmit` de `contracts/hook-io.md`)
  - **Comportamento**: `lessonNudge.enabled === false` → allow; `prompt` começa com `/` → allow; `readChanged(home, sid).length === 0` → allow; `matchesCorrection(prompt, config.lessonNudge.correctionPatterns)` (T003) → `{decision:'context', text:'Correção detectada: ao terminar, aplicar skill `lesson-loop`'}`.
  - **DO_NOT_CHANGE**: `runtime.mjs` (saída `context` já existe); outras chaves do `hooks.json`.
  - **ACCEPT**:
    - `correção após edição → linha exata`: changed com 1 linha + `prompt:'não é isso, de novo'` → `JSON.parse(stdout)` deepEqual `{hookSpecificOutput:{hookEventName:'UserPromptSubmit', additionalContext:'Correção detectada: ao terminar, aplicar skill `lesson-loop`'}}`; log `hook:'lesson-nudge', decision:'context'`
    - `sem edição → nada`: sem `.changed` → stdout vazio, sem log
    - `sem padrão → nada`: `prompt:'ótimo, segue'` → stdout vazio
    - `slash ignorado`: `prompt:'/dk-lesson errado'` → stdout vazio
    - `padrões da config do projeto`: `.deviakit/config.json` `{"lessonNudge":{"correctionPatterns":["refaz"]}}` + `prompt:'refaz isso'` → linha injetada; `prompt:'errado'` → nada
    - `desligado`: `{"lessonNudge":{"enabled":false}}` → nada
    - `JSON inválido → fail-open`: exit 0, log `error`
    - `hooks.json registra H11`: item `UserPromptSubmit` com comando terminando em `lesson-nudge.mjs\"`, timeout 10
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lesson-nudge.test.mjs`

- [x] T014 [P] [US2] Skill S4 `lesson-loop` em `plugins/deviakit-core/skills/lesson-loop/SKILL.md`
  - **FILES**: criar `plugins/deviakit-core/skills/lesson-loop/SKILL.md`, `plugins/deviakit-core/skills/lesson-loop/references/lessons-format.md` (cópia de `contracts/lessons-format.md`, seção Formato), `plugins/deviakit-core/skills/lesson-loop/references/strongest-place.md` (tabela "classe → lugar mais forte típico" com 1 exemplo `Acme` por linha)
  - **Conteúdo** (§7.3 S4): frontmatter `name: lesson-loop`, `description` com gatilhos ("usuário corrigiu a IA", "Correção detectada", `/dk-lesson`, "não é isso", "you broke"); passos 1–5 exatamente na ordem de §7.3; classes fechadas (6); ordem de força `teste > regra de lint/arquitetura > hook > CLAUDE.md do módulo > memória Serena > .deviakit/lessons.md`; registro sempre em `.deviakit/lessons.md` no formato (arquivo ausente → cria com `# Lições do projeto`; presente → append no fim sem reescrever o resto, preservando o comentário inicial criado pelo `deviakit init`); lição global → propor PR ao DevIAKit, não aplicar; passo opcional `graphify save-result --question "<causa>" --outcome corrected --correction "<lição>" --nodes <nós>` quando houver `graphify-out/` (`research.md` D11); "teste que falha antes do fix" quando o lugar é teste.
  - **DO_NOT_CHANGE**: `contracts/lessons-format.md`.
  - **ACCEPT**: coberto por T017 (`skill lesson-loop: …`) + teste novo em T017 `lesson-loop cita as 6 classes e o formato`: SKILL.md contém as 6 classes literais e `.deviakit/lessons.md`; `references/lessons-format.md` contém a regex do cabeçalho
  - **VALIDATE**: `node --test cli/test/skills.test.mjs` (após T017)

- [x] T015 [P] [US2] Comandos `/dk-lesson` e `/dk-metrics` em `plugins/deviakit-core/commands/`
  - **FILES**: criar `plugins/deviakit-core/commands/dk-lesson.md`, `plugins/deviakit-core/commands/dk-metrics.md`, `cli/test/plugin-commands.test.mjs`, `cli/test/helpers/privacy.mjs` (exporta `PRIVATE` e `loadDenylist()` com o mesmo conteúdo de `cli/test/skills.test.mjs`; T017 passa `skills.test.mjs` a importá-lo)
  - **Conteúdo**: exatamente `contracts/commands.md`.
  - **DO_NOT_CHANGE**: `plugins/deviakit-core/.claude-plugin/plugin.json` (não declarar `commands`: o default `commands/` é escaneado e declarar substituiria o scan).
  - **ACCEPT** (`plugin-commands.test.mjs`):
    - `dk-lesson: frontmatter e skill`: frontmatter com `description:` não vazio e `disable-model-invocation: true`; corpo contém `lesson-loop` e `$ARGUMENTS`
    - `dk-metrics: chama o CLI do kit`: corpo contém `${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs" metrics $ARGUMENTS`; frontmatter `allowed-tools: Bash(node *)`
    - `dk-metrics: caminho do CLI resolve no repo`: `fs.existsSync(path.resolve(<repo>/plugins/deviakit-core, '../../cli/bin/deviakit.mjs'))`
    - `comandos: higiene`: os 2 `.md` não casam nenhum padrão de `PRIVATE` nem termo de `loadDenylist()` (importados de `cli/test/helpers/privacy.mjs`)
    - `plugin.json não declara commands`: `JSON.parse(plugin.json).commands === undefined`
  - **VALIDATE**: `node --test cli/test/plugin-commands.test.mjs`

**Checkpoint**: lembrete + roteiro + comandos.

---

## Phase 5: User Story 3 — Medição do ganho (P2)

- [x] T016 [US3] `verifyRounds`, `rework.nudges` e padrões da config em `cli/src/metrics/aggregate.mjs`
  - **FILES**: editar `cli/src/metrics/aggregate.mjs`, `cli/src/metrics/format.mjs`, `cli/src/metrics.mjs`, `cli/test/metrics/aggregate.test.mjs`, `cli/test/metrics/format.test.mjs`
  - **Mudança** (`contracts/metrics-verify.md`, `research.md` D10): `readHookLog(hookLog)` lê `hookLog + '.1'` e `hookLog` (o que existir) → linhas JSON válidas; `countGuardBlocks` passa a usá-la; `countVerifyRounds(lines, since)` e contagem de `nudges`; `aggregate` usa `matchesCorrection` (T003) no lugar do `includes` inline; `metrics.mjs` troca `CORRECTION_PATTERNS` por `loadConfig({ home: o.home, cwd: o.project }).config.lessonNudge.correctionPatterns` (erros de config ignorados aqui); `format.mjs` acrescenta a linha `verify-gate: …` logo após a de bloqueios.
  - **DO_NOT_CHANGE**: demais campos do relatório e fórmulas; flags do CLI; saída ≤ 40 linhas; `countGuardBlocks` conta só `decision:'deny'`.
  - **ACCEPT** (em `aggregate.test.mjs`; fixture nova `cli/test/fixtures/hooks-verify.log` com 2 `pass` round 0, 2 `pass` round 1, 3 `fail`, 1 `giveup`, 1 `timeout`, 2 `lesson-nudge` `context`, 1 linha antes do `since`; e `hooks-verify.log.1` com 1 `fail` e 1 `deny`):
    - `verifyRounds conta por outcome`: `{runs:10, failures:4, fixedInTurn:2, giveUps:1, timeouts:1}` (inclui `.1`, exclui a linha antes do `since`)
    - `sem log → verifyRounds null e nudges null`: `hookLog` inexistente
    - `log sem verify-gate → zeros`: `cli/test/fixtures/hooks.log` → `verifyRounds` deepEqual `{runs:0, failures:0, fixedInTurn:0, giveUps:0, timeouts:0}` (substitui o teste antigo `verifyRounds null`)
    - `guardBlocks inclui hooks.log.1`: = 1 (do `.1`) + denies do principal
    - `rework.nudges`: 2
    - `retrabalho só após edição` ajustado para incluir `nudges` (valor do fixture) — demais números iguais
    - `padrões da config`: `aggregate` com `correctionPatterns:['refaz']` conta só prompts com `refaz`
    - `format mostra verify-gate`: `formatText` com `verifyRounds` acima → linha `verify-gate: 10 verificações | 4 falhas pegas | 2 corrigidas no turno | 1 liberadas com aviso`; com `null` → `verify-gate: n/d`; baseline com `verifyRounds:null` não lança
  - **VALIDATE**: `node --test cli/test/metrics/aggregate.test.mjs cli/test/metrics/format.test.mjs cli/test/metrics/cli.test.mjs`

---

## Phase 6: User Story 4 — Roteiros de assertividade (P3)

- [x] T017 [P] [US4] Skills S5 `characterization-test` e S6 `assumptions-first` + testes de skill
  - **FILES**: criar `plugins/deviakit-core/skills/characterization-test/SKILL.md`, `plugins/deviakit-core/skills/assumptions-first/SKILL.md`; editar `cli/test/skills.test.mjs` (acrescentar lista `AUTHORED = ['lesson-loop','characterization-test','assumptions-first']` com os mesmos testes de frontmatter/higiene + `corpo ≤ 200 linhas` + o teste de T014; trocar a definição local de `PRIVATE`/denylist pelo import de `cli/test/helpers/privacy.mjs`, criado em T015)
  - **Conteúdo**: S5 (§7.3): gatilho "refatorar/alterar código legado sem teste"; passos: localizar comportamento público (Serena), escrever testes golden/snapshot do comportamento **atual** (inclusive bugs, marcados), rodar e ver passar, só então alterar; não "corrigir" o golden sem decisão explícita. S6 (§7.3): gatilho "antes de implementar tarefa não trivial"; lista de premissas no formato `premissa → como verificar → resultado (✓/✗/não verificada)`; cada uma verificada por ferramenta (Serena, teste, schema, doc via Context7); não verificada → pergunta ao usuário ou marca risco; exemplo `Acme`.
  - **DO_NOT_CHANGE**: testes existentes das 4 skills migradas (mesmo comportamento após a extração do helper); `SKILLS` continua com as 4 migradas.
  - **ACCEPT** (`skills.test.mjs`):
    - `skill <s>: frontmatter name e description` para as 3 novas
    - `skill <s>: higiene (sem dados pessoais)` para as 3 novas
    - `skill <s>: corpo ≤ 200 linhas` (linhas após o frontmatter)
    - `lesson-loop cita as 6 classes e o formato` (de T014)
    - os testes antigos das 4 migradas continuam verdes
  - **VALIDATE**: `node --test cli/test/skills.test.mjs cli/test/plugin-commands.test.mjs cli/test/repo-hygiene.test.mjs`
  - **Depende de**: T014 (SKILL.md do lesson-loop existe), T015 (`cli/test/helpers/privacy.mjs`)

---

## Phase 7: Polish & Cross-Cutting

- [x] T018 Documentação: `docs/components/verify-gate.md`, `docs/components/hooks.md`, `README.md`
  - **FILES**: criar `docs/components/verify-gate.md` (fluxo, contrato de verificador resumido com link para `specs/003-fase-3-feedback-licao/contracts/verifier.md`, config `verifyGate.*`, limitações: edição via shell não rastreada, `CLAUDE_PLUGIN_ROOT` em marketplace remoto); editar `docs/components/hooks.md` (só acrescentar linhas H9/H10/H11 na tabela com p95 medidos — mesmo método da Fase 1, 50 execuções, payload mínimo; H10 medido sem pendências) e `README.md` (só acrescentar `/deviakit-core:dk-lesson`, `/deviakit-core:dk-metrics` e uma linha sobre o verify-gate na lista de uso)
  - **DO_NOT_CHANGE**: linhas existentes da tabela de `hooks.md`; seções do README fora da lista de uso.
  - **ACCEPT**: `repo-hygiene.test.mjs` verde (sem caminho de usuário nos números medidos); `hooks.md` tem 3 linhas novas com valores numéricos de p95; `verify-gate.md` ≤ 80 linhas
  - **VALIDATE**: `node --test cli/test/repo-hygiene.test.mjs`

- [x] T019 Verificação final da fase
  - **FILES**: nenhum (só corrigir regressões nos arquivos das tarefas acima, dentro dos FILES delas)
  - **ACCEPT**: `npm test` verde em Windows (local) com `DEVIAKIT_SKIP_DOTNET` não definido (dotnet presente: o teste .NET roda; sem rede: registrar e rodar com `DEVIAKIT_SKIP_DOTNET=1`); `claude plugin validate plugins/deviakit-core` → `Validation passed` (warnings listados no relatório); `git diff --stat` só toca arquivos listados nas tarefas
  - **VALIDATE**: `npm test` e `claude plugin validate plugins/deviakit-core`

- [ ] T020 MANUAL (usuário) — aceite de uso real da Fase 3 (§11, SC-005)
  - **Procedimento**:
    1. Na máquina real: `git pull` do kit, `node cli/bin/deviakit.mjs sync` (ou `install`), abrir nova sessão do Claude Code e conferir com `/hooks` que `Stop`, `PostToolUse` e `UserPromptSubmit` do `deviakit-core` aparecem.
    2. Confirmar que existe baseline (`~/.claude/deviakit/baseline.json`, Fase 0). Se não, `node cli/bin/deviakit.mjs metrics --baseline --since 30d` **antes** de começar.
    3. Usar normalmente por 14 dias em ≥ 2 projetos (ideal: 1 Node/TS e 1 .NET).
    4. Ao final: `node cli/bin/deviakit.mjs metrics --since 14d` e `--json > fase3-metrics.json` (fora do repo).
    5. Aceite se **(a)** `rework.rate` < `rework.rate` da baseline **ou** **(b)** `verifyRounds.failures >= 1`. Anotar também `verifyRounds.giveUps` e `timeouts` (alto = revisar `timeoutSec`/verificador) e `rework.nudges`.
    6. Registrar os números (sem caminhos/nomes de projeto) em `docs/components/verify-gate.md` § "Medição Fase 3".
  - **Falha do aceite**: Princípio VI — abrir revisão do componente (ajustar padrões do H11 ou desligar o H10 por default) antes da Fase 4 depender dele.

---

- [x] T021 [P] Fixar graphify 0.9.65 no manifest (dona do pin; Fases 4/5 só consomem)
  - **Por quê aqui**: `graphify update .` (T012) e `graphify save-result` (T014) só foram conferidos em 0.9.65; o manifest fixa 0.9.63 e o PyPI tem 0.9.65 (verificado 2026-11-23). As Fases 4 e 5 também verificaram contra 0.9.65 e **não** editam o pin.
  - **FILES**: editar `deviakit.manifest.json` (**só** `tools[name=graphify].pin` → `0.9.65` e `install.any` → `uv tool install graphifyy==0.9.65`), `cli/test/manifest.test.mjs` (+1 caso), `cli/test/doctor.test.mjs` e `cli/test/install/e2e.test.mjs` (**só** a constante `TOOLS`: `graphify: '0.9.65'`)
  - **DO_NOT_CHANGE**: demais ferramentas, ordem, `prereqs`, `retire`, `plugins`, `legacyHooks`; `loadManifest`
  - **ACCEPT**: `manifest: graphify fixado`: `graphify.pin === '0.9.65'` e `install.any` contém `graphifyy==0.9.65`; `doctor.test.mjs` e `e2e.test.mjs` verdes com a `TOOLS` nova (o runner falso devolve `graphify 0.9.65`)
  - **VALIDATE**: `node --test cli/test/manifest.test.mjs cli/test/doctor.test.mjs cli/test/install/e2e.test.mjs`

- [x] T022 [P] [US2] Parser único de `lessons.md` em `plugins/deviakit-core/hooks/lib/lessons.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/lessons.mjs`, `plugins/deviakit-core/hooks/lib/lessons.test.mjs`
  - **Exporta** (`contracts/lessons-format.md`): `LESSON_CLASSES` (as 6 classes), `LESSON_HEADER_RE` (regex do contrato), `parseLessonEntries(text) -> [{date, cls, title, causa, aplicadaEm, escopo, text}]` (ordem do arquivo; `text` = cabeçalho + bullets; bullet ausente → `null`; ignora comentários HTML inclusive multilinha, BOM/CRLF e linhas fora do formato; nunca lança), `formatLesson(entry, max = 160) -> 'AAAA-MM-DD classe — título'` (trunca com `…`), `lessonsMentioning(entries, needles) -> entries` (substring sem diferenciar maiúsculas em `text`; `needles` vazio → `[]`).
  - **DO_NOT_CHANGE**: o formato do contrato; só stdlib
  - **ACCEPT** (`lessons.test.mjs`):
    - `exemplo do contrato`: o 1º bloco ```markdown``` de `plugins/deviakit-core/skills/lesson-loop/references/lessons-format.md` (T014) → 1 entrada com `date:'2026-11-23'`, `cls:'premissa-errada'`, `title:'path de entrada sempre absoluto'`, `escopo:'projeto'`
    - `6 classes aceitas, desconhecida recusada`: inclui `requisito-ambíguo` com acento; `classe-inexistente` → fora
    - `comentário HTML`: entrada válida dentro de `<!-- … -->` multilinha → ignorada; a de fora → devolvida
    - `BOM e CRLF`: arquivo com ambos → mesmas entradas
    - `bullets faltando`: cabeçalho sem bullets → entrada com `causa:null`
    - `formatLesson`: título de 300 caracteres → 160 e termina em `…`; formato `2026-11-23 premissa-errada — path…`
    - `lessonsMentioning`: entrada cujo bullet `aplicada em` cita `FileProcessorTests.cs` casa `['fileprocessortests.cs']`; `[]` → `[]`
    - `vazio/ilegível`: `''`, `undefined` → `[]`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/lessons.test.mjs`
  - **Depende de**: T014 (só para o caso `exemplo do contrato`; o resto independe)

## Dependencies & Execution Order

- **Phase 1** (T001–T004): todas `[P]` entre si. T021 (pin graphify) e T022 (lessons) também `[P]`; T021 antes de T012/T014; T022 depois de T014.
- **Phase 2**: T005 → T006 → (T007, T008 sequenciais: ambos editam `verifiers/index.mjs`).
- **US1**: T009 (precisa T001, T002) → T010 (precisa T001, T002, T004, T005–T007) → T011 (precisa T008, T010) e T012 (precisa T010). T009 → T010 → T013 em sequência por causa de `hooks.json`.
- **US2**: T013 (precisa T003, T002, `hooks.json` após T010); T014 e T015 `[P]` a qualquer momento após Phase 1.
- **US3**: T016 precisa T003 (pode correr em paralelo com US1; FILES disjuntos).
- **US4**: T017 depois de T014 e T015.
- **Polish**: T018 depois de T009–T017; T019 por último; T020 após merge/instalação real.

### Parallel Opportunities

```text
Lote A: T001, T002, T003, T004
Lote B (após A): T005 → T006 ; em paralelo T014, T015, T016
Lote C: T007 → T008 ; depois T009 → T010 → {T011, T012} ; T013 após T010
```

## Implementation Strategy

1. **MVP** = Phase 1 + Phase 2 + T009 + T010 (verify-gate Node). Validar SC-001 antes de seguir.
2. T011/T012 (.NET, grafo) → T013–T015 (lição) → T016 (medição) → T017 → T018/T019.
3. T020 começa logo que o MVP estiver instalado: os 14 dias correm em paralelo ao resto.

**Converge (2026-11-23)**: FR-001..FR-017 e SC-001..SC-004 conferidos contra o código e os testes; nenhum trabalho não construído. SC-005 segue como T020 (manual).
