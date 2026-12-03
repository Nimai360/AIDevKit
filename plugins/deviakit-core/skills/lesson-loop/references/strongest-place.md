# Classe → lugar mais forte típico

Ordem de força: teste > lint/arquitetura > hook > CLAUDE.md do módulo > memória Serena > `lessons.md`.

| Classe | Lugar mais forte típico | Exemplo (Acme) |
|---|---|---|
| `falta-de-contexto` | CLAUDE.md do módulo ou memória Serena | `src/Acme.Billing/CLAUDE.md`: "faturas fecham no dia 25; não recalcular depois" |
| `contrato-mal-entendido` | teste que fixa o contrato | `AcmeClientTests.Get_retorna_null_quando_404` |
| `api-errada` | teste que exercita a API real | teste de integração chamando `Acme.Http.Send` com a flag correta |
| `premissa-errada` | teste da premissa ou regra de lint/arquitetura | `PathMustBeAbsolute` em `FileProcessorTests`; regra "Acme.Core não referencia Acme.Web" |
| `regra-ignorada` | hook ou regra de lint que bloqueia | hook que nega `git push` na main do Acme |
| `requisito-ambíguo` | pergunta ao usuário + nota no CLAUDE.md ou spec | "desconto = sobre bruto ou líquido?" registrado em `docs/Acme-regras.md` |
