# Contrato — H6 session-brief

## Entrada

Payload `SessionStart`: `{ hook_event_name: "SessionStart", source: "startup|resume|clear|compact|fork",
cwd, session_id, … }`. `source` ausente/desconhecido é tratado como `startup`.

## Saída

`{ decision: 'context', text }` via `runHook` → `additionalContext` (ver research D5). Sem nada a dizer
(ex.: cwd inexistente) → `{ decision: 'allow' }` (stdout vazio).

## Função de produção

`buildBrief({ cwd, source, config, git, now }) → { text: string, lines: number }` em
`plugins/deviakit-core/hooks/lib/session-brief.mjs`.

- `git(args: string[]) → string | null`: executa `git -C <cwd> …` com timeout 700 ms e `windowsHide`;
  `null` se falhar/estourar. Injetável nos testes. Default: `defaultGit(cwd)`.
- `now: () => number` (ms). Default `Date.now`.
- Raiz do projeto = `git rev-parse --show-toplevel` (fallback: `cwd`). `.deviakit/` é procurado na raiz.

## Blocos (prioridade 1 = mantido por último ao cortar)

| Prio | Bloco | Linhas |
|---|---|---|
| 0 | cabeçalho `DEVIAKIT brief (<source>)` | 1 |
| 1 | `branch: <nome>` + `*` se árvore suja; `HEAD: <sha7> <idade>` | 1 |
| 2 | dossiê ativo: `dossiê ativo: <slug>` + até 3 linhas úteis de cada seção `Spec`, `Tarefa atual`, `Próximo passo`, `Pendências` (prefixo `  <seção>: `) | ≤ 13 |
| 3 | `grafo: <idade> (HEAD: <idade>)` + ` (desatualizado)` se mtime < commit HEAD; `grafo: ausente` se não há `graphify-out/graph.json` e há `.deviakit/` | 1 |
| 4 | `lições recentes:` + até 3 linhas `  - …` | ≤ 4 |
| 5 | `status: <N> alterado(s)` + até 10 linhas `  <XY> <caminho>` (+ `  … +K`) a partir de `git status --short` | ≤ 12 |
| 6 | `diff: <n> arquivo(s), +<ins> -<del>` + até 10 linhas de `git diff --stat` | ≤ 12 |
| 7 | sem `.deviakit/` e `source` = `startup`: `projeto sem .deviakit/ — \`deviakit init\` prepara o contexto` | 1 |

Cortes: (1) remove blocos de prioridade 6, 5, 4, 3 nessa ordem até caber em `sessionBrief.maxLines`;
(2) se ainda não couber, trunca as linhas do dossiê; (3) última linha vira
`… (+N linhas omitidas)` quando houve corte; (4) o total **nunca** passa de `maxLines` linhas nem de
9.000 caracteres (corta por caracteres no fim, em fronteira de linha).

## `compact`

Mesmos blocos 0, 1, 3, 4, mas o bloco 2 vira o dossiê **inteiro** (`parseDossier` → todas as seções
não vazias, `## Nome` + linhas), limitado por `sessionBrief.compactDossierMaxLines` linhas e 9.000
caracteres; blocos 5/6 omitidos (a árvore de trabalho não mudou com o compact). `maxLines` não se aplica
ao bloco do dossiê neste caso, só aos demais.

## Idade

`fmtAge(seconds)`: `<60 s → "agora"`; `<3600 → "<n>min"`; `<86400 → "<n>h"`; senão `"<n>d"`.

## Fail-open

Qualquer `null` de git ou erro de fs omite o bloco correspondente; exceção inesperada é capturada por
`runHook` (log em `hooks.log`, exit 0).
