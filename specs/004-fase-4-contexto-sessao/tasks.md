# Tasks: Fase 4 — Contexto de sessão

**Input**: `specs/004-fase-4-contexto-sessao/{spec,plan,research,data-model}.md` e `contracts/*`.

**Convenções**
- `[P]` = pode rodar em paralelo com outras `[P]` da mesma onda: FILES não se sobrepõem.
- ACCEPT = testes `node:test` a CRIAR (nome + entrada + saída esperada), escritos antes da implementação.
  O teste chama o código de produção (nada de reimplementar a lógica no teste).
- Fixtures: nomes `Acme`, nenhum caminho de usuário, nenhum e-mail (`cli/test/repo-hygiene.test.mjs`).
- Testes que precisam de `git` real criam repositório em diretório temporário
  (`git -c user.email=<e-mail de teste montado em runtime> -c user.name=Acme …`). Testes com `serena`/`graphify`/`claude` reais
  usam `{ skip: <motivo> }` quando o binário falta.
- Cada tarefa roda `VALIDATE` e também `npm test` ao final (nenhuma regressão).
- Não fazer commit; o orquestrador integra.

## Onda 1 — Fundações (todas `[P]`)

- [x] T001 [P] Runner com opção `cwd`
  - Ler: `research.md` D4.
  - **FILES**: `cli/src/lib/exec.mjs`, `cli/test/exec.test.mjs`, `cli/test/helpers/fake-runner.mjs`
  - **Nota de fase**: o `cwd` do runner é **desta** tarefa; a Fase 6 (Spec Kit) o consome e não o reimplementa.
  - **DO_NOT_CHANGE**: assinatura `run(cmd, args, { timeoutMs, input, env })` e formato do resultado
    `{ code, stdout, stderr, notFound, timedOut? }`; `fakeRunner(table)` e `runner.calls` (array de strings
    `"cmd a b"`); semântica de `table[key] ?? table[cmd]`; planos `.cmd`/`.exe` do Windows.
  - **ACCEPT** (em `exec.test.mjs` e `fake-runner` via teste próprio no mesmo arquivo):
    - `runner: cwd muda o diretório do filho`: `run(process.execPath, ['-p', 'process.cwd()'], { cwd: <tmp com espaço> })`
      → `stdout.trim()` igual ao `realpath` do tmp.
    - `runner: sem cwd mantém o do processo`: mesmo comando sem `cwd` → `process.cwd()`.
    - `runner: cwd vale para .cmd` (skip fora do Windows): script `.cmd` que imprime `%CD%` → tmp.
    - `fakeRunner: callOpts registra as opções`: `r.run('x', ['a'], { cwd: '/p' })` → `r.callOpts[0].cwd === '/p'`
      e `r.calls[0] === 'x a'`.
  - **VALIDATE**: `node --test cli/test/exec.test.mjs`

- [x] T002 [P] Config: chaves novas
  - Ler: `data-model.md` (Config nova), `research.md` D1.
  - **FILES**: `plugins/deviakit-core/hooks/lib/config.mjs`, `plugins/deviakit-core/hooks/lib/config.test.mjs`, `cli/schema/config.schema.json`
  - **DO_NOT_CHANGE**: chaves/valores existentes de `DEFAULTS`; precedência projeto > global > default;
    o teste `chaves do schema == chaves de DEFAULTS` continua verdadeiro.
  - **ACCEPT** (em `config.test.mjs`):
    - `defaults da fase 4`: `DEFAULTS.dossier` deepEqual `{ versioned: false }`;
      `DEFAULTS.sessionBrief` deepEqual `{ enabled: true, maxLines: 40, compactDossierMaxLines: 120 }`.
    - `dossier.versioned:"sim" → default false + 1 erro`: arquivo de projeto `{"dossier":{"versioned":"sim"}}`.
    - `sessionBrief.compactDossierMaxLines sobrescreve`: projeto `{sessionBrief:{compactDossierMaxLines:7}}` → 7, `maxLines` segue 40.
    - o teste existente de schema passa (schema ganha `dossier.versioned` boolean default false,
      `sessionBrief.enabled` boolean default true, `sessionBrief.compactDossierMaxLines` integer mínimo 1 default 120).
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/config.test.mjs`

- [x] T003 [P] Lib do dossiê (slug, template, parse, ponteiro ativo, raiz do projeto)
  - Ler: `data-model.md`, `contracts/active-dossier.md`.
  - **FILES**: `plugins/deviakit-core/hooks/lib/dossier.mjs`, `plugins/deviakit-core/hooks/lib/dossier.test.mjs`
  - Exporta: `slugifyDossier(nome) → string|null`, `isValidSlug(s)`, `dossierTemplate(slug)`,
    `parseDossier(text) → { title, sections: Map<string,string[]> }`, `dossierPaths(root) →
    { dir, dossiers, active, state }`, `readActiveDossier(root) → { slug, file }|null`,
    `findProjectRoot(start, maxUp = 8) → string|null` (sobe procurando diretório `.deviakit`) — **re-export** de `lib/graph-refresh.mjs` (Fase 3 T012), sem reimplementar.
  - **DO_NOT_CHANGE**: nada existente (arquivo novo); só stdlib; sem import de `cli/`.
  - **ACCEPT** (`dossier.test.mjs`):
    - `slugify`: `'Fase 4 — Sessão'` → `'fase-4-sessao'`; `'ação.v2'` → `'acao.v2'`; `'  ..  '` → `null`;
      `''` → `null`; `'../etc/passwd'` → `'etc-passwd'`; `'a..b'` → `'a-b'`; `'.hidden'` → `'hidden'`;
      `'A'.repeat(100)` → 64 caracteres; todo retorno não nulo satisfaz `isValidSlug`.
    - `isValidSlug`: `'a'` e `'fase-4.x'` true; `'-a'`, `'a/b'`, `'a b'`, `''`, `'a..b'`, 65 caracteres false.
    - `template`: `dossierTemplate('x')` começa com `# Dossiê: x\n`, tem os 8 cabeçalhos `## Spec`,
      `## Tarefa atual`, `## Próximo passo`, `## Pendências`, `## Decisões`, `## Arquivos tocados`,
      `## Testes`, `## Premissas` nessa ordem, termina em `\n`, sem `\r`; `parseDossier(template)` →
      todas as seções existem e são `[]` (comentários HTML descartados, inclusive multilinha).
    - `parseDossier`: texto com `## Próximo passo\n- ligar H6\n<!-- x\ny -->\n\n## Pendências\n- a\n- b` →
      `sections.get('proximo passo')` = `['- ligar H6']`, `sections.get('pendencias')` = `['- a','- b']`;
      CRLF tratado como LF; `title` = `x` para `# Dossiê: x`.
    - `readActiveDossier`: sem arquivo → `null`; `active-dossier` = `x\n` sem `dossiers/x.md` → `null`; com
      o arquivo → `{ slug: 'x', file: <caminho de dossiers/x.md> }`; conteúdo `x\r\n` e com BOM → `x`;
      `a/b`, `..`, `../x`, vazio → `null`.
    - `findProjectRoot é o da Fase 3`: `dossier.findProjectRoot === graphRefresh.findProjectRoot` (mesma função)
    - `findProjectRoot`: de `<root>/src/a/b` com `<root>/.deviakit` → `<root>`; sem `.deviakit` → `null`;
      `.deviakit` a 9 níveis acima → `null` (maxUp 8).
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/dossier.test.mjs`

- [ ] T004 [P] Shim `bin/deviakit` e `kitRoot` no estado do install
  - Ler: `research.md` D7.
  - **FILES**: `plugins/deviakit-core/bin/deviakit`, `cli/src/install/state.mjs`, `cli/src/install.mjs`,
    `cli/test/bin-shim.test.mjs`, (se necessário) 1 teste existente de estado que compare o objeto por deepEqual
  - Shim: script Node com shebang `#!/usr/bin/env node`; resolve CLI por `DEVIAKIT_CLI` (caminho do
    `deviakit.mjs`) ou `<home>/.claude/deviakit/install-state.json` → `kitRoot` (home = `DEVIAKIT_HOME` ou
    `os.homedir()`); `spawn(process.execPath, [cli, ...argv], { stdio: 'inherit' })`; propaga exit code.
    Sem CLI → stderr pt-BR com `deviakit install`, exit 1. Marcar executável
    (`git update-index --chmod=+x`, anotar no relatório; no Windows o bit só entra no commit).
  - **DO_NOT_CHANGE**: `statePath`, `readState`, `writeState`, semântica de `backupDir`/`backups`/uniões em
    `mergeState`; formato das demais chaves do estado; saída do `install`.
  - **ACCEPT** (`bin-shim.test.mjs`; fixture de kit falso com `cli/bin/deviakit.mjs` que imprime
    `JSON.stringify(process.argv.slice(2))` e sai com 3):
    - `mergeState grava kitRoot`: `mergeState(null, { kitVersion: '0.1.0', kitRoot: '/k' }).kitRoot === '/k'`;
      sem `kitRoot` na chamada e `prev.kitRoot = '/a'` → `'/a'`.
    - `persistState grava kitRoot do io`: `persistState({ io: { kitRoot: '/k', now }, flags: { home }, manifest: { kitVersion: '0.1.0' } }, {})`
      → `readState(home).kitRoot === '/k'`.
    - `shim: encaminha argumentos e exit code`: `DEVIAKIT_HOME=<tmp>` com estado `{ kitRoot: <kit falso> }`;
      `spawnSync(node, [shim, 'doctor', '--json'])` → stdout `["doctor","--json"]`, status 3.
    - `shim: DEVIAKIT_CLI vence o estado`.
    - `shim: argumento com espaço chega inteiro` (`'a b'` → `["a b"]`).
    - `shim: sem estado e sem env` → status 1, stderr contém `deviakit install`.
    - `shim: estado com kitRoot inexistente` → status 1, stderr cita o caminho.
  - **VALIDATE**: `node --test cli/test/bin-shim.test.mjs`

- [ ] T008 [P] Detecção de stacks + passo `stacks`
  - Ler: `contracts/init-steps.md`, `data-model.md` (Passo do init), spec §8 passo 1.
  - **FILES**: `cli/src/init/stacks.mjs`, `cli/src/init/steps/stacks.mjs`, `cli/test/init/stacks.test.mjs`
  - `detectStacks(root, { maxDepth = 3 }) → { stacks: ('dotnet'|'ts'|'python')[], evidence }`
    (ordem fixa dotnet, ts, python; ignora `node_modules`, `bin`, `obj`, `.git`, `graphify-out`, `.serena`,
    `.deviakit`); `parseStackFlag(v) → string[]|null` (`'auto'`/ausente → null; `'dotnet,ts'`; inválido →
    `UsageError` pt-BR de `install.mjs`). Passo: `id='stacks'`, `order=10`; preenche `ctx.stacks` (flag
    vence a detecção); Outcome ok `stacks: dotnet, ts` / warn `nenhum stack detectado` / ok
    `python detectado (stack futuro, sem plugin)`. `python` NÃO entra em `ctx.stacks`.
  - **DO_NOT_CHANGE**: `UsageError`/`parseFlags` de `cli/src/install.mjs` (só importar).
  - **ACCEPT** (`stacks.test.mjs`, fixtures em tmp):
    - `*.sln` na raiz → `['dotnet']`; só `src/Acme.Core/Acme.Core.csproj` (prof. 2) → `['dotnet']`.
    - `package.json` sem `tsconfig.json` → `[]`; os dois no mesmo dir `web/` → `['ts']`.
    - `pyproject.toml` → evidência python e `stacks` sem `python`... (`detectStacks` devolve `['python']`; o passo é quem não o põe em `ctx.stacks`).
    - `.sln` + `web/package.json` + `web/tsconfig.json` → `['dotnet','ts']` (ordem fixa).
    - `node_modules/x/package.json`+`tsconfig.json`, `bin/a.csproj`, `obj/a.csproj` ignorados → `[]`.
    - `.csproj` em prof. 4 → `[]`; prof. 3 → `['dotnet']`.
    - `parseStackFlag`: `'auto'` → null; `undefined` → null; `'dotnet,ts'` → `['dotnet','ts']`; `'java'` → lança `UsageError`.
    - `run(ctx)` do passo: `ctx.flags.stack = ['ts']` em projeto com `.sln` → `ctx.stacks === ['ts']`;
      sem flag → detecção; nenhum stack → Outcome `warn`, `ctx.stacks === []`.
  - **VALIDATE**: `node --test cli/test/init/stacks.test.mjs`

- [ ] T016 [P] Checks `project:*` do `doctor`
  - Ler: spec §5.5 "no diretório atual", spec.md US5.
  - **FILES**: `cli/src/doctor/project-checks.mjs`, `cli/src/doctor/checks.mjs`, `cli/test/doctor-project.test.mjs`
  - Depende de T001 (runner `cwd`). `projectChecks(ctx) → Check[]` (ctx = `{ runner, cwd }`); em
    `runChecks`, uma linha `checks.push(...(await projectChecks(ctx)))` após `configCheck`.
    Ids: `project:init`, `project:serena`, `project:graph`, `project:dossier`. Nunca `fail`.
  - **DO_NOT_CHANGE**: ids/ordem/semântica dos checks existentes; `doctor.mjs`; formato `{id,status,message,fix?}`;
    `formatText` ≤ 40 linhas; `--json`.
  - **ACCEPT** (`doctor-project.test.mjs`, runner falso):
    - `sem .deviakit`: devolve exatamente 1 check `project:init`, `warn`, `fix` contém `deviakit init`.
    - `projeto completo` (`.deviakit/config.json`, `.serena/project.yml`, `.mcp.json` com `mcpServers.serena`,
      `graphify-out/graph.json` com mtime agora; runner `git log -1 --format=%ct` → hora anterior ao mtime):
      `project:init`, `project:serena`, `project:graph` todos `ok`; sem `project:dossier`.
    - `serena: .mcp.json sem serena` → `project:serena` warn; `project.yml` ausente → warn; fix `deviakit init`.
    - `grafo mais antigo que HEAD` (mtime = T0, commit = T0 + 3600 s) → `project:graph` warn, mensagem contém
      `desatualizado`, fix `graphify update .`.
    - `grafo ausente` → warn, fix `graphify extract . --code-only`.
    - `git indisponível` (notFound) → `project:graph` ok com mensagem `presente` (sem idade).
    - o runner recebeu `cwd` = raiz do projeto na chamada de git (`callOpts`).
    - `active-dossier` = `x` sem `dossiers/x.md` → `project:dossier` warn; com o arquivo → ok.
    - `nunca fail`: em 6 combinações de arquivos ausentes/corrompidos (`.mcp.json` com JSON inválido; `config.json` inválido) nenhum status é `fail`.
    - `doctor main(['--json'], { cwd })` em projeto completo: saída ≤ 40 linhas no modo texto e `ok: true`.
  - **VALIDATE**: `node --test cli/test/doctor-project.test.mjs cli/test/doctor.test.mjs`

## Onda 2 — Hooks (sequencial: compartilham `hooks.json`)

- [ ] T005 H6: lógica do brief
  - Ler: `contracts/session-brief.md`, `contracts/lessons-format.md`, `data-model.md`. Depende de T002, T003.
  - **FILES**: `plugins/deviakit-core/hooks/lib/session-brief.mjs`, `plugins/deviakit-core/hooks/lib/session-brief.test.mjs`
  - Exporta `buildBrief`, `parseLessons`, `fmtAge`, `defaultGit`. `parseLessons` = `parseLessonEntries(...).slice(-n).map(formatLesson)` importados de `hooks/lib/lessons.mjs` (Fase 3 T022); **sem regex própria**. `fmtAge` é reutilizada pela Fase 5 (impact-brief).
  - **DO_NOT_CHANGE**: `runtime.mjs`, `config.mjs` (só consumir), `dossier.mjs` (só consumir).
  - **ACCEPT** (`session-brief.test.mjs`; git injetado = tabela `args.join(' ') → saída`):
    - `fmtAge`: 0→`agora`, 59→`agora`, 60→`1min`, 3599→`59min`, 3600→`1h`, 86399→`23h`, 86400→`1d`.
    - `parseLessons usa o parser da Fase 3`: o resultado de `parseLessons(t)` deepEqual `parseLessonEntries(t).slice(-3).map(formatLesson)` para o mesmo texto
    - `parseLessons`: arquivo no formato da Fase 3 com 5 entradas `## AAAA-MM-DD · classe · título` (com bullets) + uma entrada dentro de comentário HTML + cabeçalho `## fora do padrão` → devolve as 3 últimas entradas válidas, na ordem, como `AAAA-MM-DD classe — título`; título de 300 caracteres → 160; arquivo vazio → `[]`.
    - `brief startup completo`: fixture com `.deviakit/` (dossiê ativo com Spec/Tarefa atual/Próximo passo/Pendências,
      3 lições), `graphify-out/graph.json`; git: branch `feat/x`, `status --short` = ` M src/a.ts\n?? b.ts`,
      `diff --stat` = 1 arquivo +3 -1. Resultado: 1ª linha `DEVIAKIT brief (startup)`; contém, nesta ordem,
      `branch: feat/x*`, `dossiê ativo: fase-4-sessao`, `  próximo passo: …`, `grafo: `, `lições recentes:`,
      `status: 2 alterado(s)`, `diff: 1 arquivo(s), +3 -1`; `lines` = nº real de linhas ≤ 40.
    - `corte por maxLines`: `maxLines: 8` com todos os blocos → ≤ 8 linhas, última casa `/^… \(\+\d+ linhas omitidas\)$/`,
      cabeçalho, branch e dossiê presentes; `diff:` e `status:` ausentes.
    - `corte por caracteres`: dossiê com linha de 50.000 caracteres em cada seção → `text.length <= 9000`.
    - `compact`: dossiê com 30 itens em `## Decisões` → todos presentes; sem `status:`/`diff:`;
      `compactDossierMaxLines: 10` → no máx. 10 linhas de dossiê.
    - `fail-open`: git devolve `null` sempre → texto tem cabeçalho e dossiê, sem exceção; sem `status:`/`diff:`/`branch:`.
    - `sem .deviakit`: `startup` → contém `projeto sem .deviakit/ — \`deviakit init\` prepara o contexto`; `resume` → não contém.
    - `grafo`: mtime < commit HEAD → contém `(desatualizado)`; mtime ≥ commit → não contém; sem `graph.json` e com
      `.deviakit/` → `grafo: ausente`.
    - `dossiê ativo órfão` (aponta para arquivo inexistente) → sem bloco de dossiê.
    - `sem imperativos`: nenhuma linha começa com `Execute`, `Rode`, `Use`, `Leia` (texto são fatos, research D5).
    - `git real` (repo tmp com 1 commit + 1 arquivo modificado + `defaultGit`): contém o nome da branch real e a linha ` M <arquivo>`.
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/session-brief.test.mjs`

- [ ] T006 H6: entrada do hook + registro em `hooks.json`
  - Ler: `contracts/session-brief.md`, research D5. Depende de T005.
  - **FILES**: `plugins/deviakit-core/hooks/session-brief.mjs`, `plugins/deviakit-core/hooks/session-brief.test.mjs`, `plugins/deviakit-core/hooks/hooks.json`
  - Hook: `runHook('session-brief', …, { timeoutMs: 5000 })`; `config.sessionBrief.enabled === false` →
    `{ decision: 'allow' }`; senão `{ decision: 'context', text }`. `hooks.json`: nova chave `SessionStart` com
    matcher `startup|resume|clear|compact|fork`, `command` `node "${CLAUDE_PLUGIN_ROOT}/hooks/session-brief.mjs"`, `timeout` 10.
  - **DO_NOT_CHANGE**: todas as entradas existentes de `PreToolUse`, `PostToolUse` (H9), `Stop` (H10) e `UserPromptSubmit` (H11) já presentes (comparar por **inclusão** de cada entrada anterior, lida do arquivo no início da tarefa e colada como literal no teste; nunca igualdade do array inteiro, porque a Fase 5 acrescenta mais);
    `runtime.mjs`.
  - **ACCEPT** (`session-brief.test.mjs`, processo real com stdin; `DEVIAKIT_HOME=<tmp>`):
    - `resume em fixture git`: payload `{hook_event_name:'SessionStart',source:'resume',cwd}` → stdout JSON com
      `hookSpecificOutput.hookEventName === 'SessionStart'` e `additionalContext` começando `DEVIAKIT brief (resume)`; exit 0.
    - `stdin inválido`: stdout vazio, exit 0, `hooks.log` com linha `decision:"error"`.
    - `cwd inexistente`: exit 0 e stdout vazio.
    - `sessionBrief.enabled=false` em `.deviakit/config.json`: stdout vazio.
    - `hooks.json`: JSON válido; `hooks.SessionStart[0].matcher === 'startup|resume|clear|compact|fork'`; comando contém
      `session-brief.mjs`; `timeout > 5` (maior que o `timeoutMs` interno de 5000 ms → Constituição II);
      cada entrada de `PreToolUse`/`PostToolUse`/`Stop`/`UserPromptSubmit` anterior continua presente, igual (fixture literal por entrada; inclusão, não igualdade do array).
    - `latência`: 20 execuções em repo tmp (500 arquivos versionados) → p95 ≤ 1000 ms (≤ 2000 ms quando `process.env.CI`); imprime o p95.
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/session-brief.test.mjs plugins/deviakit-core/hooks/lib/runtime.test.mjs`

- [ ] T007 H7 graph-refresh + registro em `hooks.json`
  - Ler: `contracts/graph-dirty.md`. Depende de T003, T006 (mesmo `hooks.json`).
  - **FILES**: `plugins/deviakit-core/hooks/graph-refresh.mjs`, `plugins/deviakit-core/hooks/graph-refresh.test.mjs`, `plugins/deviakit-core/hooks/hooks.json`
  - Hook: `runHook('graph-refresh', …)`; usa `findProjectRoot`, `isCodeFile` (de `lib/guard-common.mjs`) e grava o marcador
    com `fs.writeFileSync(..., { flag: 'wx' })` (não reescreve). `hooks.json`: `PostToolUse` matcher `Edit|Write|MultiEdit`.
  - **DO_NOT_CHANGE**: `SessionStart`, `PreToolUse`, o item H9 de `PostToolUse` (Fase 3; o H7 entra como **item separado** no mesmo array), `Stop` e `UserPromptSubmit`; `guard-common.mjs`.
  - **ACCEPT** (`graph-refresh.test.mjs`, processo real):
    - `Edit de src/Foo.cs com .deviakit`: cria `.deviakit/state/graph-dirty` com 1 linha que casa
      `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z\n$/`; 2ª edição não altera o conteúdo.
    - `Write`/`MultiEdit` idem; `file_path` relativo resolve contra `cwd`.
    - `cwd em subpasta src/`: marcador na raiz que tem `.deviakit`.
    - `sem marcador`: arquivo `.md`; arquivo fora da raiz; `node_modules/x/a.js`; `graphify-out/a.js`; `.git/a.js`;
      `tool_input` sem `file_path`; projeto sem `.deviakit/` — todos: nenhum arquivo criado, exit 0, stdout vazio.
    - `stdin inválido`: exit 0 e linha de erro no `hooks.log`.
    - `hooks.json`: `hooks.PostToolUse` contém item com matcher `Edit|Write|MultiEdit` e comando `graph-refresh.mjs`;
      o item H9 (`change-tracker.mjs`, Fase 3) segue em `PostToolUse`; `SessionStart`, `PreToolUse`, `Stop` e `UserPromptSubmit` intactos (inclusão por entrada).
    - `latência`: 20 execuções, p95 ≤ 600 ms (≤ 1200 ms em CI) — dentro do desvio documentado de Node/Windows.
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/graph-refresh.test.mjs`

## Onda 3 — `deviakit init`

- [ ] T009 Framework do init + helpers de teste
  - Ler: `contracts/init-steps.md`, `data-model.md`. Depende de T001, T008.
  - **FILES**: `cli/src/init.mjs`, `cli/src/init/registry.mjs`, `cli/bin/deviakit.mjs`, `cli/test/init/init-framework.test.mjs`, `cli/test/init/helpers.mjs`
  - `main(argv, ioIn)` via `runCommand('init', …)` (raiz = `ioIn.cwd ?? process.cwd()`; `ioIn.stepsDir` injeta diretório de
    passos nos testes); flags `--dry-run`, `--stack <auto|dotnet,ts|…>` e as **declaradas pelos passos** (`export const flags = ['with-db']`, ver `contracts/init-steps.md`; `ctx.flags.withDb`); `loadSteps(dir?)` (devolve também as flags declaradas); `runInit(ctx)`.
    `COMMANDS` ganha `'init'`. `helpers.mjs` exporta `makeProject({ dotnet, ts, git, files })`, `treeHash(dir)`
    (sha256 de todos os arquivos exceto `.git/`, caminhos normalizados, ordenado), `effectRunner(table)` (envolve
    `fakeRunner` e permite efeitos em disco por comando) e `fakeKit({ adapters })` (kitRoot tmp com cópia do manifest).
  - **DO_NOT_CHANGE**: `runCommand`, `makeReporter`, `makeIo`, `parseFlags` em `cli/src/install.mjs` (só importar);
    os 5 comandos existentes em `COMMANDS`.
  - **ACCEPT** (`init-framework.test.mjs`):
    - `loadSteps ordena`: dir tmp com `a.mjs` (order 30), `b.mjs` (10), `c.mjs` (id `a-c`, order 10) → ids `['a-c','b','a']`... ordem por `order` e desempate por `id` (`a-c` < `b`).
    - `loadSteps recusa`: `id` duplicado; sem `run`; `order` não inteiro; `id` com maiúscula; arquivo com erro de sintaxe → cada
      caso lança `Error` cuja mensagem cita o nome do arquivo e está em pt-BR.
    - `plugável`: dir com passos 40 e 50 + `zz.mjs` (order 45) → a ordem **de execução** registrada é 40, 45, 50, sem tocar o framework.
    - `runInit`: Outcomes viram linhas `✓/⚠/✗` (via `makeReporter`); passo que lança → linha `✗ <id>` e os seguintes
      ainda rodam; exit 1; linha final `✗ init concluído — 1 falha(s)`; sem falhas → exit 0 e `✓ init concluído — 0 falha(s)`.
    - `--dry-run`: `ctx.flags.dryRun === true`; exit 0 mesmo com Outcome `warn`; linha final contém `(dry-run)`.
    - `ctx`: tem `root`, `stacks: []`, `ignore: []`, `suggestions: []`, `shared: {}`, `runner`, `manifest`, `kitRoot`.
    - `--stack java` → exit 2 e `uso: deviakit init`; `--bogus` → exit 2.
    - `flag declarada por passo`: dir com `x.mjs` exportando `flags=['with-x']` → `--with-x` aceito e `ctx.flags.withX===true`; sem o passo, `--with-x` → exit 2; sem a flag → `withX===false`.
    - `CLI real`: `node cli/bin/deviakit.mjs init --bogus` → status 2, stderr contém `uso: deviakit init`.
    - `helpers.treeHash`: determinístico; muda ao alterar 1 byte; ignora `.git/`.
  - **VALIDATE**: `node --test cli/test/init/init-framework.test.mjs`

- [ ] T010 [P] Passo `plugins` (adapters no escopo do projeto)
  - Ler: `research.md` D4, spec FR-009. Depende de T009.
  - **FILES**: `cli/src/init/steps/plugins.mjs`, `cli/test/init/step-plugins.test.mjs`
  - `id='plugins'`, `order=20`. Usa `readJsonPreserving`/`writeJsonPreserving`; `runner.run('claude', [...], { cwd: root, timeoutMs: 120000 })`.
  - **DO_NOT_CHANGE**: `deviakit.manifest.json`; módulos de `cli/src/install/*`.
  - **ACCEPT** (`step-plugins.test.mjs`; `fakeKit({ adapters: ['deviakit-dotnet','deviakit-ts'] })`):
    - `stacks [dotnet,ts], nada habilitado`: chamadas, nesta ordem, `claude plugin install deviakit-dotnet@deviakit --scope project`
      e `… deviakit-ts@deviakit --scope project`; ambas com `callOpts.cwd === root`; Outcomes `ok`.
    - `já habilitado` (`.claude/settings.json` com `enabledPlugins` dos dois = true): zero chamadas ao `claude`; Outcomes `ok` `inalterado`; arquivo byte-idêntico.
    - `adapter inexistente no kit` (`fakeKit({ adapters: [] })`): Outcome `warn` contendo `ainda não disponível`; zero chamadas; sem `.claude/settings.json`.
    - `claude ausente` (notFound): grava `enabledPlugins` direto, **preservando** `permissions` e CRLF/indent 4 do arquivo; Outcome `warn` com `claude plugin install`.
    - `claude falha` (code 1, stderr `boom`): Outcome `fail` com `boom`.
    - `dry-run`: zero chamadas de escrita, arquivo intocado, Outcomes `warn` `dry-run`.
    - `stacks []` → nenhum Outcome de erro, zero chamadas; plugin sem `enableWhen` (`deviakit-db`) nunca tocado; stack `ts` só → só `deviakit-ts`.
  - **VALIDATE**: `node --test cli/test/init/step-plugins.test.mjs`

- [ ] T011 [P] Passo `serena`
  - Ler: `research.md` D2. Depende de T009.
  - **FILES**: `cli/src/init/steps/serena.mjs`, `cli/test/init/step-serena.test.mjs`
  - `id='serena'`, `order=30`. Fluxo: `serena start-mcp-server --help` (read-only) deve conter `--project-from-cwd`;
    `serena project create <root> [--language <l>]…` (cwd root) se `.serena/project.yml` falta
    (`dotnet→csharp`, `ts→typescript`); `.mcp.json` via `readJsonPreserving`/`writeJsonPreserving` (arquivo novo:
    2 espaços, LF, newline final); empurra em `ctx.suggestions` o lembrete de aprovar o servidor no Claude Code.
  - **DO_NOT_CHANGE**: `cli/src/lib/fsx.mjs`; entradas alheias do `.mcp.json`.
  - **ACCEPT** (`step-serena.test.mjs`):
    - `cria project.yml`: stacks `['dotnet','ts']` e sem `.serena/project.yml` → chamada exata
      `serena project create <root> --language csharp --language typescript`; sem stacks → sem `--language`.
    - `project.yml existe` → nenhuma chamada `project create`.
    - `.mcp.json ausente` → criado e `JSON.parse` deepEqual
      `{ mcpServers: { serena: { type:'stdio', command:'serena', args:['start-mcp-server','--context','claude-code','--project-from-cwd'], env:{} } } }`; texto começa `{\n  "mcpServers"`, termina `}\n`, sem `\r`.
    - `.mcp.json com outro servidor` (BOM, CRLF, indent 4): `serena` acrescentado; servidor alheio idêntico; BOM, CRLF e indent 4 preservados.
    - `serena já configurado` (entrada `serena` com `--context ide-assistant --project .`): bytes do arquivo inalterados; Outcome `ok` `já configurado`.
    - `2ª execução`: `.mcp.json` byte-idêntico; sem `project create`.
    - `serena ausente` (notFound): Outcome `warn` com correção; `.mcp.json` não escrito.
    - `serena antigo` (`--help` sem `--project-from-cwd`): `warn`; `.mcp.json` não escrito.
    - `.mcp.json` com JSON inválido → `fail`; bytes inalterados.
    - `dry-run`: nada escrito, sem `project create`.
    - `serena real` (skip se ausente): repo git tmp com `a.ts`; rodar o passo com runner real 2× → `project.yml` existe;
      `treeHash` igual entre 1ª e 2ª; exit sem `fail`.
  - **VALIDATE**: `node --test cli/test/init/step-serena.test.mjs`

- [ ] T012 [P] Passo `graphify`
  - Ler: `research.md` D3. Depende de T009.
  - **FILES**: `cli/src/init/steps/graphify.mjs`, `cli/test/init/step-graphify.test.mjs`
  - `id='graphify'`, `order=40`. Comandos (cwd = root): `graphify install --project` se
    `.claude/skills/graphify/SKILL.md` falta; `graphify extract . --code-only` (`timeoutMs: 600000`) se
    `graphify-out/graph.json` falta; `graphify hook status` (read-only) → se `post-commit: not installed`, `graphify hook install`;
    saída `Not in a git repository.` → `warn` e pula. Empurra em `ctx.suggestions`: `graphify cluster-only . (gera graphify-out/GRAPH_REPORT.md)`.
  - **DO_NOT_CHANGE**: nada fora destes 2 arquivos.
  - **ACCEPT** (`step-graphify.test.mjs`, `effectRunner` com efeitos em disco):
    - `tudo ausente (git real)`: chamadas exatas, em ordem: `graphify install --project`, `graphify extract . --code-only`,
      `graphify hook status`, `graphify hook install`; extract recebe `timeoutMs 600000`; todas com `cwd = root`.
    - `2ª execução`: só `graphify hook status` (que agora diz `post-commit: installed`); nenhuma escrita.
    - `fora de git`: status `Not in a git repository.` → install e extract rodam; `hook install` não; Outcome `warn` `não é repositório git`.
    - `graph.json existe` → sem `extract`; `SKILL.md` existe → sem `install --project`.
    - `graphify ausente` (notFound) → 1 Outcome `warn` com `deviakit install`; zero escrita.
    - `extract falha` (code 1, stderr `boom`) → Outcome `fail` contendo `boom`; `hook status`/`install` ainda são tentados.
    - `dry-run`: só `graphify hook status`; Outcomes `warn` `dry-run`.
    - `graphify real` (skip se ausente): repo git tmp com `src/a.ts` (2 funções); passo 2× com runner real → `graphify-out/graph.json`
      existe; `treeHash` entre execuções difere **no máximo** em `graphify-out/cache/**` (asserção explícita da exceção); `.claude/skills/graphify/SKILL.md` existe.
  - **VALIDATE**: `node --test cli/test/init/step-graphify.test.mjs`

- [ ] T013 [P] Passos `dotdir` e `gitignore`
  - Ler: `contracts/gitignore-block.md`, `contracts/lessons-format.md`, `data-model.md` (Config nova). Depende de T009, T002.
  - **FILES**: `cli/src/init/steps/dotdir.mjs`, `cli/src/init/steps/gitignore.mjs`, `cli/test/init/step-dotdir.test.mjs`, `cli/test/init/step-gitignore.test.mjs`
  - `dotdir` (`order=50`): cria `.deviakit/config.json` = `{\n  "dossier": {\n    "versioned": false\n  }\n}\n`,
    `lessons.md` (cabeçalho do contrato), `dossiers/` e `state/`; nunca sobrescreve. `gitignore` (`order=60`): relê a
    config com `loadConfig({ cwd: root, home: ctx.flags.home })` e mantém o bloco do contrato, preservando EOL/BOM.
  - **DO_NOT_CHANGE**: `config.mjs` (só consumir); conteúdo alheio do `.gitignore`.
  - **ACCEPT**:
    - dotdir `cria tudo`: em projeto vazio → 4 itens existem; `config.json` byte a byte igual ao literal acima;
      `parseLessons(lessons.md)` → `[]` e o arquivo contém `# Lições do projeto` e menciona `lesson-loop` só dentro de comentário HTML.
    - dotdir `não sobrescreve`: `config.json`/`lessons.md` editados pelo usuário continuam byte-idênticos após o passo.
    - dotdir `config inválido` (`{nope`): Outcome `warn`, bytes inalterados.
    - dotdir `dry-run`: nada criado; `2ª execução` não altera `treeHash`.
    - gitignore `arquivo novo`: conteúdo == bloco de `contracts/gitignore-block.md` com a linha `.deviakit/dossiers/`, delimitadores
      exatos, terminando em `\n`, sem os comentários explicativos do contrato.
    - gitignore `dossier.versioned=true` (em `.deviakit/config.json`) → bloco sem a linha `.deviakit/dossiers/`; voltando a `false`
      e rodando de novo → a linha volta (mesmo lugar do bloco).
    - gitignore `preserva`: arquivo com `node_modules/\r\n` (CRLF) e BOM → bloco anexado com CRLF, linha em branco antes, BOM mantido, bytes anteriores idênticos.
    - gitignore `bloco antigo` (versão sem `.serena/cache/`) no meio do arquivo → substituído no lugar; bytes antes e depois idênticos.
    - gitignore `abertura sem fechamento` → `warn`, arquivo inalterado.
    - gitignore `ctx.ignore`: `['x/y','x/y','z/']` → `x/y` aparece 1×, `z/` depois dele, antes de `# <<< deviakit`.
    - gitignore `2ª execução` → bytes idênticos; `dry-run` → arquivo intocado.
  - **VALIDATE**: `node --test cli/test/init/step-dotdir.test.mjs cli/test/init/step-gitignore.test.mjs`

- [ ] T014 [P] Passo `suggest`
  - Ler: spec §8 passo 8. Depende de T009.
  - **FILES**: `cli/src/init/steps/suggest.mjs`, `cli/test/init/step-suggest.test.mjs`
  - `id='suggest'`, `order=80`. Só devolve Outcomes `ok` com texto; nunca executa comando.
  - **DO_NOT_CHANGE**: nada.
  - **ACCEPT**:
    - `sempre sugere context-bootstrap`: algum Outcome contém `context-bootstrap` e `preparar projeto para IA`.
    - `architecture-rules` só se `<kitRoot>/plugins/deviakit-core/skills/architecture-rules/` existe (teste cria e remove o dir).
    - `ctx.suggestions` aparece depois, na ordem de inserção, sem duplicar.
    - `/dk-dossier` citado como forma de iniciar a feature.
    - `zero chamadas` ao runner (`runner.calls` vazio) e `dry-run` não muda nada.
  - **VALIDATE**: `node --test cli/test/init/step-suggest.test.mjs`

- [ ] T015 E2E do init: idempotência e preservação
  - Ler: spec.md US2, SC-001, SC-004. Depende de T010–T014, T016.
  - **FILES**: `cli/test/init/e2e.test.mjs`
  - **DO_NOT_CHANGE**: qualquer arquivo de produção (se o e2e falhar, abrir correção na tarefa dona e registrar).
  - **ACCEPT**:
    - `registro padrão`: `loadSteps()` (diretório real) contém `stacks, plugins, serena, graphify, dotdir, gitignore, suggest`
      como subsequência na ordem das tabelas de `init-steps.md` (Fases 5/6 podem intercalar `speckit`, `docs-ingest`, `mcp-hygiene`, `db-plugin`, `index`).
    - `init 2×`: fixture `.sln` + `web/package.json`+`web/tsconfig.json` + git real com 1 commit, `fakeKit` com os 2 adapters,
      `effectRunner` que emula serena/graphify/claude com efeitos em disco → exit 0 nas duas; `treeHash` após a 2ª == após a 1ª;
      2ª execução sem chamadas `install|create|extract|hook install`; saída contém `✓ init concluído — 0 falha(s)`.
    - `1ª execução cria`: `.mcp.json` com `serena`; `.serena/project.yml`; `.deviakit/{config.json,lessons.md,dossiers,state}`;
      `.gitignore` com bloco; `.claude/settings.json` com `enabledPlugins` dos 2 adapters; `graphify-out/graph.json`.
    - `preserva conteúdo do usuário`: `.gitignore` (`dist/`), `.mcp.json` (servidor `asaas`), `.claude/settings.json` (`permissions`) pré-existentes → trechos intactos após `init`.
    - `ordem dos merges de settings.json`: com `graphify install --project` real-like gravando `hooks` em `.claude/settings.json`
      DEPOIS de `plugins`, `enabledPlugins` e `hooks` coexistem (emulado no `effectRunner`); e na ordem inversa também.
    - `dry-run`: `treeHash` antes == depois; exit 0.
    - `doctor depois do init`: `doctor --json` com `cwd` = fixture e máquina falsa → todos os `project:*` com `status: 'ok'`.
    - `init real` (skip se `serena` ou `graphify` ausentes): repo git tmp com `src/a.ts`; `claude` falso; init 2×; `treeHash` igual
      exceto `graphify-out/cache/**`; exit 0.
  - **VALIDATE**: `node --test cli/test/init/e2e.test.mjs`

## Onda 4 — Dossiê, comandos, skills, docs

- [ ] T017 CLI `deviakit dossier`
  - Ler: spec.md US3, `data-model.md`, `contracts/active-dossier.md`. Depende de T003, T009 (`COMMANDS`).
  - **FILES**: `cli/src/dossier.mjs`, `cli/bin/deviakit.mjs`, `cli/test/dossier.test.mjs`
  - `main(argv, ioIn)`: `deviakit dossier [nome] [--list]`. Rejeita **antes** de normalizar nomes com `/`, `\` ou segmento `..`
    (exit 2). Cria com `dossierTemplate`, grava `active-dossier` com `writeAtomic` (`fsx.mjs`). Raiz via `findProjectRoot(cwd)`.
  - **DO_NOT_CHANGE**: formato de `active-dossier` e do template (vêm de `dossier.mjs`, T003); demais comandos de `COMMANDS`.
  - **ACCEPT** (`dossier.test.mjs`):
    - `cria e ativa`: `dossier "Fase 4 sessão"` → exit 0; `dossiers/fase-4-sessao.md` == `dossierTemplate('fase-4-sessao')`;
      `active-dossier` == `fase-4-sessao\n`; stdout contém `dossiê ativo: fase-4-sessao`.
    - `repetir não reescreve`: 2ª chamada → conteúdo e `mtimeMs` do dossiê inalterados (edição manual no arquivo sobrevive).
    - `trocar ativo`: segundo nome muda `active-dossier`; o primeiro arquivo permanece.
    - `sem nome`: com ativo → `dossiê ativo: x`; sem ativo → `nenhum dossiê ativo`; exit 0.
    - `--list`: slugs em ordem alfabética, `*` no ativo.
    - `rejeita`: `'..'`, `'a/b'`, `'a\\b'`, `'a/../../x'`, `'!!!'` (vazio após normalizar) → exit 2, nada escrito (nem fora do projeto).
    - `sem .deviakit` → exit 1, mensagem contém `deviakit init`.
    - `subpasta`: cwd `<root>/src/a` funciona; escreve em `<root>/.deviakit`.
    - `escrita atômica`: após o comando não resta arquivo `.active-dossier.deviakit-tmp-*`.
    - `CLI real`: `node cli/bin/deviakit.mjs dossier --bogus` → status 2, stderr `uso: deviakit dossier`.
  - **VALIDATE**: `node --test cli/test/dossier.test.mjs`

- [ ] T018 [P] Comandos `/dk-dossier` e `/dk-doctor`
  - Ler: `research.md` D6, D7. Depende de T004, T017.
`  - **FILES**: `plugins/deviakit-core/commands/dk-dossier.md`, `plugins/deviakit-core/commands/dk-doctor.md`, `cli/test/commands.test.mjs`; **também** `plugins/deviakit-core/commands/dk-metrics.md` e `cli/test/plugin-commands.test.mjs` (Fase 3 T015): com o shim `deviakit` existindo, `dk-metrics` passa a usar `deviakit metrics $ARGUMENTS` (`allowed-tools: Bash(deviakit metrics:*)`) como os demais comandos, em vez do caminho `${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs` que só funciona dentro do clone; os 2 casos de `dk-metrics` do teste da Fase 3 (`chama o CLI do kit`, `caminho do CLI resolve no repo`) são trocados por `usa o shim: corpo contém `deviakit metrics $ARGUMENTS``
  - Frontmatter: `description` (pt-BR), `argument-hint: [nome]` (dossier), `allowed-tools: Bash(deviakit dossier:*)` / `Bash(deviakit doctor:*)`.
    Corpo curto: mandar rodar `deviakit dossier $ARGUMENTS` / `deviakit doctor` pelo Bash e mostrar a saída; dossier cita a skill `feature-dossier` para preencher. Sem sintaxe de injeção `!`.
  - **DO_NOT_CHANGE**: `plugin.json` (descoberta de `commands/` é por convenção).
  - **ACCEPT** (`commands.test.mjs`):
    - `frontmatter`: os 2 arquivos têm `description:` não vazia; `allowed-tools` exatos acima; dossier tem `argument-hint`.
    - `$ARGUMENTS` aparece em `dk-dossier.md`; `feature-dossier` citado; nenhum `` !` `` no corpo.
    - `higiene`: sem caminho de usuário/e-mail (`PRIVATE` e `loadDenylist()` importados de `cli/test/helpers/privacy.mjs`, Fase 3 T015; `skills.test.mjs` também os importa de lá).
    - `shim existe`: `plugins/deviakit-core/bin/deviakit` existe e começa com `#!/usr/bin/env node`.
    - `claude plugin validate plugins/deviakit-core` sai 0 (skip se `claude` ausente).
  - **VALIDATE**: `node --test cli/test/commands.test.mjs`

- [ ] T019 [P] Skills `feature-dossier` (S2) e `context-bootstrap` (S1)
  - Ler: spec §7.3 S1/S2, `data-model.md` (Dossiê), `contracts/active-dossier.md`. Depende de T003.
  - **FILES**: `plugins/deviakit-core/skills/feature-dossier/SKILL.md`, `plugins/deviakit-core/skills/context-bootstrap/SKILL.md`,
    `plugins/deviakit-core/skills/context-bootstrap/references/module-claude-md.md`, `cli/test/skills-phase4.test.mjs`
  - Conteúdo exigido — **feature-dossier**: quando iniciar/retomar (`/dk-dossier`); passos: `deviakit dossier <nome>` cria/ativa; preencher
    `## Spec` com link (objetivo e requisitos ficam na spec do Spec Kit, não copiar); atualizar ao fim de cada etapa as seções
    (`Tarefa atual` do `tasks.md`, `Próximo passo`, `Pendências`, `Decisões` com porquê, `Arquivos tocados`, `Testes`, `Premissas`); regra
    "só estado vivo, ≤ 1 linha por item"; após `/clear` o H6 reinjeta (não reler o que o dossiê resume); `active-dossier` é gravado só pelo CLI.
    **context-bootstrap**: gatilho "preparar projeto para IA"/1ª sessão sem `.deviakit/`; checa `deviakit doctor`/`init`; usa
    `graphify-out/GRAPH_REPORT.md` (communities) e `.deviakit/boundaries.json` (se existir) para decidir módulos; gera `CLAUDE.md` por módulo
    (≤ 40 linhas: responsabilidade, entry points, dependências, invariantes, "não mexer", comandos de teste) usando o modelo em
    `references/module-claude-md.md`; memórias Serena `flow-<nome>` (cadeia de símbolos ponta a ponta via `find_symbol`/`graphify path`);
    invariante sem evidência marcada `(a confirmar)`; não inventar; mostrar plano e módulos ao usuário antes de gravar.
  - **DO_NOT_CHANGE**: skills existentes; `cli/test/skills.test.mjs`.
  - **ACCEPT** (`skills-phase4.test.mjs`):
    - `frontmatter`: `name:` igual ao diretório e `description:` não vazia em cada skill; `feature-dossier` cita `/dk-dossier` e `retomar`;
      `context-bootstrap` cita `preparar projeto para IA`.
    - `tamanho`: corpo ≤ 200 linhas cada.
    - `feature-dossier` contém `deviakit dossier`, `.deviakit/active-dossier`, `Spec Kit`, e os 7 nomes de seção do contrato (`Tarefa atual`, `Próximo passo`, `Pendências`, `Decisões`, `Arquivos tocados`, `Testes`, `Premissas`).
    - `context-bootstrap` contém `(a confirmar)`, `GRAPH_REPORT.md`, `flow-`, `≤ 40 linhas`, `Serena`, `graphify`, `CLAUDE.md por módulo`.
    - `links relativos` (`references/...`) em cada SKILL.md resolvem para arquivo existente.
    - `higiene`: `PRIVATE` + `loadDenylist()` de `cli/test/helpers/privacy.mjs` (Fase 3 T015).
    - `modelo`: `references/module-claude-md.md` ≤ 60 linhas e contém os 6 títulos do CLAUDE.md de módulo.
  - **VALIDATE**: `node --test cli/test/skills-phase4.test.mjs`

- [ ] T020 Documentação do componente
  - Ler: `docs/components/hooks.md` (formato de página). Depende de T015, T017, T018, T019.
  - **FILES**: `docs/components/session-context.md`, `README.md`, `cli/test/docs-phase4.test.mjs`
  - Página: H6, H7, `init` (tabela de passos e ordens), contratos (`active-dossier`, `graph-dirty`, `lessons`), Q8 (decisão e como mudar),
    shim `deviakit` (e como chamar no PowerShell), como estender o init (Fases 5/6), troubleshooting (Serena fora, graphify ausente, plugin
    de adapter ainda inexistente). README: `init` e `dossier` na seção Comandos (linhas curtas).
  - **DO_NOT_CHANGE**: demais seções do README.
  - **ACCEPT** (`docs-phase4.test.mjs`):
    - `session-context.md` contém os títulos `H6`, `H7`, `deviakit init`, `deviakit dossier`, `Q8` e a tabela com as ordens `10 20 30 40 50 60 80` mais as reservadas `45 46 47 48` (Fase 6) e `70` (Fase 5) conforme `contracts/init-steps.md`.
    - README cita `deviakit init` e `deviakit dossier`.
    - Sem caminho de usuário/e-mail nos dois arquivos (`PRIVATE` de `cli/test/helpers/privacy.mjs`).
  - **VALIDATE**: `node --test cli/test/docs-phase4.test.mjs cli/test/repo-hygiene.test.mjs`

- [ ] T023 [P] Corrigir o pin do serena no manifest
  - **Evidência** (2026-11-23): o PyPI de `serena-agent` lista …, 1.7.0, 2.0.0, 2.1.0 e **nenhuma** versão `*.dev0`; o install atual do manifest (`uv tool install --prerelease=allow serena-agent==1.6.2.dev0`) não resolve a partir do PyPI. A máquina de dev tem `2.0.0.dev0` instalada de `git+https://github.com/oraios/serena`. O passo `serena` (T011) depende de `--project-from-cwd` e do contexto `claude-code`.
  - **Procedimento**: em ambiente descartável (`uvx --from serena-agent==<v> serena …`), testar `2.1.0` e depois `2.0.0`: `serena start-mcp-server --help` contém `--project-from-cwd` e `serena context list` contém `claude-code`; escolher a **mais alta que passa**, registrar as saídas na seção "Reconciliação" do `research.md`. Nenhuma passa → parar e reportar ao usuário (decisão: pin por git ref ou manter `.dev0` só como mínimo documentado).
  - **FILES**: editar `deviakit.manifest.json` (**só** `tools[name=serena].pin` e `install.any`), `cli/test/manifest.test.mjs` (+1 caso), `cli/test/doctor.test.mjs` e `cli/test/install/e2e.test.mjs` (**só** `TOOLS.serena`), `specs/004-fase-4-contexto-sessao/research.md`
  - **DO_NOT_CHANGE**: demais ferramentas (inclusive `graphify`: pin da Fase 3 T021), ordem, `prereqs`; semântica `>=` do doctor
  - **ACCEPT**: `manifest: serena fixado`: `serena.pin` igual à versão verificada e `install.any` contém `serena-agent==<v>` (sem `--prerelease=allow` quando a versão é estável); `doctor.test.mjs` e `e2e.test.mjs` verdes com a `TOOLS` nova
  - **VALIDATE**: `node --test cli/test/manifest.test.mjs cli/test/doctor.test.mjs cli/test/install/e2e.test.mjs`
  - **Depende de**: nada; executar na Onda 1 (antes de T011).

## Onda 5 — Fechamento

- [ ] T021 Gate da fase (automatizado)
  - Depende de todas as anteriores. Sem FILES novos.
  - **FILES**: nenhum (só verificação; se algo falhar, reabrir a tarefa dona)
  - **DO_NOT_CHANGE**: tudo.
  - **ACCEPT**:
    - `npm test` verde (saída em mãos), incluindo `repo-hygiene` e as suítes antigas (nenhuma regressão em `doctor`, `install`, `guard-*`).
    - `git diff --stat` toca só arquivos de FILES das tarefas T001–T020 (conferir arquivos compartilhados: `hooks.json`, `config.mjs`,
      `config.schema.json`, `checks.mjs`, `deviakit.mjs`, `exec.mjs`, `fake-runner.mjs`, `install.mjs`, `state.mjs`, `README.md`).
    - `node cli/bin/deviakit.mjs doctor --json` no repo do kit: 0 `fail` novos (o `project:init` aparece como `warn`).
    - `claude plugin validate plugins/deviakit-core` sai 0 (se `claude` existir).
    - `hooks.json` parseia; `SessionStart` e `PostToolUse` presentes; as entradas de `PreToolUse` da Fase 1 e o H12 (Fase 2) e as da Fase 3 (`PostToolUse` H9, `Stop`, `UserPromptSubmit`) seguem presentes (inclusão).
    - Latência: o p95 impresso por T006/T007 dentro dos limites.
  - **VALIDATE**: `npm test`

- [ ] T022 MANUAL (usuário) — aceite com uso real da Fase 4
  - Não automatizável: exige projeto real, Claude Code aberto e comparação de sessões (spec §11 Fase 4; SC-005).
  - **Procedimento exato**:
    1. No kit: `node cli/bin/deviakit.mjs sync` (grava `kitRoot` e atualiza o plugin); abrir um terminal novo no Claude Code
       (`/reload-plugins`). Em uma sessão: `deviakit doctor` no Bash tool deve funcionar (valida o shim `bin/deviakit`).
       Se não resolver no PATH, anotar (research D7) e usar `node <kit>/cli/bin/deviakit.mjs`.
    2. No projeto real (com git): `deviakit init --dry-run`, ler o relatório; depois `deviakit init`. Conferir `git status`:
       só `.mcp.json`, `.claude/**`, `.gitignore`, `CLAUDE.md` (seção graphify) e `.gitattributes` mudam; revisar e commitar se aprovar.
       Rodar `init` de novo: `git status` não muda.
    3. Abrir o Claude Code no projeto; aprovar o servidor `serena` quando perguntar; `/mcp` mostra `serena` conectado.
       `/dk-doctor` (ou `/deviakit-core:dk-doctor`) → `project:*` todos ✓. Anotar se o nome curto `/dk-*` funciona sem o prefixo (research D6).
    4. Baseline do controle: `node <kit>/cli/bin/deviakit.mjs metrics --since 1d --project <path> --json > controle.json` ao fim de uma
       sessão de trabalho **sem** dossiê e com `sessionBrief.enabled=false` em `.deviakit/config.json`: abra a feature, trabalhe ~15 min, `/clear`,
       peça para continuar; anotar o nº de `Read` nas 10 primeiras tool calls após o `/clear` (transcript em `~/.claude/projects/**/*.jsonl`).
    5. Tratamento: reative (`enabled=true`), `/dk-dossier <feature>`, preencha/atualize o dossiê durante o trabalho (skill `feature-dossier`),
       repita a mesma sequência (~15 min, `/clear`, continuar). Anotar os `Read` nas 10 primeiras tool calls após o `/clear`.
    6. **Aceite**: o nº de `Read` do tratamento é menor que o do controle e a IA retomou sem pedir o contexto já resumido no dossiê;
       registrar os dois números e a data em `docs/components/session-context.md` (seção "Medição da Fase 4").
       Sem ganho → Constituição VI: revisar ou remover H6/dossiê.
    7. Editar um arquivo `.cs`/`.ts` no projeto e conferir que `.deviakit/state/graph-dirty` aparece (H7); `git status` não o lista.
  - **FILES**: `docs/components/session-context.md` (só a seção de medição)
  - **ACCEPT**: números registrados e ganho comprovado, ou decisão registrada de revisar/remover.
  - **VALIDATE**: leitura humana do registro.

## Resumo

- 23 tarefas (22 automatizadas + T022 MANUAL; T023 = pin do serena, Onda 1), ~35 arquivos novos.
- Ondas paralelas: Onda 1 (T001 T002 T003 T004 T008 T016) → Onda 2 (T005 → T006 → T007) → Onda 3 (T009 → T010..T014 `[P]` → T015)
  → Onda 4 (T017, depois T018/T019 `[P]`, T020) → Onda 5 (T021, T022).
- T016 e T008 podem rodar junto da Onda 2 (arquivos disjuntos).
