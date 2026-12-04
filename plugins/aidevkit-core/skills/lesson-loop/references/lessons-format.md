# Formato de `.aidevkit/lessons.md`

```markdown
# Lições do projeto

## 2026-11-23 · premissa-errada · path de entrada sempre absoluto
- causa: assumi path relativo ao cwd; o worker resolve contra a raiz do volume
- aplicada em: teste `tests/Acme.Core.Tests/FileProcessorTests.cs` (PathMustBeAbsolute)
- escopo: projeto
```

Regras:

- Uma entrada = um cabeçalho `## ` seguido de exatamente 3 bullets, nesta ordem: `causa`, `aplicada em`, `escopo`.
- Cabeçalho: `## <AAAA-MM-DD> · <classe> · <título>` com separador ` · ` (U+00B7 com espaços).
  Regex: `^## (\d{4}-\d{2}-\d{2}) · (falta-de-contexto|contrato-mal-entendido|api-errada|premissa-errada|regra-ignorada|requisito-ambíguo) · (.+)$`.
- `classe`: conjunto fechado acima.
- `aplicada em`: `teste <caminho>` | `lint <regra>` | `hook <nome>` | `CLAUDE.md <caminho>` |
  `memória <nome>` | `lessons.md` (quando não havia lugar mais forte).
- `escopo`: `projeto` | `global (PR proposto ao AIDevKit)`.
- Ordem: mais nova no fim (append). "Top 3" = as 3 últimas entradas válidas.
- Linhas fora do formato são ignoradas pelos leitores (não é erro). Comentários HTML `<!-- … -->` (inclusive
  multilinha) são ignorados: entrada dentro de comentário não conta.
- Arquivo ausente: crie com `# Lições do projeto` e uma linha em branco; presente: append no fim, sem reescrever o
  resto (preserva o comentário inicial do `init`).
- Sem dado pessoal, sem segredo, sem trecho de código > 1 linha.
