# Contrato — flags de conta e `deviakit mcp sync`

## Flags

| Comando | `--config-dir <dir>` | `--home <dir>` |
|---|---|---|
| `install`, `sync`, `uninstall`, `doctor` | repetível; dedup por caminho resolvido | mantido; anula env `CLAUDE_CONFIG_DIR` |
| `metrics`, `init` | no máximo 1 (2+ → uso, exit 2) | mantido; anula env |
| `index`, `tests-for`, `docs-ingest`, `testmap` | não (usam `sessionConfigDir(env)`) | — |

Uso inválido → `UsageError`, exit 2, mensagem `uso: deviakit <cmd> … [--config-dir <dir>]…`.
Conta explícita que não parece config (FR-004) → exit 1: `<cmd> abortado: <dir> não parece pasta de config do Claude Code;
inicialize com CLAUDE_CONFIG_DIR=<dir> claude e /login`.

## Saída com várias contas

```
conta: ~/.claude-acme
✓ copy CLAUDE.md
…
conta: ~/.claude-acme-alt
✓ home 9 arquivo(s) — inalterado(s)
…
✓ install concluído — 0 falha(s)
```

Doctor `--json` com 1 conta: formato atual `{ checks, ok }`. Com 2+: `{ accounts: [{ configDir, checks, ok }], drift: [checks], ok }`.

## `deviakit mcp sync`

```
deviakit mcp sync --from <dir> --to <dir> [--to <dir>…] [--only <nome>] [--overwrite] [--dry-run] [--home <dir>]
```

- `--from`/`--to` aceitam `default` = conta padrão (`<home>/.claude`, `.claude.json` em `<home>`).
- Linhas: `✓ mcp-add <nome> → <to>`, `✓ mcp <nome> — inalterado`, `⚠ mcp-conflict <nome> — difere no destino; use --overwrite`,
  `⚠ mcp-secret <nome>.<campo> — valor literal; troque por ${VAR}`, `⚠ … — dry-run`, `✗ mcp-add <nome> — código N: <1ª linha stderr>`.
- Exit: 0 sem `✗`; 1 com `✗`; 2 uso.
- Nunca imprime valor de `env`/`headers`/`args`.

## Env dos subprocessos `claude`

Conta explícita: `{ ...env, CLAUDE_CONFIG_DIR: dir }`. Conta padrão: `env` sem `CLAUDE_CONFIG_DIR`. Vale para todas as
chamadas listadas em research R4 (install/plugins, uninstall, doctor, init, mcp sync).
