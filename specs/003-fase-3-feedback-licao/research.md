# Research — Fase 3

Evidência coletada em 2026-11-23 na máquina de desenvolvimento: Claude Code 2.1.306, Node 22.12.0,
.NET SDK 10.0.402 (runtimes 8.0.2 e 10.0.13), graphify 0.9.65 (o manifest passa a fixar 0.9.65 em T021; antes fixava 0.9.63).
Docs oficiais: `code.claude.com/docs/en/hooks`, `/plugins-reference`, `/plugins/loading`, `/skills`.

Nenhuma questão aberta de §13 (Q1/Q2/Q4/Q6/Q8) cai nesta fase.

## D1 — Protocolo de saída por evento (H9/H10/H11)

- **Decisão**: estender `runHook` (`hooks/lib/runtime.mjs`) com duas decisões novas, sem mudar as
  existentes:
  - `{ decision: 'block', reason }` → stdout `{"decision":"block","reason":...}` (Stop).
  - `{ decision: 'allow', message }` → stdout `{"systemMessage": message}` (aviso ao usuário, não
    continua o turno).
  - Campo opcional `log: {...}` em qualquer decisão → mesclado na linha do `hooks.log`; com `log`
    presente, `allow` também gera linha (hoje `allow` não loga).
  - `context` já existe e serve ao UserPromptSubmit (`hookSpecificOutput.additionalContext` com
    `hookEventName` do payload).
- **Rationale**: doc oficial (Stop decision control): `decision: "block"` + `reason` obrigatório
  impede o fim do turno e o `reason` vai para o Claude; `systemMessage` é campo comum de saída;
  UserPromptSubmit aceita `additionalContext` em `hookSpecificOutput`.
- **Alternativas**: exit 2 + stderr (rejeitada: perde o log estruturado e mistura com erro);
  `hookSpecificOutput.additionalContext` no Stop para "aviso" (rejeitada: continua a conversa —
  exatamente o loop que o limite de rodadas quer evitar).

## D2 — O que é "rodada" e "turno" (H10)

- **Decisão**: o payload do Stop traz `stop_hook_active` (`true` quando o Claude já está
  continuando por causa de um Stop hook). Regra:
  - `stop_hook_active !== true` → nova cadeia: `round = 0`.
  - Cada falha incrementa `round`. `round <= maxRounds` → `block`. `round > maxRounds` → `allow`
    com `message` (aviso) e `round = 0`; alterações **continuam pendentes** (o próximo turno do
    usuário re-verifica).
  - Aprovação → `round = 0` e o cursor de verificadas avança.
  - Campo ausente (versão antiga) → o contador persistido decide sozinho (zera na aprovação ou no
    aviso). Mesmo resultado para o aceite.
- **Rationale**: aceite §7.1 "na 3ª falha seguida, libera com aviso" com `maxRounds: 2`. A doc
  também impõe teto de 8 continuações seguidas (que zera a cada tool call) — não protege contra a IA
  que edita e falha para sempre; o nosso `maxRounds` protege.
- **Alternativas**: reiniciar o contador no UserPromptSubmit (rejeitada: acopla H10 a H11 e exige
  um 4º evento).

## D3 — Alterações pendentes por cursor, sem truncar

- **Decisão**: H9 só acrescenta linhas a `~/.claude/deviakit/state/<sid>.changed`. H10 guarda em
  `<sid>.verify.json` o `verifiedLines` (nº de linhas já verificadas) e o `round`. Pendentes = linhas
  após o cursor, sem duplicatas. H11 usa "arquivo `.changed` com ≥ 1 linha" como "a IA editou algo
  nesta sessão".
- **Rationale**: truncar o arquivo cria corrida com um H9 que acrescenta em paralelo e apagaria o
  sinal de "editou" que H11 precisa. `session_id` validado por `^[A-Za-z0-9_-]{1,128}$`; inválido →
  nada é gravado (fail-open, log).
- **Alternativas**: um JSON por sessão reescrito a cada edição (rejeitada: read-modify-write
  concorrente entre hooks paralelos).

## D4 — Contrato de verificador (estendido pelas Fases 5 e 7)

- **Decisão**: módulos em `plugins/deviakit-core/hooks/lib/verifiers/<id>.mjs`, registrados em
  `verifiers/index.mjs`. Contrato completo em `contracts/verifier.md`. Forma do comando alinhada ao
  que a Fase 7 assumiu (`specs/007-fase-7-mapa-testes/research.md` D9):
  `{ stack, kind: 'typecheck'|'tests', cwd, argv: [exe, ...args], label, reason }`.
  O núcleo expõe `fallbackTestCommands(groups, ctx)` e `typecheckCommands(groups, ctx)`; o H10
  obtém os testes por `testCommandsFor(groups, ctx)` (ponto único que a Fase 7 troca por
  `selectTests` → `Selection.commands`). Divergência com a Fase 7 (resolvida; ver "Reconciliação"): ela
  nomeava o fallback `fallbackCommands` e previa extrair `test-fallback.mjs`; fica `fallbackTestCommands` em
  `verifiers/index.mjs` (detalhe em `contracts/verifier.md` §Alinhamento).
- **Resolução de stack**: por extensão do arquivo (`extensions` de cada verificador) + marcador de
  projeto mais próximo subindo do diretório do arquivo até a raiz do projeto da sessão
  (`CLAUDE_PROJECT_DIR` ou `cwd` do payload). Arquivo fora da raiz → ignorado.
- **Rationale**: núcleo agnóstico de stack (Princípio VII). Fase 5 registra verificadores de adapter
  sem tocar no núcleo; Fase 7 troca só a seleção de testes.
- **Alternativas**: um arquivo por stack em `plugins/deviakit-<stack>/` já agora (rejeitada: os
  plugins de adapter só nascem na Fase 5 e o H10 roda do plugin core).

## D5 — Fallback Node/TS (§8.2 sem testmap)

- **Decisão** (projeto = `package.json` mais próximo):
  - typecheck: `tsconfig.json` mais próximo dentro do projeto **e** `typescript` em
    `node_modules` → `node <typescript/bin/tsc> --noEmit -p <tsconfig>`. Senão, para cada `.js/.mjs/
    .cjs` alterado → `node --check <arquivo>` (sintaxe; custo ~50 ms).
  - testes, primeira que existir: `vitest` local → `node <bin do vitest> related <arquivos> --run`;
    `jest` local → `node <bin do jest> --findRelatedTests <arquivos> --ci`; `scripts.test` do
    `package.json` começando com `node --test` → `node --test --test-reporter=spec` no projeto.
    Nenhuma → sem passo de teste (log `skip`).
  - Binários locais resolvidos pelo campo `bin` do `package.json` do pacote em `node_modules` e
    executados com `process.execPath`: sem `.cmd`, sem shell, igual em Windows e Linux.
- **Rationale**: `.cmd` no Windows exige shell (o Runner da Fase 1 já rejeita `%`/`\n` por isso);
  `--test-reporter=spec` explícito porque o default muda entre Node 20 (tap fora de TTY) e 22.
  `node --test` sem argumento usa a descoberta padrão (evita o problema de diretório no Windows
  registrado no ledger da Fase 1).
- **Alternativas**: `npm test` (rejeitada: roda o projeto inteiro, saída imprevisível, `.cmd`).

## D6 — Fallback .NET (§8.2 sem testmap)

- **Decisão** (projeto = `*.csproj` mais próximo; extensões `.cs .csproj .razor .cshtml`):
  - typecheck: `dotnet build <csproj> -nologo -v q -clp:ErrorsOnly --artifacts-path <tmp>`.
  - testes: o próprio csproj se for de teste (contém `Microsoft.NET.Test.Sdk`); senão os csproj de
    teste sob a raiz (até profundidade 6, ignorando `bin obj node_modules .git`) com
    `ProjectReference` para ele → `dotnet test <testproj> -nologo --artifacts-path <tmp> --logger
    "console;verbosity=minimal"`. Typecheck falhou → testes não rodam.
  - `<tmp>` = `os.tmpdir()/deviakit-artifacts/<sha1(raiz) 12>` (fora de pasta sincronizada,
    resolve também §8.1 "Pasta sincronizada").
  - Extração de erro: linhas `error CS\d+|error MSB\d+` e `Failed <nome>` + 3 linhas seguintes.
- **Fixture**: `xunit` com versões do template do SDK local (`dotnet new xunit`, SDK 10.0.402):
  `Microsoft.NET.Test.Sdk 17.14.1`, `xunit 2.9.3`, `xunit.runner.visualstudio 3.1.4`.
  `TargetFramework` gerado pelo teste a partir de `dotnet --version` (major → `net<major>.0`), porque
  a máquina local só tem SDK 10 e o CI tem o SDK do runner. Teste pulado se `dotnet` ausente ou
  `DEVIAKIT_SKIP_DOTNET=1` (restore precisa de rede para o NuGet).
- **Alternativas**: MSTest (mesmo custo de restore); sem fixture .NET (rejeitada: aceite §7.1
  pede fixture de projeto e a Fase 7 reutiliza).

## D7 — Tempo, processo e fail-open (H10)

- **Decisão**: `hooks.json` declara `timeout: 600` no Stop (máximo default da doc para `command`).
  `runHook` do H10 usa watchdog de 590 s. O orçamento real é `verifyGate.timeoutSec` (default 180),
  limitado a 570; cada passo recebe o restante. Estouro → mata a árvore (`taskkill /T /F` no Windows;
  `process.kill(-pid)` com `detached` no POSIX), `allow` com aviso, `outcome: 'timeout'`, não conta
  rodada. Captura de saída limitada a 1 MiB por passo.
- **Rationale**: Princípio II (timeout próprio < declarado; fail-open).

## D8 — Grafo sujo (contrato da Fase 4)

- **Decisão**: no Stop, antes do verificador: se `<raiz>/.deviakit/state/graph-dirty` existe, apaga
  o marcador e dispara `graphify update .` com `spawn(..., { detached: true, stdio: 'ignore',
  windowsHide: true }).unref()`. `graphify` ausente (`ENOENT`) → log, marcador já consumido (o
  próximo H7 recria). Independe de `verifyGate.enabled`. Conferido: `graphify update <path>` existe
  em 0.9.65 ("re-extract code files and update the graph (no LLM needed)").
- **Rationale**: spec §7.1 H10 e Fase 4 `specs/004-fase-4-contexto-sessao/spec.md` US4/FR-005.

## D9 — Comandos slash `/dk-lesson` e `/dk-metrics`

- **Decisão**: arquivos `plugins/deviakit-core/commands/dk-lesson.md` e `dk-metrics.md` (layout de
  §3; a doc diz que `commands/` "still works", e skill de mesmo nome venceria — não há). Nome
  invocável: `/deviakit-core:dk-lesson` (plugin namespacing, doc `plugins-reference` → `name`);
  a forma curta `/dk-lesson` vale quando não há colisão. `/dk-metrics` manda o Claude rodar via Bash
  `node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs" metrics $ARGUMENTS` com
  `allowed-tools: Bash(node *)`.
- **Rationale**: doc `plugins/loading` → "Relative-path plugins in a marketplace you added from a
  local path: the plugin loads in place … `CLAUDE_PLUGIN_ROOT` points at the source directory" — é
  o caso do kit (`marketplaces[].source = local:${KIT_ROOT}` no manifest), então o CLI está em
  `../../cli`. `${CLAUDE_PLUGIN_ROOT}` é substituído no corpo do comando. Não uso `` !`cmd` `` porque
  a doc não garante `$ARGUMENTS` dentro do bloco.
- **Risco aceito**: instalação por marketplace GitHub copia o plugin para o cache e o CLI some; o
  comando detecta (arquivo ausente) e orienta rodar `node <clone>/cli/bin/deviakit.mjs metrics`.

## D10 — Métrica `verifyRounds` e `rework.nudges`

- **Decisão**: `aggregate` lê `hooks.log.1` + `hooks.log` (rotação de 1 MiB) por uma função comum
  `readHookLog`, usada também por `guardBlocks` (corrige perda de dado na rotação; contagem de
  `deny` inalterada). `verifyRounds = { runs, failures, fixedInTurn, giveUps, timeouts }` contado em
  linhas `hook: 'verify-gate'` por `outcome` (`pass|fail|giveup|timeout`); `fixedInTurn` = `pass`
  com `round >= 1`. `rework.nudges` = linhas `hook: 'lesson-nudge'`, `decision: 'context'`. Sem log
  → `null` (como `guardBlocks`).
- **Padrões de correção**: `metrics` passa a ler `loadConfig({home}).config.lessonNudge.
  correctionPatterns` (hoje constante duplicada em `cli/src/metrics.mjs`) e `aggregate` usa
  `matchesCorrection` de `hooks/lib/correction.mjs` — mesma função do H11 (FR-013). Precedente de
  import CLI → lib do plugin: `cli/src/doctor/checks.mjs` já importa `loadConfig`.

## D11 — `lessons.md` e graphify `save-result`

- **Decisão**: formato em `contracts/lessons-format.md` (cabeçalho `## AAAA-MM-DD · <classe> ·
  <título>` + 3 bullets). Escrito pela skill; a Fase 4 (H6) lê as 3 últimas entradas. `graphify
  save-result --outcome corrected --correction <texto> --nodes <nós>` é **opcional** no
  `lesson-loop` (quando há `graphify-out/` e a lição se liga a símbolos); `lessons.md` continua a
  fonte. Conferido `graphify save-result --help` (0.9.65): `--question`, `--answer`, `--outcome
  {useful,dead_end,corrected}`, `--correction`, `--nodes`.
- **Rationale**: §8.1 "Avaliar na Fase 3 se o S4 grava aqui também": grava, sem depender.

## D12 — H11: heurística

- **Decisão**: substring sem diferenciar maiúsculas (igual ao `metrics` atual), padrões de
  `lessonNudge.correctionPatterns`; prompt que começa com `/` é ignorado. Saída exata:
  `Correção detectada: ao terminar, aplicar skill \`lesson-loop\``. Loga `decision: 'context'`
  (o runtime já loga `context`), que é o "contador de retrabalho" do H11.

## D13 — Config nova

- **Decisão**: `verifyGate.commands` (default `{}`): `{ "<stack>": { "typecheck": [argv] | null,
  "tests": [argv] | null } }`, com marcadores `{project}`, `{files}`, `{artifacts}` expandidos pelo
  núcleo; `null` desliga o passo. Valor fora do formato → passo default + erro de config no log.
  Adicionado em `DEFAULTS` e `cli/schema/config.schema.json`.
- **Rationale**: §8.2 "Os comandos ficam no adapter, configuráveis em `.deviakit/config.json`".

## Riscos

| Risco | Mitigação |
|---|---|
| Stop de 180 s em solução .NET grande | build só do csproj afetado; `timeoutSec`; `enabled:false` por projeto |
| `stop_hook_active` mudar de semântica | contador persistido funciona sem ele (D2); teste com payload gravado |
| Restore NuGet no CI lento/flaky | teste .NET com `timeout` próprio e `DEVIAKIT_SKIP_DOTNET` |
| Edição via shell não rastreada | documentado; Fase 7 pode usar `git diff --name-only` |
| `state/` cresce por sessão | parked: limpeza por idade (≥ 14 dias) fica para a Fase 4 (H6 roda no início de sessão) |
| graphify local 0.9.65 ≠ pin 0.9.63 | resolvido: T021 fixa 0.9.65; `update .` conferido nela; falha → log, fail-open |

## Reconciliação entre fases (2026-11-23)

Análise cruzada das Fases 3–7 (Fase 2 fixa). Correções que afetam esta fase, a dona dos contratos de
verificador, `lessons.md` e do pin do graphify:

- **Nomes do verificador (Fase 7)**: `fallbackTestCommands` é o nome oficial; `test-fallback.mjs` não existe.
  `Command.stack` = id do verificador (`node`, `dotnet`); `cwd` absoluto; `verifyGate.commands[stack].tests`
  vence a seleção por testmap. `contracts/verifier.md` atualizado.
- **Helpers públicos para a Fase 7**: `localBin` (T007, `node.mjs`) e `testArgv` (T008, `dotnet.mjs`) viram
  export nomeado com teste; a Fase 7 monta o argv dos testes selecionados com eles (sem `npx`, sem shell).
- **`testCommandsFor`**: chamado por grupo (`[group]`), preservando "typecheck do grupo antes dos testes do grupo".
- **Pin do graphify**: T021 (esta fase) fixa 0.9.65; Fases 4/5 só consomem (a Fase 5 T029 deixou de editar o manifest).
- **`lessons.md`**: parser único `lib/lessons.mjs` (T022); Fase 4 (`parseLessons`) e Fase 5 (impact-brief)
  importam; contrato ganhou regra de comentário HTML e de criação/append.
- **`hooks.json`**: o teste de T009 passa a verificar inclusão (não "5 itens"): a Fase 2 já acrescentou H12 ao
  `PreToolUse` e as Fases 4/5 acrescentam mais.
- **Raiz do marcador `graph-dirty`**: `findProjectRoot` (T012) é a regra única; a Fase 4 T003 a re-exporta.
