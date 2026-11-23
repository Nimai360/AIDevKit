# Contrato: tabela de rastreio e inventário

## `cli/test/fixtures/claude-md/original-rules.json`

Array de `{ "id": string, "section": string, "summary": string }`. Gerado uma vez a partir de
`git show bc14603:home/CLAUDE.md` (regra de unidade em `research.md` D10). Ids estáveis `<secao>-<n>`,
seção em slug: `verif`, `gdrive`, `diag`, `codex`, `contrato`, `gemini`, `comm`, `ctx`, `serena`, `graphify`,
`rtk`, `eng`, `arch`, `config`, `secrets`, `integr`, `security`, `perf`, `ui`, `seo`, `delivery`, `imports`
(a linha `@RTK.md`). `summary` <= 100 caracteres, parafraseado.

## `docs/components/claude-md-migration.md`

Contém uma tabela Markdown com cabeçalho EXATO:

`| id | status | destino | âncora | nota |`

- `status` ∈ `kept | skill | hook | rtkmd | style | dropped`.
- `destino`: caminho relativo à raiz do repo (`home/CLAUDE.md`, `plugins/deviakit-core/skills/<nome>/SKILL.md`,
  `plugins/deviakit-core/hooks/hooks.json`, `home/RTK.md`, `home/output-styles/terse.md`).
- `âncora`: string literal (sem `|`), <= 60 chars, que MUST aparecer no arquivo `destino`. Vazia só se `dropped`.
- `nota`: obrigatória e não vazia se `dropped` (motivo); opcional nos demais.
- Uma linha por id do inventário; ids fora do inventário são erro (evita lixo).
- Seções adicionais obrigatórias no mesmo arquivo (texto livre): `## Novas regras (sem origem no original)`
  (premissas-primeiro, etc., para o teste de orçamento não confundir) e `## Conteúdo pessoal: onde vai`
  (procedimento de `~/.claude/rules/personal.md`, `research.md` D6).

## Regras do teste `cli/test/claude-md-migration.test.mjs`

1. Parseia o markdown real (mesma função usada pelo teste; sem reimplementação do formato em outro lugar).
2. Para cada id do inventário: exatamente 1 linha; `status` válido; `destino` existe; se `status !== dropped`,
   `âncora` não vazia e `destino` a contém (comparação após normalizar CRLF e espaços repetidos).
3. `dropped` só com `nota` não vazia.
4. `home/CLAUDE.md` não contém `/\b[A-Z]:[\\/]/` (caminho de unidade) nem `.cmd`/`.ps1` de launcher; termos de conta/máquina
   ficam só no denylist local opcional (`~/.claude/deviakit/denylist.txt`, fora do repo), aplicado como em `skills.test.mjs`.
5. Se a tabela de roteamento existe em `home/CLAUDE.md` (linhas `| ... | ... |` sob o cabeçalho `Pergunta | Ferramenta`),
   ela tem entre 3 e 6 linhas de dados.
