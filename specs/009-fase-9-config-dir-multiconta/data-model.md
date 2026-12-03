# Data Model — Fase 9

## ConfigTarget (em memória; `hooks/lib/paths.mjs`)

| Campo | Tipo | Regra |
|---|---|---|
| `dir` | string absoluto | D1: `--config-dir` > `CLAUDE_CONFIG_DIR` (se `!homeExplicit`) > `<home>/.claude`; `~` expandido |
| `home` | string absoluto | `--home` ou `os.homedir()` (CLI); `DEVIAKIT_HOME` ou `os.homedir()` (hooks) |
| `explicit` | boolean | `path.resolve(dir)` ≠ `path.resolve(home, '.claude')` (Windows: sem caixa) |
| `claudeJson` | string | `explicit ? <dir>/.claude.json : <home>/.claude.json` (FR-005) |
| `kitHome` | string | `<dir>/deviakit` |
| `childEnv` | objeto | env base + `CLAUDE_CONFIG_DIR=<dir>` se `explicit`; senão sem a chave (FR-007) |

Validação (FR-004, só `explicit`): `dir` existe e contém ao menos um de `.credentials.json`, `.claude.json`, `plugins/`.

## install-state.json (por conta, `<dir>/deviakit/`) — campos novos

```json
{
  "configDir": "<dir>",
  "peers": ["<outro dir>"],
  "pluginRoot": "<realpath da raiz de plugins ou valor resolvido de CLAUDE_CODE_PLUGIN_CACHE_DIR>",
  "sharedItems": [{ "item": "settings.json", "realPath": "<realpath>", "originBackup": "<dir de backup com o original>" }]
}
```

- `peers`: união entre execuções; atualizado nas duas pontas no `persistState`.
- Par **ativo** = `<peer>/deviakit/install-state.json` existe e é legível.
- `sharedItems[].originBackup`: herdado do par ativo com mesmo `realPath`, senão o backup desta conta.
- Campos existentes (`kitVersion`, `backupDir`, `pluginsInstalled`, …) inalterados; `mergeState` faz união dos novos.

## Backup de MCP (`<to>/backups/mcp-sync-<stamp>/`)

`claude.json.mcpServers.json` (valor de `mcpServers` do destino antes do sync) + `manifest.json`
`{ createdAt, from: "<dir>", mcpServers: "present"|"absent"|"no-file", added: [], updated: [] }`.

## Drift (doctor, por item)

`{ id: 'shared-drift:<item>'|'plugin-drift:<id>'|'mcp-drift:<nome>', status: 'warn'|'ok', message, fix? }` — mesmo formato dos
checks atuais.

## Transições do uninstall (por item do backup)

```
compartilhado? ──não──► restore/remove (regra atual)
     │sim
par ativo com mesmo realPath? ──sim──► manter + warn 'compartilhado com <par>'
     │não
restore de originBackup (existe) ──► senão backup da conta + warn
```
