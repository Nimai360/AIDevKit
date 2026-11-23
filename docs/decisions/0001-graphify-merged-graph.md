# ADR 0001 — Fronteiras entram no grafo do Graphify por cópia mesclada

- **Status:** aceito
- **Data:** 2026-11-23 (verificação original 2026-11-17 com graphifyy 0.9.63; reconferido com 0.9.65)
- **Contexto da spec:** `docs/specs/2026-11-17-deviakit-design.md` §8.1 e §13 Q3
- **Plano de implementação:** `specs/005-fase-5-fronteiras/`

## Contexto

Serena responde "onde" e "quem referencia" dentro de uma linguagem; o Graphify responde
caminhos no AST. Nenhum dos dois liga DI (interface → implementação registrada), HTTP (rota
do servidor ↔ chamada do cliente), mensageria (publisher ↔ consumer) e config (chave ↔ quem
lê). O `deviakit index` extrai essas fronteiras (`boundaries.json`, adapters por stack) e
precisa que `graphify path` e `graphify affected` atravessem as arestas novas, sem
reimplementar travessia de grafo no kit.

## Evidência

| Teste | Resultado |
|---|---|
| `graphify merge-graphs base.json ext.json` | ✗ Merge *cross-repo*: prefixa cada id com a tag do repo; a aresta externa cria nós-fantasma |
| Cópia de `graph.json` + nós/links no mesmo formato (node-link: `nodes`, `links`, `hyperedges`) | ✓ `path --graph <cópia>` atravessa a aresta injetada |
| `affected <handler> --graph <cópia>` | ✓ atravessa ao contrário: do handler C# chega ao chamador TS pela rota |
| Relation customizada (`http_calls`) | ✗ `affected` filtra por lista fixa (`calls, indirect_call, references, imports, imports_from, dynamic_import, re_exports, inherits, extends, implements, uses, mixes_in, embeds, requires`) |
| `dispatches_to` (criado pelo próprio graphify p/ C# com 1 implementação) | ✗ fora da lista de `affected` (0.9.65) |
| `path` com id cru | ⚠ 0.9.65: id de método resolveu para o tipo pai; label de método é ambíguo (`.Process()` em interface e implementação) |
| `path` com label único (`IFileProcessor.Process()`) | ✓ resolve certo |
| Aresta injetada sobre par já ligado | ⚠ `multigraph: false`: colapsa com a existente (saída mostra `calls/dispatches_to`) |

## Decisão

1. `deviakit index` gera `.deviakit/graph.merged.json` = cópia de `graphify-out/graph.json`
   + nós/arestas de `.deviakit/boundaries.json`. **Nunca altera `graphify-out/graph.json`**
   (o `graphify update` e o merge-driver o sobrescrevem).
2. Arestas injetadas usam relations que o graphify já conhece (`calls`, `implements`) e guardam
   o tipo real em `context` (`http_calls`, `http_served_by`, `di_binds`, `publishes`,
   `consumes`, `reads_config`), com `_origin: "deviakit"`, `confidence`
   (`EXTRACTED|INFERRED|AMBIGUOUS`, vocabulário do graphify) e `confidence_score`. `path` e
   `affected` funcionam sem flag.
3. Direção semântica: `cliente --calls(http_calls)--> rota --calls(http_served_by)--> handler`;
   `interface --implements(di_binds)--> impl` (tipo) e `IFoo.M() --calls(di_binds)--> Foo.M()`
   (membro); `publisher --calls(publishes)--> tópico --calls(consumes)--> handler`;
   `leitor --references(reads_config)--> chave`. A direção de `implements` é a inversa da
   nativa do graphify (impl → interface) **de propósito**: é a direção da chamada.
4. Nó novo segue o padrão de id do graphify (snake_case); rota = `http_<método>_<path>` com
   label `MÉTODO /path`; tópico = `msg_<nome>`; config = `cfg_<chave>`.
5. **Na cópia** (nunca no original), labels de método são qualificados pelo tipo dono
   (`.Post()` → `ReceiveController.Post()`), para que a resolução de label do graphify seja
   única. O `flow`/`impact` resolvem a consulta do usuário para um label único antes de chamar
   o graphify; ambiguidade → erro com a lista de candidatos.
6. Regenerado quando `graph.json` (`built_at_commit` ou mtime) ou `boundaries.json` muda.
7. `deviakit flow/impact` chamam `graphify path/affected --graph .deviakit/graph.merged.json`
   e só pós-processam a saída de texto (não há `--json` nesses comandos): anotam o tipo de
   fronteira de cada salto a partir do `boundaries.json` (não do texto do graphify, por causa
   do colapso de multigrafo), marcam `guess`, cortam em ≤ 25 linhas.
8. Fronteira sem nó correspondente no grafo (arquivo não indexado pelo graphify) vira nó novo
   com `_origin: "deviakit"`, `source_file` e `source_location`.

## Consequências

- (+) Zero travessia reimplementada; ganhos futuros do graphify chegam de graça.
- (+) O original fica intocado; apagar `.deviakit/` desfaz tudo.
- (−) O formato do `graph.json` pode mudar entre versões. **Mitigação:** versão do graphify
  fixada no manifest; teste de contrato (`cli/test/index/graphify-contract.test.mjs`) que
  injeta arestas e roda `path`/`affected` reais a cada troca de versão (skip sem graphify).
- (−) A saída é texto; parsers ficam acoplados ao formato. Mitigação: parsers testados com
  saídas gravadas da versão fixada.
- (−) Custo de processo: `graphify affected` leva ~0,5 s num grafo pequeno (medido no
  Windows). O H8 limita chamadas e usa cache (ver plano).

## Aceite (teste automatizado)

Fixture de grafo pequeno + boundaries → `path cliente handler` retorna a cadeia via rota;
`affected handler` lista o cliente; `graph.json` original fica byte-idêntico.
