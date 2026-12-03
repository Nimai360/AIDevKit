# Feature Specification: Fase 7 — Mapa de testes (testmap)

**Feature Branch**: `feat/fases-2-7` (branch única das Fases 2–7; não criar outra)

**Created**: 2026-11-23

**Status**: Draft

**Input**: Fase 7 de `docs/specs/2026-11-17-deviakit-design.md` §11, §8.2 (mapa teste ↔ código), `deviakit tests-for` (§8.1 Consultas) e `deviakit index --tests`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - H10 roda só os testes afetados (Priority: P1)

Ao final de um turno em que a IA editou arquivos, o verify-gate (H10, Fase 3) roda o typecheck do
projeto afetado e **apenas os testes que exercitam os arquivos alterados**, em vez do projeto de
teste inteiro. O gate fica mais rápido sem deixar passar regressão.

**Why this priority**: é o ganho medido da fase (spec §11 Fase 7). Sem isso, o testmap não tem uso.

**Independent Test**: fixture com projeto .NET e projeto TS, `testmap.json` gerado; editar 1 arquivo
de código e pedir a seleção: os testes retornados contêm todos os que realmente dependem do arquivo
(verdade-terreno da fixture) e o tempo simulado/real é menor que o do projeto inteiro.

**Acceptance Scenarios**:

1. **Given** testmap válido e `Calc.cs` alterado, **When** H10 seleciona testes, **Then** a seleção
   inclui todas as classes de teste que cobrem `Calc.cs` (mais as que o heurístico adiciona) e o
   comando gerado usa `--filter` com essas classes.
2. **Given** testmap válido e um arquivo de teste alterado, **When** H10 seleciona, **Then** esse
   teste está na seleção mesmo que a cobertura antiga não o liste.
3. **Given** arquivo de código novo, ausente do testmap, **When** H10 seleciona, **Then** o
   heurístico por referência de símbolo decide; sem referência, cai para o projeto de teste inteiro
   do projeto do arquivo (nunca para "nenhum teste").
4. **Given** nenhum testmap (ou inválido/versão desconhecida), **When** H10 seleciona, **Then**
   comportamento idêntico ao da Fase 3: .NET → projeto de teste que referencia o csproj; TS →
   `vitest related <arquivos> --run` / `jest --findRelatedTests`.

---

### User Story 2 - Gerar o testmap (`deviakit index --tests`) (Priority: P1)

O usuário (ou o CI) roda `deviakit index --tests` e obtém `.deviakit/testmap.json` com o mapa
teste → arquivos/métodos cobertos, para .NET e TS, sem alterar o projeto analisado.

**Why this priority**: é a fonte de dados da US1.

**Independent Test**: com coletor falso (runner injetado) e saídas Cobertura/Istanbul gravadas, o
build produz o JSON esperado (snapshot) e valida contra o esquema; com toolchain real, mesma coisa
(skip se ausente).

**Acceptance Scenarios**:

1. **Given** fixture .NET, **When** `index --tests`, **Then** `testmap.json` (version 1) lista cada
   classe de teste com `covers[]` (arquivo + métodos) e `source: "coverage"`.
2. **Given** fixture TS, **When** `index --tests`, **Then** cada arquivo de teste lista os arquivos
   de código com ≥ 1 instrução executada.
3. **Given** `dotnet-coverage` (ou vitest/jest) ausente, **When** `index --tests`, **Then** o
   testmap é gerado só com `source: "heuristic"`, com aviso em pt-BR dizendo o que faltou.
4. **Given** nada mudou desde a última geração, **When** `index --tests` roda de novo, **Then** não
   reexecuta cobertura (cache por hash de arquivo) e o arquivo não é regravado (byte-idêntico).

---

### User Story 3 - Consulta `deviakit tests-for` (Priority: P2)

`deviakit tests-for <arquivo|símbolo> [--json]` lista os testes que exercitam o alvo, com a origem
(coverage/heuristic) e o comando para rodá-los. Saída ≤ 25 linhas.

**Why this priority**: consulta manual útil e é também o caminho de produção que o H10 reutiliza
(mesma função de seleção).

**Independent Test**: fixture + testmap; `tests-for src/Acme.Calc/Calc.cs --json` retorna a lista
esperada; saída humana ≤ 25 linhas.

**Acceptance Scenarios**:

1. **Given** testmap, **When** `tests-for <arquivo>`, **Then** lista testes, origem e o comando.
2. **Given** símbolo (`Calc.Add`), **When** `tests-for`, **Then** resolve para o(s) arquivo(s)
   declarante(s) e lista os testes cujo `covers[].methods` contém o método, mais heurístico.
3. **Given** alvo desconhecido, **When** `tests-for`, **Then** sai com código 1 e mensagem pt-BR.

---

### Edge Cases

- Testmap ausente, corrompido, `version` ≠ 1: ignorar com aviso e cair no fallback da Fase 3
  (nunca bloquear o gate por causa do testmap — fail-open, Constituição II).
- Arquivo alterado que não é código (`.csproj`, `Directory.Build.props`, `package.json`,
  `tsconfig*.json`, lockfile, `vitest.config.*`): seleção = projeto de teste inteiro do projeto afetado.
- Teste novo no disco que o testmap não conhece: sempre incluído na seleção.
- Mais de 50 classes selecionadas num projeto .NET (limite da linha de comando no Windows): rodar o
  projeto de teste inteiro (decisão D5 em research.md).
- Cobertura por método falha (cobertura parcial/timeout): aquele teste fica `source: "heuristic"`;
  nunca descartar o teste.
- Teste que usa reflexão/DI/arquivo de recurso (cobertura enxerga; heurística não): união
  cobertura ∪ heurístico é a regra; heurístico sozinho só no fallback.
- Pasta sincronizada (`guards.syncedPaths`): `--artifacts-path` no temp, igual ao verificador.
- Windows/Linux: separadores normalizados para `/` no JSON; caminhos relativos à raiz do projeto.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST gerar `.deviakit/testmap.json` com esquema versionado (`version: 1`,
  ver `contracts/testmap.schema.json`), validado na escrita e na leitura.
- **FR-002**: Para .NET, o sistema MUST mapear classe de teste → arquivos/métodos cobertos usando
  `dotnet-coverage collect` (formato Cobertura), uma execução por classe de teste, sem exigir
  mudança no csproj do usuário.
- **FR-003**: Para TS, o sistema MUST mapear arquivo de teste → arquivos de código executados usando
  cobertura do vitest (preferido) ou jest, uma execução por arquivo de teste.
- **FR-004**: O sistema MUST oferecer fallback heurístico (teste referencia símbolo declarado no
  arquivo de código) para arquivo ausente da cobertura e quando a ferramenta de cobertura falta.
- **FR-005**: A seleção de testes afetados MUST ser a união cobertura ∪ heurístico ∪ testes
  alterados ∪ testes desconhecidos ao testmap, e MUST cair para o projeto inteiro quando houver
  arquivo alterado sem cobertura nem referência (nunca seleção vazia para código alterado).
- **FR-006**: H10 MUST usar a seleção de FR-005 quando `testmap.enabled` e testmap válido; senão
  usar o fallback da Fase 3 (§8.2). Falha ao ler o testmap MUST ser fail-open com linha em
  `hooks.log`.
- **FR-007**: `deviakit tests-for <arquivo|símbolo> [--json]` MUST usar a MESMA função de seleção do
  H10 (sem reimplementar) e imprimir ≤ 25 linhas.
- **FR-008**: `deviakit index --tests` MUST ser incremental (cache por hash de arquivo; re-rodar
  sem mudança < 2 s) e MUST NOT modificar arquivos do projeto analisado.
- **FR-009**: Config em `.deviakit/config.json` seção `testmap` (default no código e no schema);
  valor de tipo errado cai no default com erro registrado.
- **FR-010**: Toda saída ao usuário em pt-BR; sem dependência npm em hooks/CLI (stdlib).
- **FR-011**: Testes que dependem de `dotnet`, `dotnet-coverage` ou `node`+vitest MUST ser pulados
  (`skip` com motivo) quando a ferramenta falta; toda a lógica restante MUST ser testada com runner
  injetado e saídas gravadas, sem toolchain.

### Key Entities

- **Testmap**: documento versionado; contém `projects`, `tests`, `sources` (hash por arquivo).
- **TestEntry**: teste mapeável (classe .NET / arquivo TS) com filtro de execução, `covers[]`,
  `source` (`coverage|heuristic`), `durationMs` medido na geração.
- **Selection**: resultado puro da seleção: `mode` (`testmap|heuristic|project|fallback`), testes
  por projeto, motivo por arquivo alterado, avisos.
- **Stack module**: implementação por stack (`dotnet`, `ts`) com descoberta, coleta, referências
  heurísticas e construção do comando de teste.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Na fixture, para cada arquivo de código, a seleção contém 100% dos testes da
  verdade-terreno (`truth.json`) — recall 1.0; verificado também por mutação com toolchain real.
- **SC-002**: Na fixture de benchmark, o tempo do verify-gate com testmap é menor que o do projeto
  de teste inteiro (razão ≤ 0.6 no benchmark simulado determinístico; < 1.0 com toolchain real).
- **SC-003**: `index --tests` sem mudança roda em < 2 s.
- **SC-004**: `tests-for` imprime ≤ 25 linhas; a seleção do H10 adiciona ≤ 50 ms de CPU além do
  carregamento do JSON (testmap de 2.000 testes).
- **SC-005**: Sem testmap, o comando gerado pelo H10 é igual ao da Fase 3 (teste de regressão).

## Assumptions

- Fases 3 (H10/verify-gate, contrato de verificador) e 5 (`index`, adapters) existem quando esta
  fase for implementada (ordem 3 → 4 → 5 → 6 → 7). O contrato real da Fase 3 (`verifiers/index.mjs`,
  `fallbackTestCommands`, `testCommandsFor`, `Command`) foi conferido em 2026-11-23 e está em `research.md` D9;
  as tarefas T013 (H10) e T012 (CLI) só tocam a fronteira.
- `dotnet` SDK ≥ 8 (manifest `prereqs.dotnet`), `dotnet-coverage` 18.12.0 como ferramenta .NET;
  vitest 5.x ou jest 30.x no projeto TS do usuário.
- Granularidade .NET = classe de teste; TS = arquivo de teste (research.md D1).
- "Uso real" (projeto real do usuário) é validação MANUAL (T017); o restante é automatizado.
