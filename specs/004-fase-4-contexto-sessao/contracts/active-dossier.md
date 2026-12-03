# Contrato — `.deviakit/active-dossier` (consumido pela statusline da Fase 2)

- Arquivo de texto UTF-8, **uma linha** com o slug do dossiê ativo, terminada em `\n`, sem BOM.
  Exemplo: `fase-4-sessao\n`.
- Compatível com o contrato da Fase 2 (`specs/002-fase-2-claude-md-estilo-statusline/contracts/statusline.md`):
  a statusline lê trim da 1ª linha e corta em 40 caracteres; slugs mais longos (até 64) aparecem truncados lá.
- Ausente ou vazio = nenhum dossiê ativo. A statusline mostra `dossiê: <slug>` só quando há slug.
- O slug obedece `^[a-z0-9][a-z0-9._-]{0,63}$`; o arquivo correspondente é
  `.deviakit/dossiers/<slug>.md`. Consumidor que só exibe o slug NÃO precisa validar a existência do
  arquivo (a statusline roda em < 150 ms; um `readFileSync` basta).
- Quem escreve: `deviakit dossier` (T017), nunca a statusline nem hooks. Escrita atômica
  (`writeAtomic`).
- Sempre ignorado pelo git (bloco do `.gitignore`).
- Leitura de produção para H6/doctor: `readActiveDossier(root)` em
  `plugins/deviakit-core/hooks/lib/dossier.mjs` (valida slug e existência do arquivo).
