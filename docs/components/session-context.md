# Contexto de sessão (Fase 4)

Faz a IA começar cada sessão sabendo onde o trabalho parou: um resumo curto injetado no `SessionStart` (H6), um marcador de grafo desatualizado (H7), o dossiê da feature e o `deviakit init`, que prepara o projeto.

## H6 session-brief

`SessionStart` (`startup|resume|clear|compact|fork`). Injeta como contexto só **fatos** (nunca instruções): branch e HEAD, dossiê ativo (até 3 linhas de `Spec`, `Tarefa atual`, `Próximo passo`, `Pendências`), idade do grafo (`(desatualizado)` se for mais antigo que o HEAD), 3 últimas lições de `.deviakit/lessons.md`, `git status` e `git diff --stat`. Limites: `sessionBrief.maxLines` (40) e 9.000 caracteres; ao cortar, remove diff, status, lições e grafo, nessa ordem, e a última linha vira `… (+N linhas omitidas)`. No `compact` o dossiê entra inteiro (limite `sessionBrief.compactDossierMaxLines`, 120) e status/diff não entram. Fail-open: git ou arquivo ausente só omite o bloco. Desligar: `sessionBrief.enabled = false` em `.deviakit/config.json`.

## H7 graph-refresh

`PostToolUse` `Edit|Write|MultiEdit`. Ao editar um arquivo de código dentro de um projeto com `.deviakit/`, grava `.deviakit/state/graph-dirty` (1 linha ISO-8601 UTC, só na primeira edição). Não roda graphify; o H10 (Fase 3) consome o marcador e faz `graphify update .` em segundo plano. Ignora `node_modules/`, `graphify-out/`, `.git/`, `.deviakit/`, arquivos fora da raiz e não-código.

## `deviakit init`

`deviakit init [--dry-run] [--stack auto|dotnet,ts]` roda passos em ordem; cada passo é idempotente (só escreve se o estado desejado difere) e relata `✓/⚠/✗`. Segunda execução não altera nenhum arquivo (`graphify-out/cache/**` é a exceção documentada). `--dry-run` não escreve nada.

| order | passo | Fase | o que faz |
|---|---|---|---|
| 10 | `stacks` | 4 | detecta dotnet/ts (python só informa) |
| 20 | `plugins` | 4 | habilita `deviakit-<stack>@deviakit` no escopo do projeto |
| 30 | `serena` | 4 | `.serena/project.yml` e entrada `serena` no `.mcp.json` |
| 40 | `graphify` | 4 | `install --project` (CLAUDE.md alterado → original em `.deviakit/state/backups/`; falha → original restaurado), `extract . --code-only`, hooks de commit |
| 45 | `speckit` | 6 | sem `.specify/`, roda o init do Spec Kit 1.4.3 (`specify` ausente → ⚠ com o comando de instalação); sugere `/speckit-constitution` |
| 46 | `docs-ingest` | 6 | só oferta: lista `.docx/.pdf` pesados ainda não ingeridos nas sugestões; nunca converte |
| 47 | `mcp-hygiene` | 6 | grava `deniedMcpServers` (de `mcpHygiene.deny`) no `.claude/settings.json` do projeto, preservando o resto; lista vazia não cria o arquivo |
| 48 | `db-plugin` | 6 | só com `--with-db`: habilita `deviakit-db@deviakit` no `.claude/settings.json` do projeto |
| 50 | `dotdir` | 4 | cria `.deviakit/` sem sobrescrever |
| 60 | `gitignore` | 4 | mantém o bloco `# >>> deviakit` |
| 70 | `index` | 5 | roda o `deviakit index` dos stacks com adapter (fronteiras + grafo mesclado); falha de adapter vira ⚠, nunca derruba o init |
| 80 | `suggest` | 4 | só sugestões de próximos passos |

### Como estender (Fases 5/6)
Crie `cli/src/init/steps/<nome>.mjs` exportando `id` (`[a-z0-9-]+`), `order` (inteiro, use a tabela), `run(ctx)` (devolve `Outcome[]`) e, opcionalmente, `flags = ['with-db']` (flags booleanas; chegam em `ctx.flags.withDb`). Nenhum arquivo do framework muda. Linhas para o `.gitignore`: `ctx.ignore.push('<linha>')` em passo com order < 60. Em `--dry-run` o passo não escreve nem roda comando de escrita.

## `deviakit dossier`

`deviakit dossier [nome] [--list]` cria (se novo) e ativa `.deviakit/dossiers/<slug>.md` com o modelo de 8 seções e grava `.deviakit/active-dossier`. Nomes com `/`, `\` ou `..` são recusados (exit 2). Sem nome mostra o dossiê ativo. O comando `/dk-dossier` e a skill `feature-dossier` usam isso.

## Contratos

- `.deviakit/active-dossier`: uma linha com o slug, `\n` final, escrito só pelo CLI (a statusline da Fase 2 só lê).
- `.deviakit/state/graph-dirty`: H7 escreve, H10 apaga.
- `.deviakit/lessons.md`: formato da Fase 3 (`## AAAA-MM-DD · classe · título`); o H6 só lê as 3 últimas.

## Q8: dossiês versionados ou locais?

Decisão: **locais** por padrão (`dossier.versioned = false`): o dossiê é estado de trabalho de uma pessoa, muda a cada etapa e geraria ruído e conflito no git. Para versionar, ponha `{"dossier":{"versioned":true}}` em `.deviakit/config.json` e rode `deviakit init`: a linha `.deviakit/dossiers/` sai do bloco do `.gitignore`.

## Shim `deviakit`

O plugin core traz `bin/deviakit`, que localiza o CLI em `kitRoot` (gravado em `~/.claude/deviakit/install-state.json` pelo `install`/`sync`) ou em `DEVIAKIT_CLI`. No Bash tool dentro do Claude Code basta `deviakit doctor`. No PowerShell fora do Claude Code o shim não está no PATH: use `node <clone>/cli/bin/deviakit.mjs doctor`.

## Troubleshooting

- **Serena fora do ar ou antiga**: o passo `serena` avisa (`⚠`) e não escreve `.mcp.json`; instale com `deviakit install` (pin em `deviakit.manifest.json`) e rode `deviakit init` de novo.
- **graphify ausente**: o passo avisa e pula; `deviakit install` instala. Fora de repositório git os hooks de commit são pulados.
- **Plugin de adapter ainda inexistente**: `deviakit-dotnet` e `deviakit-ts` aparecem como `ainda não disponível neste kit` até existirem em `plugins/`.
- **`/dk-*` não encontrado**: use `/deviakit-core:dk-doctor`; confira com `deviakit doctor` (checks `project:*`).

## Medição da Fase 4

Pendente (T022, manual): registrar aqui o nº de `Read` nas 10 primeiras tool calls após `/clear`, com e sem dossiê.
