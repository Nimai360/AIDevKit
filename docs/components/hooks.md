# Hooks do deviakit-core

Todos PreToolUse. Os `guard-*` sao fail-open (erro/timeout interno de 8 s -> sem decisao, exit 0, linha em `~/.claude/deviakit/logs/hooks.log`). H1 e o comando `rtk hook claude` chamado direto, sem wrapper Node.

| hook | evento/matcher | bloqueia? | p95 ms | ≤300 ms? |
|---|---|---|---|---|
| H1 rtk (`rtk hook claude`) | PreToolUse `Bash` | nao (reescreve comando via rtk) | 582 (med 264) | nao |
| guard-shell-grep | PreToolUse `Bash\|PowerShell` | sim (deny) | 301 (med 189) | nao (marginal) |
| guard-grep-symbol | PreToolUse `Grep` | sim (deny) | 265 (med 164) | sim |
| guard-read | PreToolUse `Read` | sim (deny) | 385 (med 173) | nao |
| guard-throwaway | PreToolUse `Write` | pergunta (ask) | 494 (med 301) | nao |
| referencia: `node -e 0` | - | - | 218 (med 138) | - |

Medicao em 2026-11-18, Windows 11, Node 22.13, rtk 0.42.x, maquina nao ociosa (valores oscilam entre rodadas: p95 do guard-read ja deu 368 e 563). Metodo: 50 execucoes sequenciais por linha com `child_process.spawnSync`, tempo de parede por execucao, p95 = 48o valor ordenado. Guards: `node <hook>.mjs` com payload minimo no stdin. H1: `spawnSync("rtk", ["hook","claude"], { input: <payload Bash minimo> })`, 50 execucoes.

Veredito: orçamento de 300 ms não é atingível por hook Node no Windows (node -e 0 p95 223 ms); desvio aceito na Fase 1; reavaliar na Fase 2 (opção: um único processo Node para os 4 guards por matcher). Re-medir em maquina ociosa.

rtk ausente: toda chamada Bash mostra um erro de hook nao bloqueante (saida nao-zero diferente de 2 = no-op efetivo). `doctor` (Task 17) sinaliza rtk ausente.

D4: a ordem entre hooks que casam o mesmo evento e irrelevante. O Claude Code os roda em paralelo e um `deny` de qualquer um prevalece; nao ha ordem H12 -> H3 -> H1 garantida.

## H12 guard-dotnet-gdrive

PreToolUse `Bash|PowerShell`, opcional e inerte por padrão. Bloqueia `dotnet build` e `dotnet test` sem `--artifacts-path` quando o diretório (ou o argumento de projeto) está numa pasta listada em `guards.syncedPaths` do `~/.claude/deviakit/config.json` (lista vazia por padrão: libera tudo). O motivo traz o comando corrigido com `--artifacts-path` em temp. Fail-open com log em `hooks.log`. Veja a skill `dotnet-gdrive-artifacts`.

| hook | evento/matcher | bloqueia? |
|---|---|---|
| H12 guard-dotnet-gdrive | PreToolUse `Bash\|PowerShell` | sim (deny), só com `syncedPaths` configurado |
