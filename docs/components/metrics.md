# deviakit metrics

Lê `~/.claude/projects/**/*.jsonl` (transcripts locais; nada sai da máquina). Fórmulas e campos: spec §7.6.

## Conferência com o ccusage (Fase 0, Task 4)

Data: 2026-11-23. ccusage `20.0.51` (fixado no manifest). Janela: desde 2026-11-02 00:00 BRT.

| campo | ccusage `claude daily` | deviakit metrics | Δ |
|---|---|---|---|
| input | 33.520 | 33.554 | +0,10% |
| output | 14.412.776 | 14.425.670 | +0,09% |
| cacheRead | 2.947.812.465 | 2.950.129.825 | +0,08% |
| cacheWrite | 78.161.695 | 78.186.582 | +0,03% |

Aceite (≤ 2% em cada campo): ✓. O resíduo vem das sessões que ainda estavam sendo escritas entre as duas execuções.

Comandos:

```bash
npx -y ccusage@20.0.51 claude daily --json --since 20261102
node cli/bin/deviakit.mjs metrics --json --since 2026-11-02T03:00:00Z
```

Achados da conferência:

- **O `ccusage daily` sem subcomando soma todos os agentes detectados** (Codex, etc.): deu input 3,0 M contra 33 k só do Claude. Para comparar, use `ccusage claude daily`.
- **Bug corrigido:** o `deviakit metrics` filtrava só o arquivo pelo `--since` (mtime) e somava todo o histórico de um transcript tocado depois da data (+2,7% de cacheRead na janela medida). Agora uso e eventos são filtrados pelo `timestamp` de cada linha. Teste: `cli/test/metrics/aggregate.test.mjs` ("since filtra uso e eventos por ts").
- `--since AAAA-MM-DD` é meia-noite **UTC**; o ccusage usa a data local. Para janelas iguais, passe o ISO com fuso (`2026-11-02T03:00:00Z` = 00:00 BRT).
