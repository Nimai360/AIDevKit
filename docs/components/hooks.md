# Hooks do aidevkit-core

Todos PreToolUse. Os `guard-*` sao fail-open (erro/timeout interno de 8 s -> sem decisao, exit 0, linha em `~/.claude/aidevkit/logs/hooks.log`). H1 e o comando `rtk hook claude` chamado direto, sem wrapper Node.

| hook | evento/matcher | bloqueia? | p95 ms | ≤300 ms? |
|---|---|---|---|---|
| H1 rtk (`rtk hook claude`) | PreToolUse `Bash` | nao (reescreve comando via rtk) | 582 (med 264) | nao |
| guard-shell-grep | PreToolUse `Bash\|PowerShell` | sim (deny) | 301 (med 189) | nao (marginal) |
| guard-grep-symbol | PreToolUse `Grep` | sim (deny) | 265 (med 164) | sim |
| guard-read | PreToolUse `Read` | sim (deny) | 385 (med 173) | nao |
| guard-throwaway | PreToolUse `Write` | pergunta (ask) | 494 (med 301) | nao |
| referencia: `node -e 0` | - | - | 218 (med 138) | - |
| H9 change-tracker | PostToolUse `Edit\|Write\|MultiEdit` | nao (registra o arquivo em `state/<sid>.changed`) | 93 (med 73) | sim |
| H10 verify-gate | Stop | sim (`decision: block`, ate `maxRounds`; sem pendencias: nao-op) | 117 (med 83) | sim |
| H11 lesson-nudge | UserPromptSubmit | nao (injeta 1 linha de contexto) | 95 (med 71) | sim |
| H8 impact-brief | PreToolUse `Edit\|MultiEdit` | sim (`deny` uma vez por arquivo e sessao, modo `denyOnce`) | nao medido | sem indice: libera sem spawn |
| guard-config-protection | PreToolUse `Edit\|MultiEdit\|Write` | nao (avisa) | nao medido | - |
| guard-git-no-verify | PreToolUse `Bash\|PowerShell` | nao (avisa) | nao medido | - |

Medicao em 2026-11-18, Windows 11, Node 22.13, rtk 0.42.x, maquina nao ociosa (valores oscilam entre rodadas: p95 do guard-read ja deu 368 e 563). Metodo: 50 execucoes sequenciais por linha com `child_process.spawnSync`, tempo de parede por execucao, p95 = 48o valor ordenado. Guards: `node <hook>.mjs` com payload minimo no stdin. H1: `spawnSync("rtk", ["hook","claude"], { input: <payload Bash minimo> })`, 50 execucoes.

Linhas H9/H10/H11 (Fase 3): medicao em 2026-11-23, mesmo metodo (50 execucoes sequenciais, `spawnSync`, p95 = 48o valor), payload minimo, `AIDEVKIT_HOME` temporario. Referencia `node -e 0` nessa rodada: p95 83 (med 52), entao os numeros nao sao comparaveis com as linhas da Fase 1. H10 medido sem pendencias (caminho comum: nenhum verificador roda); com pendencias o custo e o dos comandos do stack (ver `verify-gate.md`).

Veredito: orçamento de 300 ms não é atingível por hook Node no Windows (node -e 0 p95 223 ms); desvio aceito na Fase 1; reavaliar na Fase 2 (opção: um único processo Node para os 4 guards por matcher). Re-medir em maquina ociosa.

rtk ausente: toda chamada Bash mostra um erro de hook nao bloqueante (saida nao-zero diferente de 2 = no-op efetivo). `doctor` (Task 17) sinaliza rtk ausente.

D4: a ordem entre hooks que casam o mesmo evento e irrelevante. O Claude Code os roda em paralelo e um `deny` de qualquer um prevalece; nao ha ordem H12 -> H3 -> H1 garantida.

## H12 guard-dotnet-gdrive

PreToolUse `Bash|PowerShell`, opcional e inerte por padrão. Bloqueia `dotnet build` e `dotnet test` sem `--artifacts-path` quando o diretório (ou o argumento de projeto) está numa pasta listada em `guards.syncedPaths` do `~/.claude/aidevkit/config.json` (lista vazia por padrão: libera tudo). O motivo traz o comando corrigido com `--artifacts-path` em temp. Fail-open com log em `hooks.log`. Veja a skill `dotnet-gdrive-artifacts`.

| hook | evento/matcher | bloqueia? |
|---|---|---|
| H12 guard-dotnet-gdrive | PreToolUse `Bash\|PowerShell` | sim (deny), só com `syncedPaths` configurado |

## guard-config-protection e guard-git-no-verify (Fase 8)

Nunca bloqueiam: o aviso sai como `systemMessage` (aparece na tela) mais `additionalContext` (chega ao modelo, para entrar no relatorio final), sem `permissionDecision`. Fail-open como os demais guards. Em ambos, a autorizacao vem do **ultimo prompt humano** (lido do transcript so quando o hook ja ia avisar): se ele pediu a mudanca, nao ha aviso.

`guard-config-protection` (Edit/MultiEdit/Write) avisa em 3 casos:

1. editar config de lint/analyzer que **ja existe** (`.editorconfig`, `.globalconfig`, `Directory.Build.props/targets`, `.ruleset`, `stylecop.json`, eslint, prettier, biome, `tsconfig*.json`, stylelint);
2. `.csproj/.vbproj/.fsproj/.props/.targets` **ganhando** supressao (`NoWarn`, `WarningsNotAsErrors`, `TreatWarningsAsErrors` false, `Nullable` disable, analyzers desligados);
3. codigo **ganhando** supressao (`#pragma warning disable`, `[SuppressMessage]`, `@ts-ignore/@ts-nocheck/@ts-expect-error`, `eslint-disable`, `noqa`, `type: ignore`, `ReSharper disable`, `nolint`).

Nao avisa ao criar config novo, em edicao comum, nem ao manter ou remover supressao (conta antes/depois do trecho tocado). Autorizacao: nos config existentes, o prompt cita o nome do arquivo (ex.: `tsconfig`); nas supressoes, o prompt tem palavras como `pragma`, `nowarn`, `suppress`, `nullable`, `eslint-disable`, `noqa`, `analyzer`. "warning" ou "aviso" sozinhos nao autorizam.

`guard-git-no-verify` (Bash/PowerShell) avisa quando o comando pula os hooks do git: `--no-verify` em commit/push/merge/rebase/cherry-pick/am/revert/pull, `git commit -n` e troca de `core.hooksPath`. Autorizacao: o prompt cita `no-verify` ou `hooksPath`, ou diz "pular o hook", "skip hooks" ou "sem hooks". E analise estatica do texto: bypass montado em runtime (variavel, eval, alias) nao e pego.

## Pasta da sessão

Os hooks e comandos de projeto usam a pasta de config da sessão: `CLAUDE_CONFIG_DIR` se definida, senão `~/.claude` (`AIDEVKIT_HOME` tem precedência nos testes). Log (`aidevkit/logs/hooks.log`), config e marcadores ficam nela, então cada conta tem os seus. No CLI, `--config-dir <pasta>` escolhe a conta explicitamente; veja `multi-account.md`.

## H8 impact-brief: modo

Padrao `denyOnce`: a 1a edicao de um arquivo com impacto e negada com o resumo (`IMPACT ...`) e a seguinte passa. `additionalContext` do PreToolUse chega ao modelo depois da edicao, entao so o `deny` entrega o resumo antes dela. `impactBrief.mode = "additionalContext"` evita o round-trip. Detalhes e latencias em `boundaries.md`.
