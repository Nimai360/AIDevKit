# Hooks do deviakit-core

Todos PreToolUse, fail-open (erro/timeout interno de 8 s -> sem decisao, exit 0, linha em `~/.claude/deviakit/logs/hooks.log`).

| hook | evento/matcher | bloqueia? | p95 ms |
|---|---|---|---|
| rtk-rewrite (H1) | PreToolUse `Bash` | nao (reescreve comando via rtk) | 646 (rtk real) |
| guard-shell-grep | PreToolUse `Bash\|PowerShell` | sim (deny) | 258 |
| guard-grep-symbol | PreToolUse `Grep` | sim (deny) | 224 |
| guard-read | PreToolUse `Read` | sim (deny) | 368 |
| guard-throwaway | PreToolUse `Write` | pergunta (ask) | 284 |

Medicao: 50 execucoes sequenciais por hook (`spawnSync node <hook>.mjs`, fixture minima), Windows 11, Node 22.13, rtk 0.42.x. Referencia na mesma maquina: `node -e 0` tem p95 223 ms (mediana 144 ms); `rtk hook claude` sozinho tem mediana 110 ms. O p95 e dominado pelo custo de iniciar o processo Node; o alvo de 300 ms (spec) nao e atingido por rtk-rewrite (node + rtk em serie) nem, as vezes, por guard-read nesta maquina. As medicoes variam entre rodadas (guard-read: 563 e 368 ms).

D4: a ordem entre hooks que casam o mesmo evento e irrelevante. O Claude Code os roda em paralelo e um `deny` de qualquer um prevalece; nao ha ordem H12 -> H3 -> H1 garantida.
