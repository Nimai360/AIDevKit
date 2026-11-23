# Contrato — MCPs desta fase

Conteúdo **exato** esperado (os testes comparam com `deepEqual`). Versões verificadas em `research.md`.

## `plugins/deviakit-core/.mcp.json` (acrescenta `context7`; `llm-bridge` não muda)

```json
{
  "mcpServers": {
    "llm-bridge": { "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/mcp-servers/llm-bridge/server.mjs"], "env": { "GEMINI_API_KEY": "${GEMINI_API_KEY}" } },
    "context7": { "command": "npx", "args": ["-y", "@upstash/context7-mcp@4.7.3"], "env": { "CONTEXT7_API_KEY": "${CONTEXT7_API_KEY:-}" } }
  }
}
```

## `plugins/deviakit-dotnet/.mcp.json`

```json
{ "mcpServers": { "microsoft-learn": { "type": "http", "url": "https://learn.microsoft.com/api/mcp" } } }
```

## `plugins/deviakit-db/.mcp.json`

```json
{
  "mcpServers": {
    "dbhub": {
      "command": "npx",
      "args": ["-y", "@bytebase/dbhub@2.1.0", "--config", "${CLAUDE_PLUGIN_ROOT}/dbhub.toml"],
      "env": { "DEVIAKIT_DB_DSN": "${DEVIAKIT_DB_DSN}" }
    }
  }
}
```

## `plugins/deviakit-db/dbhub.toml`

```toml
# Somente leitura de schema. A DSN vem do ambiente; nunca escreva a DSN aqui.
# Garantia forte = usuario de banco so com SELECT em catalogo (o modo readonly e guardrail).
[[sources]]
id = "main"
dsn = "${DEVIAKIT_DB_DSN}"

[[tools]]
name = "execute_sql"
source = "main"
readonly = true

[[tools]]
name = "search_objects"
source = "main"
```

## `plugins/deviakit-db/.claude-plugin/plugin.json`

```json
{ "name": "deviakit-db", "version": "0.1.0", "description": "Schema de banco somente leitura via MCP (DBHub). Opt-in por projeto.",
  "author": { "name": "DevIAKit contributors" }, "license": "MIT" }
```

Entrada em `.claude-plugin/marketplace.json`: `{ "name": "deviakit-db", "source": "./plugins/deviakit-db", "description": "Schema de banco somente leitura (opt-in)." }`.

## Invariantes (testes estáticos em `cli/test/mcp-config.test.mjs`)

1. Todo `.mcp.json` de `plugins/*/` é JSON válido com `mcpServers` objeto.
2. Entrada com `url` tem `type` em `http|sse|ws`; entrada sem `url` tem `command`.
3. Todo `args` com pacote npm (`npx`) tem versão exata `@x.y.z` (regex `@\d+\.\d+\.\d+$`) e `-y` antes do pacote.
4. Nenhum valor de `env` é literal: só `${VAR}` ou `${VAR:-default}` (default vazio ou não secreto).
5. Nenhuma string casa `sk-`, `postgres://`, `mysql://`, `Bearer ` (segredo/DSN literal).
6. `dbhub.toml`: toda ferramenta `execute_sql` tem `readonly = true`; a `dsn` é exatamente `${DEVIAKIT_DB_DSN}`; não existe `explain_sql`/`health_check` nem `[[tools]]` com `statement` (custom tool).

## Contrato de protocolo usado nos testes (DBHub stdio)

JSON-RPC por linha: `initialize` (id 1) → `notifications/initialized` → `tools/list` (id 2) → `tools/call` (id ≥ 3).
Erro de leitura-somente: resultado com `isError: true` e `content[0].text` contendo `"code": "READONLY_VIOLATION"`.
