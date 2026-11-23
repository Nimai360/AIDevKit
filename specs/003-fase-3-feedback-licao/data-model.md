# Data model — Fase 3

Todos os caminhos de estado ficam em `kitHome(home) = <home>/.claude/deviakit/` (`hooks/lib/paths.mjs`),
com `home = DEVIAKIT_HOME ?? os.homedir()` (mesma regra do `runHook`).

## SessionId

- Origem: `payload.session_id`.
- Validação: `^[A-Za-z0-9_-]{1,128}$`. Inválido/ausente → nenhum arquivo é lido ou gravado; log
  `error` (`session_id inválido`).

## ChangedList — `state/<sid>.changed`

- Texto, uma linha por edição: `path.resolve(tool_input.file_path)`; separador `\n`; UTF-8 sem BOM.
- Só cresce (append por H9). Pode conter repetidos.
- Leitura tolera `\r\n` e linha final sem `\n`.

## VerifyState — `state/<sid>.verify.json`

```json
{ "verifiedLines": 12, "round": 1, "updatedAt": "2026-11-23T12:00:00.000Z" }
```

| Campo | Tipo | Regra |
|---|---|---|
| `verifiedLines` | inteiro ≥ 0 | linhas de ChangedList já cobertas por verificação aprovada (ou sem stack). `> nº de linhas` → trata como `nº de linhas` |
| `round` | inteiro ≥ 0 | falhas seguidas na cadeia atual (`research.md` D2) |
| `updatedAt` | ISO-8601 | informativo |

- Escrita atômica (`.tmp` + `rename`). Ilegível → tratado como `{verifiedLines:0, round:0}` + log.

Transições (H10, `maxRounds = M`):

| Estado | Evento | Novo estado | Saída |
|---|---|---|---|
| qualquer | sem pendências | inalterado | allow (sem log) |
| `round=r` | `stop_hook_active !== true` | `round=0` antes de avaliar | — |
| `round=r` | verificação aprovada | `verifiedLines=N, round=0` | allow, `outcome:pass, round:r` |
| `round=r` | falha e `r+1 <= M` | `round=r+1` | block, `outcome:fail, round:r+1` |
| `round=r` | falha e `r+1 > M` | `round=0` (cursor não anda) | allow + aviso, `outcome:giveup, round:r+1` |
| qualquer | tempo esgotado | inalterado | allow + aviso, `outcome:timeout` |
| qualquer | nenhum arquivo pendente com stack | `verifiedLines=N` | allow (sem log) |

## GraphDirtyMarker — `<raiz>/.deviakit/state/graph-dirty`

- Produzido pelo H7 (Fase 4; conteúdo: timestamp ISO). Consumido pelo H10: apagado antes do
  `spawn` de `graphify update .`. Até a Fase 4 existir o marcador nunca aparece (H10 → `'none'`).
- Raiz do marcador = `findProjectRoot(root)` (T012): ancestral com `.deviakit/`, até 8 níveis — a mesma
  regra do H7 (`specs/004-fase-4-contexto-sessao/contracts/graph-dirty.md`).

## Config (acréscimo em `DEFAULTS` e no schema)

```json
"verifyGate": { "enabled": true, "timeoutSec": 180, "maxRounds": 2, "commands": {} }
```

`commands[<stack>].typecheck|tests`: `string[]` (argv com `{project}`, `{files}`, `{artifacts}`)
ou `null`. Os campos `enabled/timeoutSec/maxRounds` e `lessonNudge.*` já existem (Fase 1).

## Lesson

Ver `contracts/lessons-format.md`.
