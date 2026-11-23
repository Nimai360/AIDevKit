# Contrato — `.deviakit/state/graph-dirty` (H7 escreve; H10 da Fase 3 consome)

- Presença do arquivo = grafo possivelmente desatualizado desde a última atualização.
- Conteúdo: uma linha ISO-8601 (UTC) da **primeira** edição de código desde a última limpeza, `\n` final.
  H7 não reescreve se o arquivo existe.
- Raiz: `findProjectRoot(start, 8)` (definida na Fase 3, `hooks/lib/graph-refresh.mjs`; re-exportada por
  `dossier.mjs`). H7 e o H10 (Fase 3) usam a mesma função, logo apontam para o mesmo `.deviakit/`.
- Escritor: H7 (`PostToolUse` `Edit|Write|MultiEdit`). Condições: existe `.deviakit/` na raiz do projeto
  (procurada subindo a partir de `payload.cwd`, no máximo 8 níveis), o arquivo editado
  (`tool_input.file_path`) está sob essa raiz, é código (`isCodeFile`) e não está em `.deviakit/`,
  `graphify-out/`, `node_modules/`, `.git/`.
- Quem apaga: H10 (Fase 3), depois de `graphify update .` bem-sucedido. H7 nunca apaga.
- H7 não executa graphify, não lê o grafo e não loga em `allow` (só erros).
