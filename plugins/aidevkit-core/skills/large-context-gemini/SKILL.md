---
name: large-context-gemini
description: Use quando precisar raciocinar sobre uma entrada grande demais para ler direto (arquivo, log ou repositório inteiro) e a tool ask_gemini estiver disponível. Cobre o único uso válido, o que NÃO fazer com ela e como tratar o erro 503.
---

# Gemini para contexto grande

A tool `ask_gemini` (servidor `llm-bridge`) existe para UM uso: raciocinar sobre entrada
grande demais para ler direto, como um arquivo, log ou repositório inteiro.
Medido: recall exato com 170k tokens de entrada.

## Quando usar

- Log, dump ou arquivo único que não cabe no contexto e que você precisa interrogar.
- Varredura de um repositório inteiro para responder uma pergunta fechada.

## Quando NÃO usar

- Code review, diagnóstico ou segunda opinião: use o Codex (skill `codex-collaboration`).
  O Gemini acerta o de manual e erra o sutil.
- Entrada que você consegue ler direto ou achar com Serena/Graphify.

## Como chamar

- Conteúdo em `context`; a pergunta em `prompt`.
- Sempre pergunta fechada ("quais linhas citam X?", "esta função é chamada em Y?"),
  nunca "analise isto".
- Verifique a resposta contra a fonte antes de agir: o resultado é consultivo.

## Erro 503

O free tier devolve 503 sob carga, de forma correlacionada entre os modelos flash.
Não é erro de configuração: tente de novo, ou fatie a entrada e leia direto.

## Chave

A chave vem só da variável de ambiente `GEMINI_API_KEY`. Nunca a escreva em arquivo,
prompt ou commit. Sem a variável, a tool não funciona; o `aidevkit doctor` avisa.
