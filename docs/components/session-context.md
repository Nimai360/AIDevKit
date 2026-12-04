# Contexto de sessão (Fase 4)

Faz a IA começar cada sessão sabendo onde o trabalho parou: um resumo curto injetado no `SessionStart` (H6), um marcador de grafo desatualizado (H7), o dossiê da feature e o `aidevkit init`, que prepara o projeto.

## H6 session-brief

`SessionStart` (`startup|resume|clear|compact|fork`). Injeta como contexto só **fatos** (nunca instruções): branch e HEAD, dossiê ativo (até 3 linhas de `Spec`, `Tarefa atual`, `Próximo passo`, `Pendências`), idade do grafo (`(desatualizado)` se for mais antigo que o HEAD), 3 últimas lições de `.aidevkit/lessons.md`, `git status` e `git diff --stat`. Limites: `sessionBrief.maxLines` (40) e 9.000 caracteres; ao cortar, remove diff, status, lições e grafo, nessa ordem, e a última linha vira `… (+N linhas omitidas)`. No `compact` o dossiê entra inteiro (limite `sessionBrief.compactDossierMaxLines`, 120) e status/diff não entram. Fail-open: git ou arquivo ausente só omite o bloco. Desligar: `sessionBrief.enabled = false` em `.aidevkit/config.json`.

Aviso de atualização (só no `startup`): compara `kitVersion` do `install-state.json` com o `latest` de `<config>/aidevkit/update-check.json` e, se houver tag maior, acrescenta `atualização: vX.Y.Z disponível (instalada A.B.C) — \`aidevkit update\``. Com o cache mais velho que `updateCheck.intervalHours` (24), grava `attemptAt` e dispara destacado `hooks/update-check-worker.mjs`, que roda `git ls-remote --tags --refs origin` no clone do kit (timeout 15 s) e grava `checkedAt`/`latest`; o aviso aparece da sessão seguinte em diante. Sem rede o último `latest` é mantido e a próxima tentativa espera o intervalo. Desligar: `updateCheck.enabled = false`.

## H7 graph-refresh

`PostToolUse` `Edit|Write|MultiEdit`. Ao editar um arquivo de código dentro de um projeto com `.aidevkit/`, grava `.aidevkit/state/graph-dirty` (1 linha ISO-8601 UTC, só na primeira edição). Não roda graphify; o H10 (Fase 3) consome o marcador e faz `graphify update .` em segundo plano. Ignora `node_modules/`, `graphify-out/`, `.git/`, `.aidevkit/`, arquivos fora da raiz e não-código.

## `aidevkit init`

`aidevkit init [--dry-run] [--stack auto|dotnet,ts]` roda passos em ordem; cada passo é idempotente (só escreve se o estado desejado difere) e relata `✓/⚠/✗`. Segunda execução não altera nenhum arquivo (`graphify-out/cache/**` é a exceção documentada). `--dry-run` não escreve nada.

| order | passo | Fase | o que faz |
|---|---|---|---|
| 10 | `stacks` | 4 | detecta dotnet/ts (python só informa) |
| 20 | `plugins` | 4 | habilita `aidevkit-<stack>@aidevkit` no escopo do projeto |
| 30 | `serena` | 4 | `.serena/project.yml` e entrada `serena` no `.mcp.json` |
| 40 | `graphify` | 4 | `install --project` (CLAUDE.md alterado → original em `.aidevkit/state/backups/`; falha → original restaurado), `extract . --code-only`, hooks de commit |
| 45 | `speckit` | 6 | sem `.specify/`, roda o init do Spec Kit 1.4.3 (`specify` ausente → ⚠ com o comando de instalação); sugere `/speckit-constitution` |
| 46 | `docs-ingest` | 6 | só oferta: lista `.docx/.pdf` pesados ainda não ingeridos nas sugestões; nunca converte |
| 47 | `mcp-hygiene` | 6 | grava `deniedMcpServers` (de `mcpHygiene.deny`) no `.claude/settings.json` do projeto, preservando o resto; lista vazia não cria o arquivo |
| 48 | `db-plugin` | 6 | só com `--with-db`: habilita `aidevkit-db@aidevkit` no `.claude/settings.json` do projeto |
| 50 | `dotdir` | 4 | cria `.aidevkit/` sem sobrescrever |
| 60 | `gitignore` | 4 | mantém o bloco `# >>> aidevkit` |
| 70 | `index` | 5 | roda o `aidevkit index` dos stacks com adapter (fronteiras + grafo mesclado); falha de adapter vira ⚠, nunca derruba o init |
| 80 | `suggest` | 4 | só sugestões de próximos passos |

### Como estender (Fases 5/6)
Crie `cli/src/init/steps/<nome>.mjs` exportando `id` (`[a-z0-9-]+`), `order` (inteiro, use a tabela), `run(ctx)` (devolve `Outcome[]`) e, opcionalmente, `flags = ['with-db']` (flags booleanas; chegam em `ctx.flags.withDb`). Nenhum arquivo do framework muda. Linhas para o `.gitignore`: `ctx.ignore.push('<linha>')` em passo com order < 60. Em `--dry-run` o passo não escreve nem roda comando de escrita.

## `aidevkit dossier`

`aidevkit dossier [nome] [--list]` cria (se novo) e ativa `.aidevkit/dossiers/<slug>.md` com o modelo de 8 seções e grava `.aidevkit/active-dossier`. Nomes com `/`, `\` ou `..` são recusados (exit 2). Sem nome mostra o dossiê ativo. O comando `/dk-dossier` e a skill `feature-dossier` usam isso.

## Contratos

- `.aidevkit/active-dossier`: uma linha com o slug, `\n` final, escrito só pelo CLI (a statusline da Fase 2 só lê).
- `.aidevkit/state/graph-dirty`: H7 escreve, H10 apaga.
- `.aidevkit/lessons.md`: formato da Fase 3 (`## AAAA-MM-DD · classe · título`); o H6 só lê as 3 últimas.

## Q8: dossiês versionados ou locais?

Decisão: **locais** por padrão (`dossier.versioned = false`): o dossiê é estado de trabalho de uma pessoa, muda a cada etapa e geraria ruído e conflito no git. Para versionar, ponha `{"dossier":{"versioned":true}}` em `.aidevkit/config.json` e rode `aidevkit init`: a linha `.aidevkit/dossiers/` sai do bloco do `.gitignore`.

## Shim `aidevkit`

O plugin core traz `bin/aidevkit`, que localiza o CLI em `kitRoot` (gravado em `~/.claude/aidevkit/install-state.json` pelo `install`/`sync`) ou em `AIDEVKIT_CLI`. No Bash tool dentro do Claude Code basta `aidevkit doctor`. No PowerShell fora do Claude Code o shim não está no PATH: use `node <clone>/cli/bin/aidevkit.mjs doctor`.

## Troubleshooting

- **Serena fora do ar ou antiga**: o passo `serena` avisa (`⚠`) e não escreve `.mcp.json`; instale com `aidevkit install` (pin em `aidevkit.manifest.json`) e rode `aidevkit init` de novo.
- **graphify ausente**: o passo avisa e pula; `aidevkit install` instala. Fora de repositório git os hooks de commit são pulados.
- **Plugin de stack ausente**: um stack sem `plugins/aidevkit-<stack>` no kit aparece como `ainda não disponível neste kit` (stacks atuais: dotnet, ts, python, go, rust, java, php, ruby).
- **`/dk-*` não encontrado**: use `/aidevkit-core:dk-doctor`; confira com `aidevkit doctor` (checks `project:*`).

## Medição da Fase 4

Pendente (T022, manual): registrar aqui o nº de `Read` nas 10 primeiras tool calls após `/clear`, com e sem dossiê.
