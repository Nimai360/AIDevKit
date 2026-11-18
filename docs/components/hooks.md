# Hooks do deviakit-core

Todos PreToolUse, fail-open (erro/timeout interno de 8 s -> sem decisao, exit 0, linha em `~/.claude/deviakit/logs/hooks.log`).

| hook | evento/matcher | bloqueia? | p95 ms |
|---|---|---|---|
| H1 rtk (comando direto `rtk hook claude`) | PreToolUse `Bash` | nao (reescreve comando via rtk) | ~138 (rtk sozinho; mediana 110) |
| guard-shell-grep | PreToolUse `Bash\|PowerShell` | sim (deny) | 258 |
| guard-grep-symbol | PreToolUse `Grep` | sim (deny) | 224 |
| guard-read | PreToolUse `Read` | sim (deny) | 368 |
| guard-throwaway | PreToolUse `Write` | pergunta (ask) | 284 |

Medicao: 50 execucoes sequenciais por hook (`spawnSync node <hook>.mjs`, fixture minima), Windows 11, Node 22.13, rtk 0.42.x. H1 chama o rtk direto, sem wrapper Node (um wrapper custava ~650 ms p95). guard-* ≈ Node startup no Windows (`node -e 0` p95 223 ms); re-medir em maquina ociosa. Ausencia do rtk: saida nao-zero diferente de 2 e erro nao bloqueante (no-op efetivo).

D4: a ordem entre hooks que casam o mesmo evento e irrelevante. O Claude Code os roda em paralelo e um `deny` de qualquer um prevalece; nao ha ordem H12 -> H3 -> H1 garantida.
