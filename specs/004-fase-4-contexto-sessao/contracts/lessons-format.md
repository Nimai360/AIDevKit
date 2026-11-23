# Contrato — `.deviakit/lessons.md` (consumo pelo H6)

Dono do formato: **Fase 3** — `specs/003-fase-3-feedback-licao/contracts/lessons-format.md` (escrito pela
skill `lesson-loop`). A Fase 4 só o **consome** (H6) e cria o arquivo com o cabeçalho no `init`.

Resumo do que H6 depende (ver o contrato da Fase 3 para o texto completo):

```markdown
# Lições do projeto

## 2026-11-23 · premissa-errada · path de entrada sempre absoluto
- causa: …
- aplicada em: teste `…`
- escopo: projeto
```

- Entrada válida = linha `^## (\d{4}-\d{2}-\d{2}) · (<classe>) · (.+)$` (separador ` · `, U+00B7), classe do
  conjunto fechado de §7.3 S4 (inclui `requisito-ambíguo`, com acento).
- Parser: **não há regex própria**. `parseLessons` (em `session-brief.mjs`) é só
  `parseLessonEntries(text).slice(-n).map(formatLesson)`, importando `hooks/lib/lessons.mjs` (Fase 3 T022, que
  trata comentários HTML, BOM/CRLF e as 6 classes).
- `parseLessons(text, n = 3) → string[]`: as `n` últimas entradas válidas (mais nova no fim), cada uma
  renderizada como `AAAA-MM-DD classe — título` truncada em 160 caracteres. Bullets, cabeçalhos fora do padrão e
  comentários HTML são ignorados; arquivo ilegível → `[]`. Entrada dentro de comentário `<!-- … -->` não conta.
- Arquivo criado pelo `init` (T013): `# Lições do projeto\n\n` + comentário HTML curto apontando para a skill
  `lesson-loop`. Nenhuma entrada de exemplo fora de comentário.
- Se a Fase 3 mudar o formato, só `lib/lessons.mjs` (Fase 3) muda; `parseLessons` não.
