# Research — Fase 7 (testmap)

Versões conferidas em 2026-11-23 na máquina de planejamento: Node 22.12.0, dotnet SDK 10.0.402,
`npm view vitest version` = 5.1.1, `@vitest/coverage-v8` = 5.1.1 (peer `vitest 5.1.1`), `jest` = 30.5.2,
`dotnet tool search dotnet-coverage` = 18.12.0 (Microsoft), `coverlet.console` = 10.1.1,
`coverlet.collector` em cache NuGet local = 6.0.0. Doc do vitest (`cli.md`, main): `vitest related
<arquivos> --run` existe; `related` não combina com `--changed`. Nenhuma ferramenta foi instalada.
A T009/T010 repetem a conferência de flags com `--help` da versão instalada antes de codar o comando
(se divergir do abaixo, o `--help` vence e a decisão é registrada em `docs/components/testmap.md`).

## Decisões

### D1 — Granularidade: classe (.NET) e arquivo (TS), não método de teste
- Decisão: uma execução de cobertura por **classe de teste** (.NET) e por **arquivo de teste** (TS).
- Por quê: cobertura por método de teste exigiria uma execução por teste (centenas de `dotnet test`),
  inviável sob demanda; coverlet não coleta "por teste" nativamente. Classe/arquivo é a menor unidade
  que `--filter` (`FullyQualifiedName~Ns.Classe`) e `vitest run <arquivo>` aceitam de forma estável.
- Muda a spec §8.2? Refina: "cobertura por teste" → "por classe de teste". Registrar na spec de design.

### D2 — Ferramenta de cobertura .NET: `dotnet-coverage` 18.12.0
- Decisão: `dotnet-coverage collect -f cobertura -o <tmp>.xml "dotnet test <testproj> --no-build --filter <f>"`.
- Por quê: não exige `coverlet.collector` no csproj do usuário (spec §8.2 aceita "ou dotnet-coverage +
  filtro"); mesmo formato Cobertura que `coverlet`; mantida pela Microsoft. Pin no manifest como
  ferramenta opcional (`requiredBy: testmap`), instalada por `dotnet tool install -g dotnet-coverage --version 18.12.0`.
- Alternativa descartada: `coverlet.collector` por projeto (muda csproj do usuário; viola "não modificar
  o projeto analisado").
- Compilação: um `dotnet build` do projeto de teste antes das N execuções (`--no-build` nas execuções)
  com `--artifacts-path` no temp quando em pasta sincronizada.

### D3 — Cobertura TS: vitest primeiro, jest segundo, uma execução por arquivo de teste
- vitest: `vitest run <arquivo> --coverage.enabled --coverage.provider=v8 --coverage.reporter=json
  --coverage.reportsDirectory=<tmp> --coverage.all=false` → `coverage-final.json` (formato Istanbul).
  Requer `@vitest/coverage-v8` no projeto do usuário; ausente → fallback heurístico + aviso
  (não instalamos nada no projeto do usuário).
- jest: `jest <arquivo> --coverage --coverageReporters=json --coverageDirectory=<tmp>`.
- Autodetecção: `vitest` em `package.json` (deps/devDeps) → vitest; senão `jest`; senão nenhum.
- Arquivo coberto = instrução com contagem > 0 no JSON; ignora `node_modules`, o próprio arquivo de teste,
  arquivos `*.test.*`/`*.spec.*` e `coverage.exclude` do usuário (o reporter já aplica).

### D4 — Heurístico por referência de símbolo em Node (regex), não Roslyn/ts-morph
- Decisão: extrair símbolos **declarados** no arquivo de código (cs: `class|record|struct|interface|enum
  Nome`; ts: `export (class|function|const|interface|type|enum) Nome`, `export default`) e procurar
  `\bNome\b` nos arquivos de teste dos projetos de teste. Sem tokens sob comentários/strings quando
  barato (remove `//…`, `/*…*/`); sobre-seleção é aceita, sub-seleção não.
- Por quê: KISS/YAGNI, stdlib (Constituição I), funciona sem toolchain; a união com a cobertura
  garante o recall. Roslyn/ts-morph (adapters da Fase 5) só dão ganho de precisão (menos
  falso-positivo), não de recall → fora do MVP. Reabrir se a medição mostrar seleção inflada.
- Muda a spec §8.2? Sim: a spec diz "(Serena/Roslyn)"; usamos regex local e registramos "Roslyn
  opcional futuro". Serena não é chamável de dentro de hook/CLI.

### D5 — Limite de filtros no `dotnet test`
- Decisão: filtro = `FullyQualifiedName~A|FullyQualifiedName~B...`; se a seleção por projeto tiver
  > `testmap.dotnet.maxFilterClasses` (default 50) classes **ou** o filtro passar de 6.000 caracteres
  (limite de linha de comando do Windows é 8.191 incl. o resto do comando), roda o projeto inteiro.
- Por quê: falhar silenciosamente por comando truncado perderia testes; projeto inteiro é seguro.
- Escape: nomes de classe só com `[A-Za-z0-9_.+`]`; qualquer outro caractere → projeto inteiro.

### D6 — Regra de seleção (segurança primeiro)
`selecionados = testes_alterados ∪ testes_novos_no_disco ∪ ⋃_arquivo(cobertura[arquivo] ∪ heurístico[arquivo])`.
Por arquivo alterado:
1. É teste conhecido → ele mesmo (+ heurístico não necessário).
2. É código com entrada na cobertura → cobertura ∪ heurístico.
3. É código **desconhecido** (ausente de `sources`: novo desde a geração) → heurístico; se vazio → **projeto de teste inteiro**.
   Código **conhecido** (presente em `sources`) que nenhum teste cobre nem referencia → seleção vazia para ele
   (`perFile: 'none'`), sem projeto inteiro; o typecheck do H10 ainda roda.
4. Não é código (csproj/props/package.json/tsconfig/lockfile/config de teste) → projeto inteiro.
5. Arquivo fora de qualquer projeto de teste conhecido → ignorado pela seleção (o typecheck do H10 cobre).
Testmap inválido/ausente → fallback Fase 3 por arquivo (nunca erro). Mudança em `sources[].hash`
não invalida: o arquivo alterado é justamente o caso de uso; a defasagem real (testes novos) é
coberta por "testes novos no disco".
- Limite conhecido: arquivo de código novo + teste existente que passa a cobri-lo só por
  comportamento (não por símbolo) → vai para projeto inteiro (regra 3), por segurança.
- Limite conhecido: cobertura de linha não vê dependência por reflexão em tempo de execução
  de código nunca executado (ramo não coberto); o heurístico cobre o caso comum (símbolo citado).

### D7 — Idade do testmap
- `testmap.staleAfterDays` (default 14): acima disso a seleção ainda é usada, com aviso uma vez por
  sessão (`doctor` também acusa). Não invalida: invalidar causaria rodada cara à toa.

### D8 — Onde ficam os módulos
- Biblioteca de leitura/seleção em `plugins/deviakit-core/hooks/lib/` (H10 roda do cache do plugin e
  precisa ser autocontido; a CLI já importa de lá, p.ex. `config.mjs`, `paths.mjs`).
- Geração (cobertura, execução de ferramentas externas) em `cli/src/testmap/` — só a CLI executa
  ferramentas caras; hooks nunca geram cobertura.
- Muda a spec §8.2/§8.1? Sim, levemente: "os comandos ficam no adapter" — os **módulos de stack** ficam
  em `cli/src/testmap/stacks/{dotnet,ts}.mjs` e os comandos são configuráveis em
  `.deviakit/config.json` (`testmap.dotnet.*`, `testmap.ts.*`). Motivo: adapters da Fase 5 são
  executáveis de extração (Roslyn/ts-morph, com dependências próprias); orquestrar `dotnet test`/`vitest`
  é Node puro e precisa rodar sem os adapters instalados (FR-004).

### D9 — Contrato do verificador (H10) — extensão
**Revisado em 2026-11-23** (a versão original assumia um contrato ainda inexistente). A Fase 3 definiu o contrato real
(`specs/003-fase-3-feedback-licao/contracts/verifier.md`); esta fase o **consome**:
```
// plugins/deviakit-core/hooks/lib/verifiers/index.mjs  (Fase 3)
resolveGroups(files, { root }) -> [{ verifier, projectDir, files }]
fallbackTestCommands(groups, ctx) -> Command[]        // ctx = { root, artifactsDir, config }
normalizeCommand(cmd) -> Command                      // aceita Selection.commands (kind/label ausentes)
artifactsDirFor(root) -> string
// verify-gate.mjs (Fase 3, local): testCommandsFor([group], ctx)  ← ponto único que a Fase 7 troca
// plugins/deviakit-core/hooks/lib/test-selection.mjs  (Fase 7)
selectTests({ root, changedFiles, config, testmap, artifactsDir? }) -> Selection
// Selection.commands: [{ stack: 'dotnet'|'node', cwd: <abs>, argv, reason, estimatedMs }]   (Command da Fase 3)
```
- `testCommandsFor([group], ctx)` passa a chamar `selectTests({ changedFiles: group.files, ... })`; com `mode === 'fallback'`
  devolve exatamente `fallbackTestCommands([group], ctx)`. **Não existe `fallbackCommands` nem `test-fallback.mjs`** (T005 removida).
- `Command.stack` = id do verificador (`node` para TS), pois o H10 acha o `failures` e a chave `verifyGate.commands` por ele.
- Override `verifyGate.commands[stack].tests` (array ou `null`) vence a seleção por testmap.
- argv: .NET = `testArgv` (Fase 3, `dotnet.mjs`) + `--filter`; TS = `process.execPath` + `localBin` (Fase 3, `node.mjs`), sem `npx`/shell.
- Escopo do "projeto inteiro" (regras 3 e 4 de D6) vem dos `projects[]` do testmap, não de varredura de disco.
- Desvio de FILES (2026-12-02): `testCommandsFor` saiu de `verify-gate.mjs` para `hooks/lib/gate-tests.mjs` (corpo idêntico; `verify-gate.mjs` só importa).
  Motivo: o H10 roda `runHook` no topo do módulo, então não dá para importá-lo em teste; os aceites "seleção lança" e "override vence"
  de T013 agora chamam a função de produção em processo (`gate-tests.test.mjs`). O 3º parâmetro (`{select, load}`) existe só para teste.
- `tests-for <símbolo>` (T012): resolve o símbolo para o(s) arquivo(s) declarante(s) e usa a seleção do arquivo inteiro, sem estreitar por
  `covers[].methods`. Estreitar divergiria dos comandos de `selectTests` (os do H10) e só reduziria recall; fica como sobre-seleção aceita (D4).

### D10 — Defasagem de `index --tests` vs `index`
`index` (Fase 5) cria `boundaries.json`; `--tests` é flag aditiva, independe de adapters (não precisa
de `boundaries.json`). (Revisado: pela ordem 3 → 4 → 5 → 6 → 7 o `index.mjs` da Fase 5 já existe; T012 edita o arquivo e o hedge abaixo só vale se a ordem mudar.) Se `cli/src/index.mjs` ainda não existir ao implementar, T012 cria apenas
`cli/src/tests-for.mjs` + `cli/src/testmap/cli.mjs` (exporta `runTestmapIndex`) e a integração do
flag no `index` vira pendência registrada no tasks.md (não criar um `index` paralelo).

## Questões abertas da spec (§13) na fase 7
Nenhuma (Q1/Q2/Q4/Q6/Q8 não caem aqui).

## Riscos
| Risco | Mitigação |
|---|---|
| Geração lenta (N execuções) | Incremental por hash; `--tests` sob demanda/CI; `durationMs` medido p/ orçar |
| `dotnet-coverage` instrumenta e muda comportamento de testes frágeis | Falha de coleta → entrada heurística; nunca descarta teste |
| Fase 3/5 divergem dos nomes assumidos | Resolvido na reconciliação: nomes reais da Fase 3 (D9); fronteira isolada em T012/T013 |
| Seleção por classe perde testes parametrizados em outra classe | Cobertura é por arquivo de código alcançado, não por nome; heurístico soma |
| vitest/jest sem pacote de cobertura | Aviso + heurístico; sem instalar nada no projeto do usuário |

## Reconciliação entre fases (2026-11-23)

Análise cruzada das Fases 3–7 (Fase 2 fixa; ordem 3 → 4 → 5 → 6 → 7; esta fase consome as anteriores). Correções nesta fase:

- **Verificador do H10**: `fallbackCommands` → `fallbackTestCommands`; `test-fallback.mjs` e T005 removidos (o fallback é da Fase 3); D9 reescrita
  com o contrato real. `Command.stack` = id do verificador (`node` para TS), `cwd` absoluto, `normalizeCommand` aceita `Selection.commands`.
  `testCommandsFor([group], ctx)` é chamado por grupo. Override do usuário (`verifyGate.commands`) vence o testmap. argv sem `npx`: `localBin`/`testArgv` da Fase 3.
- **`deviakit tests-for`**: a Fase 5 T023 o reservou em `RESERVED`; T012 remove a entrada e o caso `tests-for reservado` de `acceptance.test.mjs`.
- **Manifest**: `dotnet-coverage` entra **ao fim** de `tools` (depois de `specify`/`markitdown`/`ast-grep` da Fase 6); testes de nomes por prefixo; `TOOLS` do doctor atualizada.
- **doctor**: check `project:testmap` em arquivo próprio (1 linha em `checks.mjs`); a ausência de `dotnet-coverage` é o check `tool:dotnet-coverage` genérico (sem duplicar).
- **Impact brief**: nova T018 preenche a linha `testes:` do H8/`deviakit impact` (Fase 5 deixa `tests=null`); cache do impacto já invalida por `testmapMtimeMs`.
- **Spec de design**: nova T019 (as decisões D1/D4/D8 só estavam em `research.md`).
- **Gitignore**: `.deviakit/testmap.json` e `.deviakit/state/testmap-cache/` já estão cobertos pelo bloco da Fase 4 (`contracts/gitignore-block.md`); nada a editar.
