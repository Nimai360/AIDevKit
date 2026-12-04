---
name: spec-driven
description: Use ao iniciar feature nova ou mudança de comportamento. Ponte para o Spec Kit - garante a instalação, segue o fluxo constitution, specify, clarify, plan, tasks, analyze, implement e acrescenta testes de aceite antes da implementação, assumptions-first e impact-analysis.
---

# Spec-driven (ponte para o Spec Kit)

O artefato de spec é o do Spec Kit; esta skill não duplica os comandos dele, só garante o fluxo e acrescenta o que ele não impõe.

## 1. Garantir o Spec Kit
Existe `.specify/` na raiz e `.claude/skills/speckit-*`? Se não, sugira `aidevkit init` (passo 4a roda `specify init` sem tocar nos seus arquivos). Sem o `specify` instalado, `aidevkit doctor` mostra o comando de instalação.

## 2. Fluxo (nomes exatos)
1. `/speckit-constitution`: princípios do projeto. Parta das regras do CLAUDE.md global (tabela em [references/constitution-from-claude-md.md](references/constitution-from-claude-md.md)); não copie o texto pessoal.
2. `/speckit-specify`: o quê e por quê, sem tecnologia.
3. `/speckit-clarify`: fecha as ambiguidades antes de planejar.
4. `/speckit-plan`: arquitetura e decisões.
5. `/speckit-tasks`: tarefas ordenadas com dependências.
6. `/speckit-analyze`: consistência entre spec, plan e tasks. Corrija antes de implementar.
7. `/speckit-implement`: execução das tarefas.

## 3. O que acrescentar ao fluxo
- **Testes de aceite antes da implementação.** A partir dos critérios da spec, escreva os testes de aceite e veja falhar (RED) antes de `/speckit-implement`. Teste escrito depois prova o que o código faz, não o que a spec pediu.
- **`assumptions-first` antes do plan.** Liste e verifique as premissas (APIs, schema, comportamento de dependência) e leve as não verificadas para o plan como risco.
- **`impact-analysis` sobre os símbolos do plan.** Para cada símbolo que o plan altera, veja quem depende dele antes de fechar as tarefas.

## 4. Dossier
Aponte o dossier ativo (skill `feature-dossier`, `/dk-dossier`) para a pasta da feature: `specs/<feature>/`. Decisões e pendências ficam lá, não em chat.

## Não faça
- Pular `clarify`/`analyze` porque "é pequeno": se é pequeno de verdade, não use Spec Kit.
- Inventar nome de comando: se `/speckit-<x>` não existir em `.claude/skills/`, a versão instalada é outra; confira antes.
