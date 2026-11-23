# Contrato — bloco do `.gitignore`

Delimitadores exatos (uma linha cada): `# >>> deviakit` e `# <<< deviakit`.

Conteúdo (ordem fixa; EOL = o do arquivo, `\n` se o arquivo é novo):

```
# >>> deviakit
.deviakit/boundaries.json
.deviakit/testmap.json
.deviakit/graph.merged.json
.deviakit/state/
.deviakit/active-dossier
.deviakit/dossiers/          # só quando config dossier.versioned = false
graphify-out/cache/
.serena/cache/
.serena/project.local.yml
<linhas de ctx.ignore, em ordem de inserção, sem duplicar>
# <<< deviakit
```

Regras:
- Sem o bloco → acrescenta ao fim (linha em branco antes, se o arquivo não termina em linha em branco).
- Com o bloco → substitui só o trecho entre os delimitadores; o resto do arquivo é preservado byte a
  byte (inclusive BOM e EOL).
- Delimitador de abertura sem fechamento → ⚠, não escreve (arquivo malformado por mão humana).
- `dossier.versioned` alterado em `config.json` → próxima execução do `init` troca a linha
  `.deviakit/dossiers/` (adiciona/remove).
- O comentário de rodapé `# só quando…` acima é explicação deste documento; **não** vai para o arquivo.
