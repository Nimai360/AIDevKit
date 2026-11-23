# Data model — Fase 6

## `docs/_ingested/.ingest.json` (IngestState)

Escrito por `deviakit docs-ingest`; lido pelo H4 (`guard-read`). Caminhos com `/`, relativos à raiz do projeto.

```json
{
  "version": 1,
  "sources": {
    "docs/Acme-Requisitos.docx": {
      "sha256": "<64 hex>",
      "size": 18432,
      "convertedAt": "2026-11-23T12:00:00.000Z",
      "slug": "acme-requisitos",
      "parts": [
        { "file": "docs/_ingested/acme-requisitos/01-visao-geral.md", "title": "Visão geral", "lines": 12 },
        { "file": "docs/_ingested/acme-requisitos/02-requisitos.md", "title": "Requisitos", "lines": 40 }
      ]
    }
  }
}
```

Regras:
- `convertedAt` só muda quando `sha256` muda (idempotência byte a byte).
- Chaves de `sources` ordenadas; `parts` na ordem do documento.
- Fonte removida do disco: a entrada fica até `--prune` (não implementado: YAGNI); H4 só consulta pela fonte pedida.

## Parte ingerida (`NN-<slug>.md`)

```
<!-- deviakit:ingested
fonte: docs/Acme-Requisitos.docx
sha256: <64 hex>
convertido-em: 2026-11-23T12:00:00.000Z
parte: 2/3
-->

# Requisitos
...
```

## `docs/_ingested/INDEX.md`

```
# Documentos ingeridos

| Título | Arquivo | Resumo |
|---|---|---|
| Visão geral | acme-requisitos/01-visao-geral.md | Texto da visão. |
```

Uma linha por parte, ordem: fonte (alfabética) → ordem do documento. Células sem `|` nem quebra de linha.

## Config (aditivo em `DEFAULTS` e no schema)

```json
{
  "docsIngest": {
    "outDir": "docs/_ingested",
    "maxLines": 400,
    "extensions": [".docx", ".pdf", ".pptx", ".xlsx"]
  },
  "mcpHygiene": { "deny": [] }
}
```

- `docsIngest.maxLines` inteiro ≥ 20; `extensions` array de strings começando com `.`.
- `mcpHygiene.deny` array de strings (nome do servidor como o Claude Code o exibe; ex.: `plugin:deviakit-db:dbhub`, `claude.ai Claude Docs`).
- `guards.syncedPaths` (H12) **já existe**; nada novo.

## Manifest (aditivo; `specify` 1.4.3 é da Fase 2 T014)

```json
{ "name": "markitdown", "check": "markitdown --version", "pin": "0.1.9", "optional": true,
  "install": { "any": "uv tool install \"markitdown[docx,pdf,pptx,xlsx]==0.1.9\"" } },
{ "name": "ast-grep", "check": "ast-grep --version", "pin": "0.51.3", "optional": true,
  "install": { "any": "npm i -g @ast-grep/cli@0.51.3" } }
```

`envVars` ganha `{ "name": "CONTEXT7_API_KEY", "usedBy": "context7", "required": false }` e
`{ "name": "DEVIAKIT_DB_DSN", "usedBy": "deviakit-db", "required": false, "onlyWhenPlugin": "deviakit-db@deviakit" }`.

## Resultado das bibliotecas dos passos do init (T008–T010; os passos de T011 o convertem em `Outcome`)

```
{ id: 'spec-kit' | 'docs-offer' | 'mcp-hygiene' | 'db-plugin',
  status: 'installed' | 'present' | 'skipped' | 'dry-run' | 'changed' | 'unchanged' | 'offer',
  message: string (pt-BR), nextStep?: 'constitution', files?: string[] }
```

## `.mcp.json` e `dbhub.toml`

Ver `contracts/mcp-servers.md`.
