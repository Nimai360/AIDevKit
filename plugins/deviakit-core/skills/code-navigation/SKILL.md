---
name: code-navigation
description: Use ao buscar símbolo, referência, implementação ou caminho entre pontos do código, e ao instalar o Graphify num projeto. Define a regra Serena-primeiro, a tabela de roteamento Serena/Graphify e como tratar injeção de dependência.
---

# Navegação de código: Serena e Graphify

## Regra

- PROIBIDO usar grep, Read ou Glob para achar SÍMBOLO em arquivo de código
  (`.cs`, `.ts`, `.tsx`, `.js`, `.py`, ...) sem autorização explícita do usuário.
  Símbolo = classe, método, interface, referência, definição, dependência.
  Use `find_symbol`, `get_symbols_overview`, `find_referencing_symbols`.
- Serena fora do ar: PARE e peça autorização. Diga que ela está fora, o que precisa achar,
  e espere. Não caia no grep automaticamente.
- Não vale para o que a Serena não indexa; ali grep/Read são a ferramenta certa e dispensam
  autorização: `Dockerfile`, `.dockerignore`, `*.yaml`, `*.csproj`, `appsettings*.json`,
  `package.json`, locales, logs, saída de comando e texto literal que não é símbolo
  (ex.: uma mensagem de erro).
- Reindexe depois de criar, mover ou renomear arquivos.

Por quê: o ponto não é preferir a Serena, é não ter a opção de não usar. O caminho curto
(grep) vem antes de lembrar da regra, e ler arquivo inteiro para achar três linhas custa
caro e em silêncio. A Serena devolve o símbolo com localização.

## Roteamento

| Pergunta | Ferramenta |
|---|---|
| onde está X; quem chama / referencia X; interface para implementação | Serena `find_symbol`, `find_referencing_symbols`, `find_implementations` |
| como A chega até B; visão ampla de arquitetura | `graphify path "A" "B"`; `graphify-out/GRAPH_REPORT.md` |
| como A chega em B atravessando HTTP/fila/DI | `deviakit flow <origem> <destino>` (exige `deviakit index`; `/dk-flow`) |
| varredura ampla em muitos arquivos | subagente Explore |

Com o índice (`deviakit index`), `deviakit route|impl|impact` respondem rota, implementação e impacto. DI com 0 ou várias implementações segue sendo Serena `find_implementations`.

- `graphify path` devolve a cadeia com `[EXTRACTED]` (explícito no código) ou `[INFERRED]`
  (deduzido). Uma chamada responde o que várias de `find_referencing_symbols` responderiam.
- `graphify query` (linguagem natural) decepcionou na medição: uma pergunta sobre
  concorrência trouxe 15 chaves de `tsconfig.json` como nós relevantes e truncou 96 de 158
  nós por orçamento. Se usar, restrinja com `--budget` ou `context_filter=['call']`.
- Depois de mudar código: `graphify update .` (AST local, sem custo de API).

## Injeção de dependência

O AST não enxerga o contêiner, mas o Graphify resolve o caso simples:

- Interface com UMA implementação: `graphify path` atravessa via aresta
  `dispatches_to [INFERRED]`.
- Zero ou várias implementações, registro explícito (Scrutor), lifetime, `AddHostedService`
  e factories: o grafo não decide. Use Serena `find_implementations`.

## Projeto novo

```bash
cd <projeto>
graphify install --project    # CLAUDE.md do projeto + hooks PreToolUse
graphify . --code-only        # --code-only evita exigir chave de LLM para docs e PDF
graphify hook install         # rebuild no commit e no checkout
```
