# ADR 0002 — Sem busca semântica / RAG para código

- **Status:** aceito
- **Data:** 2026-11-23
- **Contexto da spec:** `docs/specs/2026-11-17-aidevkit-design.md` (branch `dev-notes`) §8.4

## Contexto

Busca por embeddings (RAG) e servidores de busca (Elasticsearch, Neo4j, vector DB) são
alternativas comuns para "achar código". O kit já tem busca exata: símbolo (Serena),
estrutura (ast-grep), caminho e impacto (Graphify + `aidevkit index`, ADR 0001).

## Decisão

Não incluir RAG nem servidor de busca para **código**.

- Para código, busca exata é mais precisa que embeddings. Chunk de embedding corta função no
  meio, fica desatualizado a cada edição e devolve "parecido" quando a IA precisa de "exato".
  Agentes de código atuais (incluindo o Claude Code) usam busca agêntica, não RAG.
- Elasticsearch, Neo4j ou vector DB são um servidor a manter em cada máquina, contra o
  objetivo de portabilidade (instalar com um comando, sem serviço). Ganho sobre `ripgrep` +
  grafo local num repositório local: nenhum mensurável.
- Documentos pesados já viram texto indexável por `aidevkit docs-ingest` (§8.3) + Graphify.

## Gatilho para reabrir

Medido pelo `aidevkit metrics`: se **≥ 20% das tarefas** tiverem **≥ 5 buscas sem resultado
útil** antes de achar o alvo ("busca por conceito", quando não se sabe o nome), avaliar
**SQLite FTS5 + sqlite-vec** local (arquivo único, sem servidor) indexando dossiês, lições,
docs ingeridos e memórias Serena de todos os projetos: busca cross-projeto de "já resolvi isso
antes?". Código continua fora.

## Consequências

- (+) Nada a instalar ou manter além do que já existe; resultado sempre atual.
- (−) Busca por conceito sem nome conhecido depende de Explore/Graphify `query`; o gatilho
  acima mede se isso vira problema.
