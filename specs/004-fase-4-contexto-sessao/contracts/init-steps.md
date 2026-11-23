# Contrato — passos do `deviakit init`

## Descoberta

`loadSteps(dir = <cli/src/init/steps>) → Step[]` em `cli/src/init/registry.mjs`: importa cada
`*.mjs` do diretório (ordem alfabética), exige `id` (string `^[a-z0-9-]+$`), `order` (inteiro) e `run`
(função); ordena por `order`, desempate por `id`. `id` duplicado, export faltando ou erro de import →
`Error` pt-BR citando o arquivo (o `init` aborta antes de escrever).

## Tabela de ordens

| order | id | Fase | Origem na spec de design §8 |
|---|---|---|---|
| 10 | `stacks` | 4 | passo 1 |
| 20 | `plugins` | 4 | passo 2 |
| 30 | `serena` | 4 | passo 3 |
| 40 | `graphify` | 4 | passo 4 |
| 45 | `speckit` | **6** | passo 4a |
| 46 | `docs-ingest` | **6** | passo 4b (só oferta; nunca converte) |
| 47 | `mcp-hygiene` | **6** | passo 4c (`deniedMcpServers` no `.claude/settings.json`) |
| 48 | `db-plugin` | **6** | passo 4d (opt-in `--with-db`) |
| 50 | `dotdir` | 4 | passo 5 |
| 60 | `gitignore` | 4 | passo 6 (**sempre depois** de quem contribui com `ctx.ignore`) |
| 70 | `index` | **5** | passo 7 |
| 80 | `suggest` | 4 | passo 8 |

Passos de outras fases que gerem arquivos a ignorar chamam `ctx.ignore.push('<linha>')`; o passo
`gitignore` (60) os inclui, em ordem de inserção, depois das linhas fixas. Passo com `order > 60`
que precise ignorar algo deve preferir adicionar a linha fixa em `gitignore-block.md` (edição de 1
arquivo, coberta por teste), porque o bloco já foi escrito.

## Flags declarados por passo

Um passo pode exportar `flags = ['with-db']` (lista de nomes de flags **booleanas** sem o `--`). `loadSteps`
os coleta; o parser do `init` aceita `--<nome>` para cada um e expõe em `ctx.flags` em camelCase
(`ctx.flags.withDb === true`; ausente = `false`). Flag que nenhum passo declarou continua exit 2
(`uso: deviakit init`). Assim as Fases 5/6 acrescentam flags **sem editar** `init.mjs`.

## `run(ctx) → Outcome[]` (ou um único Outcome)

- Idempotente: compara estado desejado × atual; só escreve se diferir. Em `ctx.flags.dryRun` MUST NOT
  escrever nem rodar comando de escrita (comandos read-only permitidos); devolve o que faria com
  `level: 'warn'` e `detail: 'dry-run'`.
- Ferramenta ausente → `warn` + correção; erro de execução → `fail`.
- Pode lançar: o framework captura, reporta `fail` com `id` do passo e segue.
- Nunca imprime direto: devolve Outcomes (o framework formata via `makeReporter`).

## Framework (`runInit(ctx)`)

Cria `ctx`, executa os passos em ordem, repassa cada `Outcome` ao reporter (`ok|warn|fail`), imprime
`✓ init concluído — N falha(s)` e retorna o exit code (1 se alguma falha, exceto `--dry-run`).
