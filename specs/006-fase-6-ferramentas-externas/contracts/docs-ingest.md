# Contrato — `deviakit docs-ingest`

```
deviakit docs-ingest <caminho...> [--out <dir>] [--max-lines <n>] [--dry-run] [--json] [--root <dir>]
```

- `<caminho>`: arquivo ou pasta (pasta = recursivo, só extensões de `docsIngest.extensions`, ignora `node_modules`, `.git`, `bin`, `obj` e `outDir`).
- `--root`: raiz do projeto (default `process.cwd()`); caminhos em `.ingest.json` são relativos a ela.
- `--out`: default `docsIngest.outDir`; `--max-lines`: default `docsIngest.maxLines`.
- Config lida com `loadConfig({cwd: root, home})` (precedência normal).
- Exit: `0` ok (inclui "tudo inalterado"), `1` erro de execução (markitdown ausente, conversão falhou, arquivo inexistente), `2` uso.
- Saída (pt-BR), uma linha por fonte: `convertido <fonte> → <n> partes` | `inalterado <fonte>` | `erro <fonte>: <motivo>`. `--json`: `{ "results": [{ "source", "status": "converted|unchanged|error", "parts": n, "error"? }], "ok": bool }`.
- Conversão: `runner.run('markitdown', [<arquivo absoluto>], { timeoutMs: 300000 })`; stdout = Markdown. `notFound` → mensagem `markitdown não encontrado → uv tool install "markitdown[docx,pdf,pptx,xlsx]==0.1.9"`.
- Escrita: só arquivos cujo conteúdo muda (comparar bytes); partes órfãs de uma fonte reconvertida são removidas; `INDEX.md` e `.ingest.json` regravados só se mudarem.
- `--dry-run`: não escreve nada; mostra o que faria.

## API (módulos)

| Módulo | Export | Assinatura |
|---|---|---|
| `cli/src/docs-ingest/split.mjs` | `slugify(s)`, `splitMarkdown(md, {maxLines})`, `summarize(lines)` | `splitMarkdown → [{ title, body, lines }]` (corpo sem cabeçalho de origem) |
| `cli/src/docs-ingest/ingest.mjs` | `ingestSources({ root, files, runner, config, now, dryRun })` | `→ { results[], changedFiles[] }` |
| `cli/src/docs-ingest.mjs` | `main(argv, io)` | `→ exit code` (padrão dos demais comandos: `io.out/err/runner/kitRoot/cwd`) |
| `plugins/deviakit-core/hooks/lib/ingested.mjs` | `findIngested({ root, file })` | `→ { parts: [{file,title}], indexFile, stale } \| null` (nunca lança) |
