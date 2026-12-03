# Regras por caminho

O kit instala regras Markdown em `~/.claude/rules/deviakit/` (origem: `home/rules/deviakit/`). Cada regra declara no frontmatter `paths:` com globs; o Claude Code só carrega a regra quando a sessão lê um arquivo que casa com o glob (ex.: `**/*.cs` para o checklist de C#). Assim o `CLAUDE.md` fica enxuto e o detalhe entra sob demanda.

Regras atuais: `csharp-review.md` (`**/*.cs`) e `review-focus.md`.

## Instalação e `~/.claude/rules` como link

`install`/`sync` copiam apenas a subpasta `deviakit/`; arquivos seus em `~/.claude/rules/` (ex.: `personal.md`) nunca são tocados. Se `~/.claude/rules` for um junction (Windows) ou symlink (Linux/macOS), o link é preservado e `deviakit/` é criada dentro da pasta-alvo. A subpasta é gravada com backup, como os demais arquivos do kit.

## Desinstalação

`deviakit uninstall` remove `rules/deviakit` e deixa o restante de `~/.claude/rules/` intacto.
