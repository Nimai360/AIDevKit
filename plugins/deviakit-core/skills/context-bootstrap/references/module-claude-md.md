# Modelo: CLAUDE.md de módulo

Copie para `<pasta-do-módulo>/CLAUDE.md`, preencha e mantenha em no máximo 40 linhas. Marque `(a confirmar)` em tudo que não tiver evidência.

```markdown
# <Nome do módulo>

## Responsabilidade
<1-2 linhas: o que o módulo faz e o que não faz>

## Entry points
- `<Símbolo ou arquivo>`: <papel>

## Dependências
- Usa: <módulos/serviços>
- Usado por: <módulos>

## Invariantes
- <regra que não pode quebrar> (a confirmar)

## Não mexer
- <arquivo, contrato ou área sensível e por quê>

## Comandos de teste
- `<comando>`: <o que cobre>
```

Regras: só fatos verificados no código, no grafo ou na Serena; nada de texto genérico; links para arquivos em vez de cópia de trechos.
