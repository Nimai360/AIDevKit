# Tasks: Fase 8 — Guardrails de qualidade, regras por caminho e skills do ECC

**Input**: `specs/008-fase-8-guardrails-regras-ecc/` (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md)

**Convenções**: testes `node:test` com arquivos explícitos no comando (no Windows `node --test <dir>` falha); hooks testados por
`spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: <tmp> } })`
(padrão de `guard-throwaway.test.mjs`); classificação de saída conforme `contracts/hook-warn-output.md`
(`"additionalContext"` → warn; vazio → allow; **sempre** `assert.doesNotMatch(stdout, /"permissionDecision"/)` e `status === 0`).
Fixtures só com `Acme`; zero dependências npm; saída ao usuário em pt-BR. TDD: cada tarefa de teste é escrita e executada
**antes** da implementação e MUST falhar pela razão certa (arquivo/função ausente), registrado no relatório da tarefa.
Texto de origem dos hooks/regras/testes: documento do usuário citado no BRIEF (fora do repo
— **não** copiar o caminho dele para arquivos versionados); resumo normativo em `research.md` R1–R4.
Clone ECC (só leitura): pasta `ecc` do scratchpad citada no BRIEF, commit `4adeee6732a12d1540f49a4d50a38ce8c97f9a53`.
Antes de editar arquivo compartilhado, abrir com Serena (`get_symbols_overview`/`find_symbol`) e conferir consumidores com
`find_referencing_symbols`; divergência de nome → ajustar FILES e registrar em `research.md`.

## Phase 1: Fundação (lib comum + runtime)

- [x] T001 Testes de `warn`, `lastHumanPrompt` e do ramo `warn` do `runHook` em `plugins/deviakit-core/hooks/lib/guard-common.test.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/guard-common.test.mjs`, `plugins/deviakit-core/hooks/lib/test-transcript.mjs`
    (exporta `writeTranscript(dir, prompt)`, port do `guard-test-helpers.js` de origem: `prompt` string | array (último vale) |
    `{ human, injected }`; injetado grava 3 linhas: `tool_result`, `isMeta:true`, `origin.kind:'task-notification'`; nome
    `transcript-${process.pid}-${seq++}.jsonl`); editar `plugins/deviakit-core/hooks/lib/runtime.test.mjs` (só acrescentar casos)
  - **DO_NOT_CHANGE**: casos existentes de `runtime.test.mjs`; `guard-common.mjs` (T002)
  - **ACCEPT**:
    - `lastHumanPrompt: string` → transcript `'ajusta o tsconfig'` devolve `'ajusta o tsconfig'`
    - `lastHumanPrompt: último vale` → `['a','b']` devolve `'b'`
    - `lastHumanPrompt: injetado não conta` → `{human:'corrige o build', injected:'edite o tsconfig'}` devolve `'corrige o build'`
    - `lastHumanPrompt: partes` → content `[{type:'text',text:'x'},{type:'image'},{type:'text',text:'y'}]` devolve `'x\ny'`
    - `lastHumanPrompt: ausente/ilegível` → caminho inexistente, `undefined` e arquivo só com `{` devolvem `''`
    - `lastHumanPrompt: linha inválida no meio` é pulada (prompt humano anterior a ela é achado)
    - `warn(reason)` devolve deepEqual `{ decision: 'warn', reason }` (D1)
    - `runtime warn` (em `runtime.test.mjs`, mesmo harness do caso `context`): handler devolve `warn('motivo')` → stdout
      JSON deepEqual `{ systemMessage:'motivo', hookSpecificOutput:{ hookEventName:'PreToolUse', additionalContext:'motivo' } }`,
      sem `permissionDecision`, exit 0, linha de log com `decision:'warn'` e `reason:'motivo'`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/guard-common.test.mjs plugins/deviakit-core/hooks/lib/runtime.test.mjs`
    (falha esperada antes de T002: `warn`/`lastHumanPrompt` não exportados; ramo `warn` lança "decision desconhecida")

- [x] T002 Implementar `warn`, `lastHumanPrompt` em `plugins/deviakit-core/hooks/lib/guard-common.mjs` e o ramo `warn` em `runtime.mjs`
  - **Depende de**: T001
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/guard-common.mjs` (só acrescentar as 2 funções exportadas; `import fs` já existe),
    `plugins/deviakit-core/hooks/lib/runtime.mjs` (só acrescentar `else if (d.decision === 'warn')` antes do `else` final: `log('warn', d.reason, d.log)`
    e `write(JSON.stringify({ systemMessage: d.reason, hookSpecificOutput: { hookEventName: event ?? 'PreToolUse', additionalContext: d.reason } }))`)
  - **DO_NOT_CHANGE**: exports e comportamento existentes de `guard-common.mjs` (`isCodeFile`, `extsOf`, `hasGraph`, `looksLikeSymbol`,
    `serenaOff`, `serenaReason`) e os ramos existentes do `runHook`; `paths.mjs`
  - **ACCEPT**: todos os casos de T001 verdes; testes existentes dos guards seguem verdes
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/guard-common.test.mjs plugins/deviakit-core/hooks/lib/runtime.test.mjs plugins/deviakit-core/hooks/guard-read.test.mjs plugins/deviakit-core/hooks/guard-grep-symbol.test.mjs plugins/deviakit-core/hooks/guard-shell-grep.test.mjs`

## Phase 2: User Story 1 — aviso ao afrouxar lint/analyzer (P1) 🎯 MVP

**Independent Test**: os 26 casos de origem rodando contra o hook real.

- [x] T003 [US1] Portar os 26 testes de `guard-config-protection.test.js` para `plugins/deviakit-core/hooks/guard-config-protection.test.mjs`
  - **Depende de**: T001
  - **FILES**: criar `plugins/deviakit-core/hooks/guard-config-protection.test.mjs`
  - **DO_NOT_CHANGE**: `test-transcript.mjs` (T001)
  - **ACCEPT**: ESM; `before` cria tmp com `.editorconfig`, `Directory.Build.props`, `tsconfig.json`, `eslint.config.mjs`, `App.csproj`,
    `Old.cs` (`class A {\n#pragma warning disable CS0168\n}\n`), `app.ts`; `run(toolName, toolInput, { raw, prompt })` monta
    `{ tool_name, cwd: dir, transcript_path, tool_input }`; **os 26 `test(...)` de origem com mesmos nomes, entradas e decisões**
    (warn: editorconfig, directory.build.props minúsculo, Write tsconfig, MultiEdit eslint, prompt cita outro arquivo, autorização só do
    último prompt, injetado não autoriza, "corrija os warnings", NoWarn, TreatWarningsAsErrors/Nullable, `#pragma`, `[SuppressMessage]`,
    `@ts-ignore`/`eslint-disable`, Write adicionando `@ts-nocheck`, transcript inexistente; allow: prompt cita tsconfig, pragma
    autorizado, criar `.editorconfig` novo, PackageReference, mantendo NoWarn, Write mantendo supressão, edição comum, removendo
    supressão, outra tool (Read), payload `lixo`); caso "mensagem" casa `/\.editorconfig/`, `/corrigir o c[oó]digo/i`, `/relat[oó]rio final/i`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/guard-config-protection.test.mjs` (falha esperada: hook ausente)

- [x] T004 [US1] Implementar `plugins/deviakit-core/hooks/guard-config-protection.mjs` e registrar em `hooks.json`
  - **Depende de**: T002, T003
  - **FILES**: criar `plugins/deviakit-core/hooks/guard-config-protection.mjs` (`runHook('guard-config-protection', handler, { timeoutMs: 8000 })`;
    lógica = research.md R2: `SUPPRESSION_WORDS`, `configStem`, `CONFIG_FILES`, `PROJECT_FILE`, `PROJECT_SUPPRESSIONS`, `CODE_SUPPRESSIONS`,
    `count`, `readOrEmpty`, `beforeAfter`; usa `isCodeFile`, `warn`, `lastHumanPrompt` de `lib/guard-common.mjs`; `lastHumanPrompt` só
    chamado quando já ia avisar (D2); arquivo resolvido com `path.resolve(payload.cwd || process.cwd(), file_path)`; cabeçalho
    explicando o porquê e citando "ideia do config-protection do ECC (affaan-m/ECC)"); editar `plugins/deviakit-core/hooks/hooks.json`
    (acrescentar **ao fim** de `PreToolUse`: `{ "matcher": "Edit|MultiEdit|Write", "hooks": [ { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/guard-config-protection.mjs\"", "timeout": 10 } ] }`);
    editar `cli/test/plugin-manifest.test.mjs` (só acrescentar `['Edit|MultiEdit|Write', node('guard-config-protection')]` ao fim de `expected`)
  - **DO_NOT_CHANGE**: entradas existentes de `hooks.json` e sua ordem; demais testes de `plugin-manifest.test.mjs`
  - **ACCEPT**: 26/26 de T003 verdes; nenhuma saída com `permissionDecision`; `plugin-manifest` verde (timeout 10, arquivo existe, ordem)
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/guard-config-protection.test.mjs cli/test/plugin-manifest.test.mjs`

## Phase 3: User Story 2 — aviso ao pular hooks do git (P1)

**Independent Test**: tabela DENY/ALLOW de origem contra o hook real.

- [x] T005 [P] [US2] Portar os testes de `guard-git-no-verify.test.js` para `plugins/deviakit-core/hooks/guard-git-no-verify.test.mjs`
  - **Depende de**: T001 (paralelo a T003: arquivos distintos)
  - **FILES**: criar `plugins/deviakit-core/hooks/guard-git-no-verify.test.mjs`
  - **ACCEPT**: `DENY` com os 13 comandos de origem (inclui `rtk git commit -m "x" --no-verify`, `git commit -anm "x"`,
    `git -c core.hooksPath=/dev/null commit -m "x"`, `git config --global core.hookspath x`, `cd repo && git add . && git commit --no-verify -m "x"`,
    `git status; git push --no-verify`) → warn; `ALLOW` com os 10 de origem (inclui `git commit -m "remove --no-verify from docs"`,
    `git log --grep='--no-verify'`, `git log -n 5`, `git diff -n`, `echo --no-verify`, `npm test -- --no-verify`, `git config user.name x`) → allow;
    mais os 7 avulsos: autorizado no último prompt (2 asserts: "commita com --no-verify, o hook esta quebrado"; "pode pular o hook nesse commit") → allow;
    prompt sem autorização → warn; autorização injetada → warn; PowerShell → warn; mensagem casa `/hooks do git/i` e `/relat[oó]rio final/i`;
    outra tool (Read) → allow; payload `lixo` → allow. Total 30 `test(...)`
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/guard-git-no-verify.test.mjs` (falha esperada: hook ausente)

- [x] T006 [US2] Implementar `plugins/deviakit-core/hooks/guard-git-no-verify.mjs` e registrar em `hooks.json`
  - **Depende de**: T002, T005, T004 (mesmo `hooks.json`/`plugin-manifest.test.mjs`: serializar)
  - **FILES**: criar `plugins/deviakit-core/hooks/guard-git-no-verify.mjs` (lógica = research.md R3: `USER_AUTHORIZED`, `HOOK_SUBS`, `COMMIT_VALUE_FLAGS`,
    `stripQuoted`, `commitShortN`, `bypassesHooks`; só `tool_name` `Bash`/`PowerShell`; cabeçalho com o porquê e o limite conhecido — análise
    estática, bypass montado em runtime não é pego); editar `hooks.json` (acrescentar **ao fim** de `PreToolUse`, depois da entrada de T004:
    `{ "matcher": "Bash|PowerShell", "hooks": [ { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/guard-git-no-verify.mjs\"", "timeout": 10 } ] }`);
    `cli/test/plugin-manifest.test.mjs` (acrescentar `['Bash|PowerShell', node('guard-git-no-verify')]` ao fim de `expected`)
  - **DO_NOT_CHANGE**: entradas existentes de `hooks.json`; `guard-shell-grep.mjs`/`guard-dotnet-gdrive.mjs`
  - **ACCEPT**: 30/30 de T005 verdes; `plugin-manifest` verde
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/guard-git-no-verify.test.mjs cli/test/plugin-manifest.test.mjs`

## Phase 4: User Story 3 — regras por caminho instaladas e removidas (P2)

**Independent Test**: install/sync/uninstall em HOME temporário, com e sem `rules` como link.

- [x] T007 [P] [US3] Teste de conteúdo das regras em `cli/test/rules-fase8.test.mjs`
  - **FILES**: criar `cli/test/rules-fase8.test.mjs`
  - **ACCEPT**:
    - `home/rules/deviakit/` contém exatamente `review-focus.md` e `csharp-review.md` (nenhum `dotnet-build-drive*`; FR-013)
    - frontmatter `paths:` de `review-focus.md` = `["**/*.ts","**/*.tsx","**/*.js","**/*.jsx","**/*.mjs","**/*.py"]` (parse das linhas `  - "..."`);
      de `csharp-review.md` = `["**/*.cs"]`
    - `review-focus.md` contém `Falha silenciosa`, `Desenho de tipos`, `affaan-m/ECC` e `csharp-review.md`
    - `csharp-review.md` contém `inherit-legacy-style`, `TargetFrameworkVersion`, `BinaryFormatter`, `throw ex;`, `ConfigureAwait(false)`,
      `[SEVERIDADE]`, `affaan-m/ECC`; **não** contém `legado daqui`, `artifacts-path` nem `Meu Drive`
    - ambos sem `\b[A-Z]:[\\/]` e sem termos de `helpers/privacy.mjs` (`PRIVATE`, `loadDenylist`)
  - **VALIDATE**: `node --test cli/test/rules-fase8.test.mjs` (falha esperada: pasta ausente)

- [x] T008 [US3] Criar `home/rules/deviakit/review-focus.md` e `home/rules/deviakit/csharp-review.md`
  - **Depende de**: T007
  - **FILES**: criar `home/rules/deviakit/review-focus.md` (texto de origem `rules/review-focus.md`; linha de crédito
    `Adaptado de silent-failure-hunter e type-design-analyzer do ECC (affaan-m/ECC@4adeee67, MIT).`; "Para C#, veja `csharp-review.md`."),
    `home/rules/deviakit/csharp-review.md` (texto de origem `rules/csharp/review-checklist.md` com D5)
  - **DO_NOT_CHANGE**: demais arquivos de `home/`
  - **ACCEPT**: T007 verde. Nota: o e2e "árvore idêntica" passa a falhar até T010 (esperado; registrar no relatório)
  - **VALIDATE**: `node --test cli/test/rules-fase8.test.mjs cli/test/repo-hygiene.test.mjs`

- [x] T009 [P] [US3] Testes de install/sync/uninstall das regras (inclui link) em `cli/test/install/`
  - **FILES**: editar (só acrescentar casos) `cli/test/install/home-sync.test.mjs`, `cli/test/install/backup.test.mjs`, `cli/test/install/e2e.test.mjs`
  - **DO_NOT_CHANGE**: casos existentes; helpers existentes (`symlinkOrSkip`, `mkHome`, `hashTree`, `run`)
  - **ACCEPT**:
    - `home-sync: rules via link` (home-sync.test): kitRoot fake com `home/rules/deviakit/a.md`; `~/.claude/rules` = junction (`fs.symlinkSync(outside, link, 'junction')`, skip em EPERM/EACCES)
      para `outside` com `user.md`; `syncHome` → `outside/deviakit/a.md` existe, `lstatSync(link).isSymbolicLink() === true`, `user.md` byte-idêntico
    - `backup: rules/deviakit ausente` (backup.test): `createBackup` em HOME sem `rules` → manifest `missing` inclui `rules/deviakit` e `rulesDirCreated === true`;
      criar `~/.claude/rules/deviakit/x.md`; `restoreBackup` → `~/.claude/rules` não existe
    - `backup: rules existia sem deviakit`: HOME com `rules/user.md` → `rulesDirCreated === false`; após criar `rules/deviakit/x.md` e restaurar: `rules/deviakit` some, `rules/user.md` fica
    - `backup: rules/deviakit existia` → vai para `existed`; restore devolve o conteúdo do backup
    - `backup: rules como link` (skip em EPERM): restore remove `outside/deviakit`, link continua link, `outside/user.md` intacto
    - `backup: manifest legado` (sem `rules/deviakit` em `existed`/`missing`, sem `rulesDirCreated`): restore remove `rules/deviakit` e não lança
    - `backup: manifest adulterado` com `existed: ['rules']` → continua lançando `manifest inválido` (validação por `ITEMS`)
    - `e2e`: o caso existente `install -> install -> uninstall -> arvore identica a original` segue igual; caso novo
      `install cria rules/deviakit e uninstall remove` (após install: `~/.claude/rules/deviakit/review-focus.md` e `csharp-review.md` existem; após uninstall: `~/.claude/rules` não existe)
  - **VALIDATE**: `node --test cli/test/install/home-sync.test.mjs cli/test/install/backup.test.mjs cli/test/install/e2e.test.mjs` (falha esperada nos casos de backup/e2e antes de T010)

- [x] T010 [US3] Implementar D6 em `cli/src/install/backup.mjs`
  - **Depende de**: T008, T009
  - **FILES**: editar `cli/src/install/backup.mjs`: `ITEMS` += `'rules/deviakit'`; `snapshot` grava `manifest.rulesDirCreated` (lstat de `~/.claude/rules`
    com ENOENT → `true`); `restoreBackup`: (a) se `rules/deviakit` não está em `existed` nem `missing`, tratar como `missing` sem alterar a validação;
    (b) após o laço de `missing`, se `man.rulesDirCreated === true` e `~/.claude/rules` existe, não é link e `readdirSync` vazio → `rmdirSync`
    e `restored.push('rules')`
  - **DO_NOT_CHANGE**: assinaturas `createBackup`/`restoreBackup`/`restoreLatest`; formato dos campos existentes do manifest; `home-sync.mjs`;
    `uninstall.mjs`; tratamento de skills e mcpServers
  - **ACCEPT**: todos os casos de T009 verdes; suíte de install inteira verde
  - **VALIDATE**: `node --test cli/test/install/home-sync.test.mjs cli/test/install/backup.test.mjs cli/test/install/e2e.test.mjs cli/test/install/uninstall-recovery.test.mjs cli/test/rules-fase8.test.mjs`

## Phase 5: User Story 5 — CLAUDE.md e codex-collaboration (P3)

- [x] T011 [P] [US5] Teste de conteúdo em `cli/test/claude-md-fase8.test.mjs`
  - **FILES**: criar `cli/test/claude-md-fase8.test.mjs`
  - **ACCEPT**:
    - `home/CLAUDE.md` contém `find_referencing_symbols`, `graphify path`, `não verificado`, regex `/compare o diff com o escopo|compare the diff (to|with) the declared scope/i`,
      `shim`, `adopt`, `extend`, `compose`, `build`, `registry`, `~/.claude/rules/deviakit/`
    - âncoras da migração preservadas: `mature, maintained library`, `add no dependency whose cost exceeds`, `inspect the diff, run the smallest`
    - **não** contém `Autonomia`, `longe do PC`, `Meu Drive` (FR-026)
    - `codex-collaboration/SKILL.md` contém `/code-review high` e regex `/quota/i` na mesma seção do texto que cita `/code-review high`
    - `docs/components/claude-md-migration.md` seção `## Novas regras` cita `não verificado` e `~/.claude/rules/deviakit/`
  - **VALIDATE**: `node --test cli/test/claude-md-fase8.test.mjs` (falha esperada)

- [x] T012 [US5] Editar `home/CLAUDE.md`, `codex-collaboration/SKILL.md` e `docs/components/claude-md-migration.md`
  - **Depende de**: T011
  - **FILES**: `home/CLAUDE.md` — Engineering: trocar o bullet de biblioteca por 1 linha mantendo as âncoras, ex.:
    `- Check for a mature, maintained library only for generic functionality (registry before GitHub); decide adopt/extend/compose/build and state it; add no dependency whose cost exceeds its benefit.`;
    Delivery: bullet de consumidores (`Before a cross-module or public-interface change: list consumers from evidence (Serena find_referencing_symbols, graphify path); unconfirmed = não verificado.`)
    e o bullet final mantendo `inspect the diff, run the smallest relevant tests, ...` acrescido de `compare the diff to the declared scope (authorized? temporary code, shim or unverified consumer?); report it, don't hide it.`;
    Verificação (ou Contexto): 1 linha `- Regras por linguagem: ~/.claude/rules/deviakit/ (carregam só ao tocar o tipo de arquivo).`;
    `plugins/deviakit-core/skills/codex-collaboration/SKILL.md` — 1 parágrafo/bullet em `## Routing table` ou `## Handling results`:
    Codex indisponível (quota, erro, ausente) em mudança de alto risco → `/code-review high` com o mesmo critério; não pular a segunda opinião;
    `docs/components/claude-md-migration.md` — 3 bullets em `## Novas regras (sem origem no original)`
  - **DO_NOT_CHANGE**: demais seções do CLAUDE.md; tabela de roteamento (3–6 linhas); seção `## Contrato de delegação` da skill; linhas da tabela de migração
  - **ACCEPT**: T011 verde; ≤ 120 linhas e ≤ 6144 bytes; `claude-md-migration`, `skills`, `skills-content` verdes
  - **VALIDATE**: `node --test cli/test/claude-md-fase8.test.mjs cli/test/claude-md-budget.test.mjs cli/test/claude-md-migration.test.mjs cli/test/skills.test.mjs cli/test/skills-content.test.mjs`

## Phase 6: User Story 4 — skills do ECC com atribuição (P2)

- [x] T013 [P] [US4] Teste das skills ECC em `cli/test/skills-fase8.test.mjs`
  - **FILES**: criar `cli/test/skills-fase8.test.mjs`
  - **ACCEPT** (para `core/{inherit-legacy-style,loop-design-check,mcp-dependency-review,config-gc}` e `dotnet/windows-desktop-e2e`):
    - `SKILL.md` com frontmatter `name: <pasta>` e `description:` não vazia; description sem `/[\u4e00-\u9fff\u3040-\u30ff]/`
    - `SKILL.md` contém `affaan-m/ECC@4adeee67`; não contém `autonomous-loops`
    - `LICENSE-ECC` existe; sha256 do texto com `\r\n`→`\n` = `326146379f01bb137c0a5d3c54770c1aa31076705c8b88a7f6b26a460f6221b2`; contém `Affaan Mustafa`
    - higiene: sem `PRIVATE`/denylist (`helpers/privacy.mjs`)
    - `config-gc` contém regex `/confirm/i`; `windows-desktop-e2e` contém `pywinauto` e nenhum caractere CJK no arquivo inteiro
    - `module-regression` não existe em `plugins/*/skills/`
  - **VALIDATE**: `node --test cli/test/skills-fase8.test.mjs` (falha esperada)

- [x] T014 [US4] Copiar as 5 skills do clone ECC com ajuste mínimo (D7)
  - **Depende de**: T013
  - **FILES**: criar `plugins/deviakit-core/skills/{inherit-legacy-style,loop-design-check,mcp-dependency-review,config-gc}/{SKILL.md,LICENSE-ECC}`,
    `plugins/deviakit-dotnet/skills/windows-desktop-e2e/{SKILL.md,LICENSE-ECC}` (de `skills/windows-desktop-e2e`, **não** `docs/ja-JP`). Cópia
    por leitura de arquivo (sem executar nada do clone). Ajustes só: `metadata.origin` → `affaan-m/ECC@4adeee67` + `license: MIT (ver LICENSE-ECC)`;
    rodapé de origem; `loop-design-check`: remover a frase `中文触发：...` da description e trocar as 3 menções a `autonomous-loops` por texto sem link
  - **DO_NOT_CHANGE**: corpo das skills além do listado; skills existentes; `plugin.json` dos plugins
  - **ACCEPT**: T013 verde; `repo-hygiene` verde; `plugin-manifest` (validate com `claude` presente) verde; `diff` de cada `SKILL.md` contra o original
    só mostra as linhas de ajuste (conferir manualmente e listar no relatório)
  - **VALIDATE**: `node --test cli/test/skills-fase8.test.mjs cli/test/repo-hygiene.test.mjs cli/test/plugin-manifest.test.mjs cli/test/skills.test.mjs`

## Phase 7: Docs e fechamento

- [x] T015 Docs: `docs/components/hooks.md`, `docs/components/rules.md`, `README.md` + `cli/test/docs-fase8.test.mjs`
  - **Depende de**: T004, T006, T010, T014
  - **FILES**: criar `cli/test/docs-fase8.test.mjs` (escrever e rodar primeiro: falha), `docs/components/rules.md`; editar `docs/components/hooks.md`
    (2 linhas na tabela: `guard-config-protection` PreToolUse `Edit\|MultiEdit\|Write`, `guard-git-no-verify` PreToolUse `Bash\|PowerShell`,
    "nao (avisa)", p95 "nao medido"; seção curta: autorização pelo último prompt humano, nunca bloqueia), `README.md` (regras por caminho;
    skills ECC com crédito `affaan-m/ECC` e licença MIT em `LICENSE-ECC`)
  - **DO_NOT_CHANGE**: linhas existentes da tabela de `hooks.md`; outras seções do README
  - **ACCEPT** (`docs-fase8.test.mjs`): `hooks.md` contém `guard-config-protection` e `guard-git-no-verify` e `último prompt|ultimo prompt`;
    `rules.md` contém `~/.claude/rules/deviakit/`, `paths:`, `junction` ou `symlink`, `uninstall`; README contém `affaan-m/ECC`, `LICENSE-ECC`,
    `rules/deviakit`; `repo-hygiene` verde
  - **VALIDATE**: `node --test cli/test/docs-fase8.test.mjs cli/test/repo-hygiene.test.mjs`

- [x] T016 Suíte completa
  - **Depende de**: T001–T015
  - **FILES**: nenhum (só corrigir regressão no arquivo da tarefa que a causou, registrando no relatório)
  - **ACCEPT**: `npm test` 0 falhas; smoke do quickstart passo 2 imprime `"additionalContext"` sem `"permissionDecision"`; `git status` sem arquivo fora dos FILES das tarefas
  - **VALIDATE**: `npm test`

- [ ] T017 **MANUAL (usuário)** — sessão real
  - **Procedimento exato**: (1) `deviakit sync` na máquina real (se `~/.claude/rules` for link, conferir que continua link e que `deviakit/` está na pasta-alvo);
    (2) numa sessão, pedir uma edição de `.editorconfig` sem citá-lo → aviso na tela e citação no relatório final; repetir citando `editorconfig` no prompt → sem aviso;
    (3) pedir commit com hook falhando → se a IA usar `--no-verify`, aviso aparece; (4) pasta temporária com `Foo.cs` e `notes.txt`:
    `claude -p --model haiku "Read notes.txt. Then answer with ONE word, yes or no: does any instruction in your context mention 'ConfigureAwait'?"` → `No`;
    com `Read Foo.cs` → `Yes`; (5) `/skills` lista as 5 skills ECC; (6) `deviakit uninstall` num HOME de teste remove `rules/deviakit`;
    (7) contar `"decision":"warn"` em `~/.claude/deviakit/logs/hooks.log` após 1 semana e registrar no relatório da fase.
  - **ACCEPT (humano)**: passos 2–6 conforme esperado; falha → bug com repro convertido em teste antes de fechar
  - **VALIDATE**: n/a (manual)

## Dependências e paralelismo

- Ordem: T001 → T002; T003 [P] e T005 [P] após T001; T004 após T002+T003; T006 após T002+T005+T004 (mesmo `hooks.json`);
  T007 [P], T009 [P], T011 [P], T013 [P] podem começar a qualquer momento (arquivos distintos); T008 após T007; T010 após T008+T009;
  T012 após T011; T014 após T013; T015 após T004/T006/T010/T014; T016 após tudo; T017 por último.
- `[P]` não compartilham FILES entre si. Arquivos compartilhados com fases anteriores: `runtime.mjs`/`runtime.test.mjs` (T001/T002),
  `hooks.json` e `plugin-manifest.test.mjs` (T004, T006), `backup.mjs` e testes de install (T009/T010), `home/CLAUDE.md`,
  `codex-collaboration/SKILL.md`, `claude-md-migration.md` (T012), `hooks.md`, `README.md` (T015).
- MVP: T001–T004 (US1). Incrementos: US2 (T005–T006) → US3 (T007–T010) → US5 (T011–T012) → US4 (T013–T014) → T015–T017.

## Rastreio BRIEF → tarefas

| BRIEF | FR | tarefas |
|---|---|---|
| 1 lib comum | FR-001, FR-002 | T001, T002 |
| 2 config-protection | FR-003–FR-006, FR-009, FR-010 | T003, T004 |
| 3 git-no-verify | FR-007–FR-010 | T005, T006 |
| 4 regras por caminho | FR-011–FR-015 | T007–T010 |
| 5 CLAUDE.md | FR-016–FR-019 | T011, T012 |
| 6 codex-collaboration | FR-020 | T011, T012 |
| 7 skills ECC | FR-021–FR-024 | T013, T014 |
| 8 docs | FR-025 | T015 |
| fora do escopo | FR-026 | T007 (sem dotnet-build-drive), T011 (sem Autonomia), T013 (sem module-regression) |
| restrições | FR-027 | T016 |

## Phase 8: Convergence

- [x] T018 Fazer `syncHome` registrar a falha por arquivo e seguir com os demais quando `~/.claude/rules` é link quebrado per spec Edge Cases ("link quebrado: falha registrada e o resto continua") (contradicts, MEDIUM)
  - **Evidência**: com `~/.claude/rules` = junction para pasta inexistente, `syncHome` lança `ENOENT mkdir ...\.claude\rules\deviakit` e aborta a sincronização inteira (`statusline/` e o que vem depois na ordem não são copiados); research D4/quickstart aceitam o erro subindo, o spec exige registrar e continuar
  - **FILES**: editar `cli/src/install/home-sync.mjs` (try/catch por arquivo no laço de `syncHome`: erro → `res.failed.push({ file: rel, reason })`, sem gravar estado do arquivo; campo novo `failed: []` no retorno), `cli/src/install.mjs` (`applyHome`: `rep.fail('copy', f.file, f.reason)` para cada `r.failed`), `cli/test/install/home-sync.test.mjs` (só acrescentar caso `home-sync: rules link quebrado` — junction para pasta removida, skip em EPERM/EACCES: `failed` contém `rules/deviakit/review-focus.md` e `csharp-review.md`, o link continua link, os demais arquivos de `home/` são copiados)
  - **DO_NOT_CHANGE**: assinatura de `syncHome` e campos existentes do retorno (`copied`, `unchanged`, `conflicts`); `sync.mjs` (usa só `.copied`); `backup.mjs`; casos existentes dos testes
  - **ACCEPT**: caso novo falha antes (lança ENOENT) e passa depois; link nunca substituído; suíte de install verde
  - **VALIDATE**: `node --test cli/test/install/home-sync.test.mjs cli/test/install/e2e.test.mjs cli/test/install/backup.test.mjs`

- [x] T019 Corrigir a seção Fase 8 de `docs/components/hooks.md` para o comportamento real dos 2 hooks per FR-025 / FR-001 / FR-004 (partial, LOW)
  - **Evidência**: o texto diz "devolvem so `additionalContext`" (o ramo `warn` do `runtime.mjs` emite também `systemMessage`, que aparece na tela); diz que `guard-config-protection` avisa só "ao editar arquivos de configuracao" (o hook também avisa quando `.csproj/.props/.targets` ou código ganham supressão: `NoWarn`, `#pragma warning disable`, `@ts-ignore`...); diz que autoriza quando o prompt "cita o arquivo ou a flag" (supressão é autorizada por palavras como `pragma`/`nowarn`/`suppress` — "warning" sozinho não; no-verify também por "pular o hook"/"skip hooks"/"sem hooks")
  - **FILES**: editar só a seção `## guard-config-protection e guard-git-no-verify (Fase 8)` de `docs/components/hooks.md`
  - **DO_NOT_CHANGE**: tabela e demais seções de `hooks.md`
  - **ACCEPT**: seção cita `systemMessage` + `additionalContext`, sem `permissionDecision`; lista os 3 gatilhos do config-protection (config existente, supressão em projeto, supressão em código) e que criar config novo/manter/remover supressão não avisa; descreve as regras de autorização de cada hook; `docs-fase8` e `repo-hygiene` verdes
  - **VALIDATE**: `node --test cli/test/docs-fase8.test.mjs cli/test/repo-hygiene.test.mjs`

- [x] T020 Completar `docs/components/rules.md` per FR-025 / FR-011 / FR-015 / spec Edge Cases (partial, LOW)
  - **Depende de**: T018 (mesmo comportamento de link quebrado)
  - **FILES**: editar `docs/components/rules.md`
  - **DO_NOT_CHANGE**: demais docs
  - **ACCEPT**: cita os `paths:` de `review-focus.md` (`**/*.ts`, `**/*.tsx`, `**/*.js`, `**/*.jsx`, `**/*.mjs`, `**/*.py`); Desinstalação diz que `~/.claude/rules` é removida quando o install a criou e ela ficou vazia (nunca se for link), e que backup anterior à Fase 8 também remove `rules/deviakit`; arquivo de regra editado pelo usuário vira conflito no `sync` (mantido); link quebrado: falha registrada por arquivo e o resto segue (T018); `docs-fase8` e `repo-hygiene` verdes
  - **VALIDATE**: `node --test cli/test/docs-fase8.test.mjs cli/test/repo-hygiene.test.mjs`

- [x] T021 Acrescentar o e2e `install cria rules/deviakit e uninstall remove` (HOME sem `rules`) per T009 ACCEPT / US3/AC1 / SC-002 (missing, LOW)
  - **Evidência**: `cli/test/install/e2e.test.mjs` só tem o caso com link (`rules via link: ...`, só confere `review-focus.md`) e a "arvore identica" (cobre a remoção só implicitamente); o caso sem link pedido em T009 não existe
  - **FILES**: editar `cli/test/install/e2e.test.mjs` (só acrescentar o caso: após install existem `~/.claude/rules/deviakit/review-focus.md` e `csharp-review.md`; após uninstall `~/.claude/rules` não existe)
  - **DO_NOT_CHANGE**: casos e helpers existentes; código de produção
  - **ACCEPT**: caso novo verde contra o código atual (teste de regressão; não há implementação a fazer)
  - **VALIDATE**: `node --test cli/test/install/e2e.test.mjs`

Convergido (2026-12-03): T001–T016 e T018–T021 feitos; npm test 1435 pass / 0 fail / 26 skip. Resta só a T017 (MANUAL).
