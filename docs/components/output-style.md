# Output style terse

Estilo de saída que reduz prosa: bullets e diffs, sem resumo repetido, com explicação só para risco, bloqueio, tradeoff ou decisão não óbvia.

- Arquivo: `home/output-styles/terse.md`, instalado em `~/.claude/output-styles/terse.md`.
- Por que em `home/` e não no plugin (D1): o nome com que um estilo de plugin é referenciado em `outputStyle` não está documentado, `force-for-plugin` sobrepõe a escolha do usuário, o instalador já copia `home/` e o uninstall restaura byte a byte.
- `outputStyle` é case-sensitive: use `"terse"`. Valor sem correspondência cai no estilo padrão em silêncio.
- `keep-coding-instructions: true` preserva as instruções de código do prompt de sistema.
- Trocar de estilo no meio da sessão invalida o cache de prompt da primeira mensagem seguinte; o install grava antes das sessões.
- O merge de settings só aplica `outputStyle` se ausente ou já do kit; um valor seu é preservado e o install avisa.
- Voltar ao estilo padrão: `/output-style Default` ou remova `outputStyle` do `settings.json`.
