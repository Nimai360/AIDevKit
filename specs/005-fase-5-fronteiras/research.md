# Research — Fase 5: Fronteiras

Data: 2026-11-23. Máquina: Windows 10, Node 22.12.0, Claude Code 2.1.306, graphify 0.9.65
(`graphify --version`; `uv tool list` → `graphifyy v0.9.65`), .NET SDK 8.0.200 e 10.0.402
(`dotnet --list-sdks`; `dotnet --version` → 10.0.402).

Sondas exploratórias feitas no scratchpad (fora do repo) com um projeto mínimo C# + TS; os
achados viram testes nas tarefas T005, T011 e T012.

---

## D1 — Q2: PreToolUse aceita `additionalContext`? Modo do H8

**Fonte:** doc oficial `https://code.claude.com/docs/en/hooks.md`, lida em 2026-11-23,
seções "PreToolUse decision control" e "Add context for Claude".

- Tabela de campos do PreToolUse: `additionalContext` — *"String added to Claude's context
  alongside the tool result. Ignored when `permissionDecision` is `"defer"`."*
- "Add context for Claude": *"PreToolUse, PostToolUse, PostToolUseFailure, and PostToolBatch:
  next to the tool result"*. Valor > 10.000 caracteres vai para arquivo com prévia.
- `permissionDecisionReason`: *"For `"deny"`, shown to Claude."*
- Recomendação da doc: escrever o contexto como afirmações factuais, não como instrução
  imperativa (texto com cara de comando de sistema pode acionar a defesa contra prompt
  injection).

**Decisão:** Q2 = **sim, existe, mas chega ao modelo junto do resultado da ferramenta**, ou
seja, **depois** que a edição já foi aplicada. O objetivo do H8 ("antes da edição") só é
atingido pelo `deny`. Portanto:

- Default `impactBrief.mode = "denyOnce"` (hoje o código tem `"additionalContext"` em
  `DEFAULTS` e no schema; muda).
- `"additionalContext"` continua selecionável: custa zero round-trip, mas o resumo chega com
  o resultado da 1ª edição (útil para as edições seguintes do mesmo arquivo).
- Para não pagar um round-trip por arquivo trivial, o H8 só nega quando o resumo tem
  conteúdo de impacto: `chamadores ≥ minCallers` **ou** ≥ 1 aresta de fronteira no arquivo.
  Sem isso: libera em silêncio e marca o arquivo como visto.
- O texto do resumo é factual (formato §7.4), sem imperativo; a última linha do `deny` diz
  "Resumo de impacto entregue uma vez; a próxima tentativa de edição deste arquivo passa."

## D2 — Versão do graphify

Manifest fixava `0.9.63`; instalado `0.9.65`. As sondas abaixo rodaram em 0.9.65.
**Decisão:** o pin `0.9.65` no manifest é da **Fase 3 T021** (primeira fase que precisa dele: `graphify update .`
no H10); aqui o teste de contrato (T011) falha se `graphify --version` ≠ 0.9.65 e a tarefa T029 só confere o pin. Formato observado do `graph.json` em 0.9.65: chaves
`directed (false), multigraph (false), graph, nodes, links, hyperedges`; nó tem `id, label,
norm_label, source_file, source_location ("L12"), file_type, community, _origin ("ast")`;
link tem `source, target, relation, context, confidence (EXTRACTED|INFERRED),
confidence_score, source_file, source_location, weight, _origin`. Métodos ligam ao tipo por
`relation: "method"`; arquivo → símbolo por `contains`. `built_at_commit` **ausente** fora de
repo git → idade do grafo cai para mtime.

## D3 — Saída de `path`/`affected` é texto

`graphify path --help`: `path "<source>" "<target>" [--graph path] [--directed|--undirected]`.
Sem `--json`. Formatos observados (0.9.65):

```
Shortest path (2 hops):
  sendReceive() --calls [INFERRED]--> POST /api/receive --calls [INFERRED]--> .Post()
```
```
No directed path found between 'A' and 'B'. Re-run with --undirected to search ignoring edge direction.
warning: source match was ambiguous (top score 12239, runner-up 12239)
```
```
Affected nodes for .Post()
Relations: calls, indirect_call, references, ...
Depth: 2
- POST /api/receive [calls] -
- sendReceive() [calls] src/client.ts:L1
```
`No unique node match for Nope` sai com **exit 0**.

**Decisão:** parsers puros em `plugins/deviakit-core/hooks/lib/graphify.mjs`, testados com
essas saídas gravadas em `plugins/deviakit-core/hooks/fixtures/graphify/*.txt`. "No unique
node match", "No directed path" e `warning: ... ambiguous` viram resultados tipados, não
sucesso. `path` é **dirigido por default** em 0.9.65 (ver mensagem).

## D4 — Resolução de nó

Reproduzido em 0.9.65: `path <id-do-método> ...` resolveu para o tipo pai; o label
`.Process()` existe na interface e na implementação (ambíguo).
**Decisão:** na cópia mesclada (nunca no original) o label de nó-método vira
`<LabelDoTipo><label>` (`ReceiveController.Post()`), via arestas `method`. Com isso,
`path "useSend()" "FileProcessor.Process()"` achou a cadeia de 5 saltos e
`affected "FileProcessor.Process()"` listou os 5 chamadores até o TS (sonda). O núcleo
resolve a consulta do usuário (`ReceiveController.Post`, `FileProcessor`, caminho de
arquivo) para **um** label do grafo mesclado antes de chamar o graphify; 0 → "não
encontrado" (exit 1); > 1 → lista candidatos (exit 2). ADR 0001 item 5.

## D5 — DI e `dispatches_to`

O graphify cria `dispatches_to` (C#, 1 implementação), mas `affected` não segue essa relation
e `path` não achou cadeia através dela. **Decisão:** o adapter .NET emite `di_binds` no nível
do tipo **e** de cada membro da interface (Roslyn: `FindImplementationForInterfaceMember`);
o merge injeta tipo como `implements` (interface → impl) e membro como `calls`
(`IFoo.M()` → `Foo.M()`), ambos com `context: "di_binds"`. Grafo não é multigrafo: aresta
injetada sobre par já ligado colapsa (saída mostrou `calls/dispatches_to`) — por isso o
`flow` anota o tipo de cada salto consultando o `boundaries.json`, não o texto do graphify.

## D6 — Confiança

`boundaries.json` mantém `meta.confidence: exact|template|guess` (spec §8.1). No grafo
mesclado: aresta extraída por Roslyn/ts-morph sem heurística (DI, atributo de rota) →
`EXTRACTED`, score 1.0; junção server↔client `exact` → `INFERRED` 0.9; `template` →
`INFERRED` 0.7; `guess` → `AMBIGUOUS` 0.4 (+ `deviakit_confidence` com o valor original).
Toda saída de `flow/impact/route` marca `(guess)` nas arestas `guess`.

## D7 — Roslyn e TFM do adapter .NET

NuGet (api.nuget.org flatcontainer, 2026-11-23): `Microsoft.CodeAnalysis.Workspaces.MSBuild`
estáveis `… 5.6.0, 5.9.0, 5.12.0`. TFMs do nuspec: 5.12.0 e 5.9.0 → `net10.0` + `net472`;
**5.6.0 → `net8.0` + `net10.0` + `net472`**. `Microsoft.Build.Locator` 1.11.2 → `net8.0`,
`net46`.
**Decisão:** `Microsoft.CodeAnalysis.Workspaces.MSBuild` **5.6.0**,
`Microsoft.CodeAnalysis.CSharp.Workspaces` **5.6.0**, `Microsoft.Build.Locator` **1.11.2**;
`TargetFramework net8.0`, `RollForward Major` (roda em SDK 10). Mantém o prereq do manifest
`dotnet >= 8`. Subir para 5.12 exigiria `dotnet >= 10` → mudança de prereq, fora desta fase.
`Microsoft.Build.Locator` exige `ExcludeAssets="runtime"` nos pacotes `Microsoft.Build*`
transitivos — conferir na T014 com `dotnet build` (sem warning MSB).

## D8 — ts-morph

`npm view ts-morph version` → `28.0.0`; dependências `@ts-morph/common ~0.29.0`,
`code-block-writer ^13.0.3` (o compilador TS vem embutido em `@ts-morph/common`).
**Decisão:** `adapters/ts/package.json` com `"ts-morph": "28.0.0"` exato e
`package-lock.json` versionado; `typescript` não é dependência direta. CI ganha
`npm ci --prefix adapters/ts` antes do `npm test`. A raiz continua sem dependências.

## D9 — Onde mora o código compartilhado H8 ↔ CLI

O plugin é copiado para o cache de plugins; `${CLAUDE_PLUGIN_ROOT}` não alcança `cli/`.
Precedente: `cli/src/doctor/checks.mjs` e `cli/src/install/*.mjs` já importam de
`plugins/deviakit-core/hooks/lib/`. **Decisão:** o que o hook H8 e o `deviakit impact`
compartilham fica em `plugins/deviakit-core/hooks/lib/` (`graphify.mjs`,
`impact-brief.mjs`); o resto do núcleo (schema, merge, index, flow, impl, route) fica em
`cli/src/`. O H8 **não** roda adapters nem merge: só lê `.deviakit/*.json`.

## D10 — Descoberta de adapters por dados

**Decisão:** cada adapter declara `adapters/<lang>/adapter.json`
(`{ lang, detect: [globs], run: { cmd, args } , inputs: [globs], exclude: [globs] }`). O
núcleo lista `adapters/*/adapter.json`; não há `if (lang === 'dotnet')` no núcleo. Novo stack
= nova pasta. Contrato: `contracts/adapter.md`.

## D11 — Padrões de mensageria (.NET)

Schema atual: `messagePatterns: [{ publish, topicFrom }]`, default
`[{ publish: 'IReceivedFileSink.Notify*', topicFrom: 'typeName' }]`.
**Decisão:** (a) default vira `[]` — padrão de porta de um projeto específico não serve em
outro e o repo é público; (b) item ganha `consume` opcional e `topicFrom` vira enum
`typeName | typeArg | firstArgLiteral`:
- `publish: "<Tipo>.<Método glob>"` casa invocação cujo símbolo pertence a `<Tipo>`
  (interface ou classe, por nome simples) com nome casando o glob.
- `consume: "<Tipo genérico ou interface>.<Método>"` casa implementações (ex.
  `IAcmeHandler<*>.Handle`): o método implementado é o consumer.
- `topicFrom`: `typeName` = nome do tipo do padrão; `typeArg` = 1º argumento genérico do
  método/interface, ou tipo do 1º argumento; `firstArgLiteral` = 1º argumento string literal.
- MassTransit e `Channel<T>`: padrões embutidos do adapter (sem config), mas a fixture usa
  porta própria para não exigir restore de pacote NuGet.

## D12 — Normalização de rota

`METHOD` em maiúsculas; path: remove esquema/host e query/fragmento, junta `//`, remove `/`
final (exceto raiz), minúsculas, parâmetro (`{id}`, `{id:int}`, `{*rest}`, `:id`, `${expr}`)
→ `{}`. Prefixo de template não resolvido (`${BASE}/api/x`) → descartado com
`confidence: template`; concatenação/variável parcial → `guess`; URL só variável → sem aresta
(contada em `stats.unresolved`). Servidor: `[Route]` do controller + `[Http*("x")]` da ação,
`[controller]`/`[action]` substituídos. Id do nó: `http_<method>_<path com {}→p e / → _>`;
label `MÉTODO /path` com `{}` mostrado como `{}`.

## D13 — Indexação incremental (< 2 s sem mudança)

**Decisão:** `.deviakit/state/index-cache.json` guarda, por adapter, a impressão
`(relpath, size, mtimeMs)` dos `inputs` e o sha1 do conteúdo; sem mudança de impressão o
adapter não roda. O merge só refaz se `sha1(boundaries.json)` ou (`built_at_commit` | mtime
do `graph.json`) mudou. Re-rodar sem mudança = só `stat` + leitura do cache.

## D14 — `tests-for` reservado

**Decisão:** `cli/bin/deviakit.mjs` ganha `RESERVED = { 'tests-for': 'Fase 7' }`: imprime
"`tests-for` planejado para a Fase 7" e sai 2. Sem arquivo em `cli/src/`.

## D15 — Passo 7 do `init` plugável

**Fonte:** `specs/004-fase-4-contexto-sessao/contracts/init-steps.md` e `data-model.md`
(Fase 4, planejada): descoberta automática de `cli/src/init/steps/*.mjs`, cada um exporta
`id`, `order`, `run(ctx) → Outcome[]` (`Outcome = { level: 'ok'|'warn'|'fail', action, target,
detail? }`); `ctx = { root, flags: { dryRun, stack }, io, rep, manifest, kitRoot, runner,
stacks, ignore, suggestions, config, shared }`; tabela de ordens reserva **`index` = 70**.
**Decisão:** a Fase 5 só **acrescenta** `cli/src/init/steps/index.mjs` (`id='index'`,
`order=70`), sem editar arquivo da Fase 4. `run` chama a mesma função `runIndex` do comando
`deviakit index` (caminho de produção). Sem adapter para nenhum `ctx.stacks` → `ok` "sem
adapter"; `dryRun` → `warn` `detail: 'dry-run'` sem escrever; graphify/dotnet ausente → `warn`
com correção; exceção do adapter → `warn` (o `init` não falha por índice). Os arquivos gerados
(`.deviakit/boundaries.json`, `.deviakit/graph.merged.json`, `.deviakit/state/`) já estão nas
linhas fixas do bloco `.gitignore` da Fase 4 (`contracts/gitignore-block.md`).

## D16 — Latência do H8

Medido: `graphify affected <id> --depth 1` num grafo de 12 nós = 454–540 ms (Windows, 3
execuções). Orçamento §7.1: H8 com cache frio ≤ 1,5 s.
**Decisão:** o H8 escolhe até 3 símbolos do arquivo (maior grau no grafo mesclado), roda
`affected` em paralelo com orçamento total de 1.200 ms; o que estourar some da linha
"chamadores" (log em `hooks.log`). Cache em `.deviakit/state/impact-cache.json` por
`(arquivo, mtime do graph.merged.json)`. Sem `.deviakit/graph.merged.json` nem
`graphify-out/graph.json` → libera em < 300 ms sem spawn. `runHook` com `timeoutMs: 3000`;
`hooks.json` timeout 10 (padrão do plugin).

## D17 — Fixtures e CI sem graphify

CI não instala graphify. **Decisão:** `cli/test/fixtures/fronteiras/graph.json` é gravado com
graphify 0.9.65 sobre as duas fixtures de projeto (caminhos relativos) e versionado; testes
do núcleo usam esse arquivo + runner falso com saídas gravadas. Teste de contrato real
(`graphify-contract.test.mjs`) dá `skip` quando `graphify --version` falha. Teste dos
adapters: node:test chamando o executável real; `skip` sem `dotnet` / sem
`adapters/ts/node_modules`. Os runners do GitHub têm .NET SDK; o CI roda o adapter .NET.

## D18 — Q3 reconferido

`graphify --help` (0.9.65): `merge-graphs <g1> <g2>  merge two or more graph.json files into
one cross-repo graph` — mesma semântica cross-repo. Decisão do ADR 0001 mantida.

## D19 — Comandos /dk-flow e /dk-impact

Ficam em `plugins/deviakit-core/commands/` (spec §7.2: core; Fase 4 D6 mantém `commands/`).
Finos: rodam `deviakit flow|impact $ARGUMENTS` via Bash usando o shim
`plugins/deviakit-core/bin/deviakit` da Fase 4 (D7 de lá) e repassam a saída. Se o shim ainda
não existir ao implementar, o comando usa `node "<kitRoot>/cli/bin/deviakit.mjs"` conforme o
README e a pendência fica registrada aqui.
**Pendência (2026-12-02, T025):** o shim `plugins/deviakit-core/bin/deviakit` (Fase 4) ainda não existe nesta
branch; `dk-flow.md`/`dk-impact.md` tentam `deviakit` e caem para `node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs"`.

## D20 — Plugins deviakit-dotnet / deviakit-ts nesta fase

Spec §3: adapter por stack é plugin opcional. Nesta fase eles só têm `plugin.json` (+ entrada
no marketplace): o executável do adapter roda a partir de `adapters/` no `KIT_ROOT` pelo CLI.
Microsoft Learn MCP (dotnet) entra na Fase 6; verificador por stack na Fase 3/7. Habilitação
por projeto é do `init` (Fase 4, passo 2).

## D21 — testmap fora dos adapters

A spec §3 descreve `adapters/dotnet` como "Roslyn → boundaries.json / testmap". A Fase 7
(`specs/007-fase-7-mapa-testes/`) colocou a geração do testmap em `cli/src/testmap/stacks/`.
**Decisão:** os adapters desta fase só produzem `boundaries.<lang>.json`; nada é reservado
neles para testmap. O impact-brief só **lê** `.deviakit/testmap.json` se existir.

## Mudanças na spec de design (aplicar na T031)

1. §7.1 H8 / §9 / §13 Q2: Q2 resolvido; default `impactBrief.mode = "denyOnce"`; gate por
   conteúdo de impacto.
2. §8.1 ADR item 2/3: confiança no vocabulário do graphify (D6); DI também por membro (D5);
   labels de método qualificados só na cópia (D4).
3. §8.1 integração: graphify 0.9.65; `path/affected` sem `--json` (D3).
4. §9: `messagePatterns` default `[]`, campo `consume`, enum `topicFrom` (D11).
5. §3/§8.1: lib compartilhada H8↔CLI em `plugins/deviakit-core/hooks/lib/` (D9);
   `adapters/<lang>/adapter.json` (D10).
6. §5.2: Roslyn 5.6.0 (net8.0) e ts-morph 28.0.0 (D7, D8).
7. §3: `adapters/dotnet` sem testmap (D21; testmap em `cli/src/testmap/stacks/`, Fase 7).

## Reconciliação entre fases (2026-11-23)

Análise cruzada das Fases 3–7 (Fase 2 fixa; ordem 3 → 4 → 5 → 6 → 7). Correções nesta fase:

- **Estado do H8**: o contrato assumia um JSON de sessão compartilhado com chaves por fase; a Fase 3 grava arquivos separados
  (`<sid>.changed`, `<sid>.verify.json`). O H8 passa a usar `<sid>.impact.json` e `validSessionId` da Fase 3 (sid hostil → libera,
  em vez de sanitizar). `data-model.md` §5, `h8-hook.md`, `spec.md` e T024 atualizados.
- **Pin do graphify**: dono é a Fase 3 T021; T029 virou conferência (sem editar o manifest); plan e spec ajustados.
- **`lessons.md`**: o brief usa o parser da Fase 3 (`parseLessonEntries`/`lessonsMentioning`/`formatLesson`); o exemplo do data-model e o
  ACCEPT de T022 deixaram de supor "linha citando o arquivo". `fmtAge` vem da Fase 4. `testmap` não é lido aqui (a Fase 7 T018 o faz).
- **Nome `buildBrief`/`formatBrief`** → `buildImpactBrief`/`formatImpactBrief` (a Fase 4 já exporta `buildBrief` de `session-brief.mjs`; evita
  confusão entre os dois briefs).
- **Roteamento**: nova T033 acrescenta a linha `deviakit flow` à tabela da skill `code-navigation` (Fase 2) e do `home/CLAUDE.md` (3–6 linhas).
- **`hooks.json`, marketplace**: testes por inclusão (a Fase 6 acrescenta `deviakit-db`; Fases 2–4 acrescentam hooks).
- **`tests-for` reservado**: a Fase 7 T012 remove o caso de `acceptance.test.mjs` junto com a entrada de `RESERVED`.
- **Skill S3 e comandos**: higiene via `cli/test/helpers/privacy.mjs` (Fase 3 T015), pois `skills.test.mjs` não cobre S3.

## Ruling T033 (orquestrador)

A tabela de roteamento tem UMA LINHA POR FERRAMENTA (spec de design §6.1): Serena, `graphify path`, `deviakit flow`, Explore. As linhas por pergunta
foram fundidas sem perder regra (âncoras do `claude-md-migration` intactas). A Fase 6 T026 acrescenta ast-grep e Context7 no mesmo formato (total 6).
Substitui o ACCEPT de contagem original de T033.
