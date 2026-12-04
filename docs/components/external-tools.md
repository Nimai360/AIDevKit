# Ferramentas externas (Fase 6)

Ferramentas e servidores MCP que o kit usa sem reescrevê-los. Todas têm versão fixada no `aidevkit.manifest.json` (ferramentas) ou nos `.mcp.json` dos plugins (MCPs). O `aidevkit doctor` mostra uma linha por item.

## Ferramentas de linha de comando

| Ferramenta | Versão fixada | Para que serve | Como instalar | Como o `doctor` checa |
|---|---|---|---|---|
| `specify` (Spec Kit) | 1.4.3 | gera `.specify/` e as skills `speckit-*` | `uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3` | `tool:specify`: `specify --version`; ausente ou velha = `warn` (opcional) |
| `markitdown` | 0.1.9 | converte `.docx`, `.pdf`, `.pptx`, `.xlsx` em Markdown | `uv tool install "markitdown[docx,pdf,pptx,xlsx]==0.1.9"` | `tool:markitdown`: `markitdown --version`; ausente = `warn` |
| `ast-grep` | 0.51.3 | busca e refatoração por padrão de AST | `npm i -g @ast-grep/cli@0.51.3` | `tool:ast-grep`: `ast-grep --version`; ausente = `warn` |

Todas são opcionais: sem elas o kit funciona, e o `doctor` só avisa com o comando de instalação.

## `aidevkit docs-ingest`

```
aidevkit docs-ingest <caminho...> [--out <dir>] [--max-lines <n>] [--dry-run] [--json] [--root <dir>]
```

- Converte cada arquivo (ou, numa pasta, cada arquivo com extensão de `docsIngest.extensions`) em Markdown fatiado por heading, com no máximo `docsIngest.maxLines` linhas (400) por parte.
- Layout: `docs/_ingested/<fonte>/NN-<titulo>.md`, mais `docs/_ingested/INDEX.md` (título, arquivo, resumo) e `docs/_ingested/.ingest.json` (hash da fonte e partes).
- Idempotente: a fonte só é reconvertida quando o SHA-256 dos bytes muda; nada é regravado se o conteúdo for igual. A saída diz `inalterado <fonte>`.
- H4 (`guard-read`): ao tentar `Read` num binário já ingerido, o hook nega e aponta as partes `.md` e o `INDEX.md`.
- O `aidevkit init` só **oferece** a ingestão (passo `docs-ingest`); nunca converte sozinho.
- Exit: `0` ok, `1` erro de execução (MarkItDown ausente, conversão falhou), `2` uso.

## Spec Kit no `init`

O passo `speckit` do `aidevkit init` roda, só quando não existe `.specify/`:

```
specify init --here --force --non-interactive --integration claude --script <ps|sh>
```

Cria `.specify/` e `.claude/skills/speckit-*`. Não toca em `CLAUDE.md`, `.gitignore`, `.mcp.json` nem em `.claude/settings.json` já existentes. A constitution não é gerada pelo `init`: ele sugere rodar `/speckit-constitution`.

## MCPs

| Servidor | Plugin | Pino | Observação |
|---|---|---|---|
| `context7` | `aidevkit-core` | `@upstash/context7-mcp@4.7.3` | documentação de bibliotecas; `CONTEXT7_API_KEY` é opcional |
| `microsoft-learn` | `aidevkit-dotnet` | HTTP `https://learn.microsoft.com/api/mcp` | documentação oficial .NET/Azure |
| `dbhub` | `aidevkit-db` (opt-in) | `@bytebase/dbhub@2.1.0` | schema de banco somente leitura |

- **Duplicidade do context7**: se o plugin oficial `context7@claude-plugins-official` (ou uma entrada `context7` em `~/.claude.json`) estiver habilitado junto com o `aidevkit-core`, o `doctor` avisa em `dup-mcp:context7`. Mantenha só um.
- **`aidevkit-db`**: habilite no projeto com `aidevkit init --with-db`. A DSN vem **só** da variável `AIDEVKIT_DB_DSN` (nunca no repositório). Requer Node >= 22.5 (`plugin-prereq:aidevkit-db`). O `dbhub.toml` do plugin declara `execute_sql` com `readonly = true` e `search_objects`.
- **Use um usuário de banco só com SELECT em catálogo.** O modo `readonly` do DBHub é um guardrail (recusa DML com `READONLY_VIOLATION`), não a garantia: a garantia forte é a permissão do usuário no banco.
- O `doctor` faz o handshake de cada servidor habilitado; `npx` e HTTP têm timeout maior e falha de rede vira `warn`.

## Desligar MCP por projeto

`aidevkit init` grava `deniedMcpServers` (`[{ "serverName": "<nome>" }]`) em `.claude/settings.json` do projeto, a partir de `mcpHygiene.deny` no `.aidevkit/config.json`. Vale para servidor de plugin e para conectores claude.ai. Para desligar todos os conectores claude.ai de uma vez use `disableClaudeAiConnectors: true`.

Por que não `disabledMcpjsonServers`/`enabledMcpjsonServers`: esses só controlam a aprovação de servidores do `.mcp.json` do projeto, não plugins nem conectores.

O default de `mcpHygiene.deny` é `[]`: o kit não nega nada sem você pedir.

## ast-grep

Decisão: CLI via Bash, com receitas verificadas na skill `code-navigation` (`recipes.json`). Não há MCP do ast-grep no core. Reabrir se o `aidevkit metrics` mostrar a IA errando a sintaxe de `ast-grep run` em 20% ou mais das chamadas.

Pegadinha: o pacote npm tem dois binários (`sg` e `ast-grep`). Em comando efêmero use `npx -y -p @ast-grep/cli@0.51.3 ast-grep ...`; em Linux `sg` colide com `sg(1)`, então use sempre `ast-grep`.

## H12 `guard-dotnet-gdrive`

Inerte por padrão. Com `guards.syncedPaths` preenchido, nega `dotnet build` e `dotnet test` dentro de pastas sincronizadas (Google Drive, OneDrive), porque o `bin/obj` gerado ali trava o cliente de sync, e sugere `--artifacts-path` num diretório temporário. As pastas ficam em `guards.syncedPaths` no config **global** da máquina (`~/.claude/aidevkit/config.json`), nunca no config do projeto, porque são específicas de cada computador.
