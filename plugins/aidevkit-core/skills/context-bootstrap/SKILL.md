---
name: context-bootstrap
description: Use quando o usuário pedir "preparar projeto para IA" ou na 1ª sessão em um projeto sem .aidevkit/. Mapeia módulos com o grafo (graphify) e a Serena, gera CLAUDE.md por módulo e memórias de fluxo (flow-*), sem inventar o que não tem evidência.
---

# Context bootstrap

Prepara um projeto para a IA trabalhar com pouco contexto: um `CLAUDE.md` curto por módulo e memórias Serena dos fluxos ponta a ponta. Nada é gravado antes de o usuário aprovar o plano.

## 1. Pré-requisitos
- Rode `aidevkit doctor`. Se `project:init` estiver `warn`, rode `aidevkit init` (ou peça ao usuário) e releia o doctor.
- Confirme `graphify-out/graph.json`. Sem ele: `graphify extract . --code-only`.
- Serena indisponível: pare e avise o usuário; não substitua por busca textual.

## 2. Descobrir módulos
- Leia `graphify-out/GRAPH_REPORT.md` (communities e god nodes). Se faltar: `graphify cluster-only .`.
- Se existir `.aidevkit/boundaries.json`, use-o como fronteira declarada; ele vence a heurística.
- Use a Serena (`get_symbols_overview`, `find_symbol`) para confirmar pontos de entrada de cada módulo. Não leia arquivos inteiros para achar símbolos.
- Proponha a lista de módulos (nome, pasta, motivo) e **mostre o plano e os módulos ao usuário antes de gravar** qualquer arquivo.

## 3. CLAUDE.md por módulo
Após aprovação, gere um `CLAUDE.md` por módulo (≤ 40 linhas) na pasta do módulo, usando o modelo em `references/module-claude-md.md`. Cobre: responsabilidade, entry points, dependências, invariantes, "não mexer" e comandos de teste.
- Invariante, regra ou comando sem evidência no código/grafo vai marcado `(a confirmar)`. Não invente.
- Não duplique o que já está no `CLAUDE.md` da raiz.

## 4. Memórias de fluxo
Para cada fluxo principal, grave uma memória Serena `flow-<nome>` com a cadeia de símbolos ponta a ponta. Monte a cadeia com `find_symbol` e `find_referencing_symbols`, e confirme a ligação com `graphify path "A" "B"` (distinguindo `[EXTRACTED]` de `[INFERRED]`). Ligações por injeção de dependência não aparecem no grafo: confirme na Serena.

## 5. Fechamento
- Liste os arquivos criados e os itens `(a confirmar)` para o usuário revisar.
- Sugira `/dk-dossier <feature>` para começar o trabalho com estado vivo.
