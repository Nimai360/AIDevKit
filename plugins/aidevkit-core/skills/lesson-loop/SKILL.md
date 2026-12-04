---
name: lesson-loop
description: Use quando o usuário corrigiu a IA ("não é isso", "you broke", "errado", "refaz"), quando o hook mostrar "Correção detectada", ou ao rodar /dk-lesson. Transforma a correção em prevenção permanente, no lugar mais forte possível, e registra a lição em .aidevkit/lessons.md.
---

# Lesson loop

Corrigir o erro uma vez não basta: o objetivo é que ele não volte. Siga os passos na ordem.

## 1. Causa raiz em 1 frase
O que levou ao erro (não o sintoma). Se a causa é desconhecida, colete evidência antes de classificar.

## 2. Classifique (conjunto fechado)
- `falta-de-contexto`: faltou informação que existia no projeto.
- `contrato-mal-entendido`: tipo, nulidade, efeito ou ordem de uma função/API lido errado.
- `api-errada`: método, flag ou versão de biblioteca que não existe ou mudou.
- `premissa-errada`: assumi algo não verificado.
- `regra-ignorada`: a regra existia (CLAUDE.md, convenção) e não foi seguida.
- `requisito-ambíguo`: o pedido admitia mais de uma leitura.

## 3. Escolha o lugar mais forte possível
Ordem de força: teste > regra de lint/arquitetura > hook > CLAUDE.md do módulo > memória Serena > `.aidevkit/lessons.md`.
Use o mais forte que realmente impede a reincidência. Tabela com exemplos: `references/strongest-place.md`.
Quando o lugar é teste: escreva o teste que falha ANTES do fix, veja falhar, corrija, veja passar.

## 4. Aplique
Faça a mudança no lugar escolhido (teste, regra, hook, CLAUDE.md, memória). Sem lugar mais forte, o próprio `lessons.md` é o lugar.

## 5. Registre em `.aidevkit/lessons.md`
- Arquivo ausente: crie com `# Lições do projeto` e uma linha em branco.
- Arquivo presente: acrescente no FIM, sem reescrever o resto (preserva o comentário inicial criado por `aidevkit init`).
- Uma entrada = cabeçalho + 3 bullets (`causa`, `aplicada em`, `escopo`). Formato exato: `references/lessons-format.md`.
- Sem dado pessoal, sem segredo, sem trecho de código com mais de 1 linha.

## Lição global
Se a lição vale para qualquer projeto (não só este), NÃO aplique sozinho: proponha um PR ao AIDevKit e registre `escopo: global (PR proposto ao AIDevKit)`.

## Opcional: grafo
Se existir `graphify-out/`, grave a correção para consultas futuras:
`graphify save-result --question "<causa>" --outcome corrected --correction "<lição>" --nodes <nós>`
