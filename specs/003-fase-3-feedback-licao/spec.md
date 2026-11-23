# Feature Specification: Fase 3 — Assertividade I (feedback + lição)

**Feature Branch**: `feat/fases-2-7` (pasta `specs/003-fase-3-feedback-licao/`; sem branch própria)

**Created**: 2026-11-23

**Status**: Draft

**Input**: Spec de design `docs/specs/2026-11-17-deviakit-design.md` §7.1 (H9, H10, H11), §7.2
(`/dk-lesson`, `/dk-metrics`), §7.3 (S4 `lesson-loop`, S5 `characterization-test`, S6
`assumptions-first`), §7.6 (taxa de retrabalho, rodadas do verify-gate), §8.2 (verificadores por
stack), §11 Fase 3.

## Contexto

A IA edita, diz "pronto" e o usuário descobre o erro depois (teste quebrado, typecheck falhando) ou
corrige a IA ("não é isso", "de novo"). Esta fase fecha dois laços:

1. **Feedback no mesmo turno**: ao fim de um turno com edições, o verificador do stack roda e, se
   falhar, o turno continua com o erro resumido, até 2 rodadas.
2. **Lição permanente**: correção do usuário vira prevenção (teste, regra, CLAUDE.md, memória ou
   `lessons.md`) pelo roteiro `lesson-loop`.

Os verificadores precisam existir **antes** dos adapters (Fase 5) e do testmap (Fase 7). Esta fase
define o **contrato de verificador** e o fallback de §8.2; as fases seguintes só o estendem.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Erro pego antes do usuário (Priority: P1) 🎯 MVP

Quem usa o kit pede uma mudança; a IA edita arquivos de um projeto Node ou .NET e encerra o turno.
Antes de devolver o controle, o kit roda typecheck e os testes do projeto do arquivo alterado. Se
algo falhar, a IA recebe um resumo curto (só erros, com o nome do teste) e corrige no mesmo turno.
Se falhar três vezes seguidas, o kit libera o turno com um aviso, para não entrar em loop.

**Why this priority**: é o ganho mensurável da fase (§11: "erros pegos pelo verify-gate antes do
usuário") e a base que as Fases 5 e 7 estendem.

**Independent Test**: em fixture de projeto Node com teste falhando de propósito, simular a sequência
de eventos (edição registrada → fim de turno) e observar bloqueio, liberação após correção e
liberação com aviso na 3ª falha.

**Acceptance Scenarios**:

1. **Given** um arquivo do projeto foi editado no turno e um teste do projeto falha, **When** o turno
   termina, **Then** o fim do turno é bloqueado com mensagem de ≤ 30 linhas que contém o nome do
   teste que falhou.
2. **Given** o turno foi bloqueado e a IA corrigiu o código, **When** o turno termina de novo,
   **Then** o turno é liberado e as edições ficam marcadas como verificadas.
3. **Given** a verificação falhou em 2 rodadas seguidas no mesmo turno, **When** falha pela 3ª vez,
   **Then** o turno é liberado com aviso visível ao usuário e as edições continuam pendentes para o
   próximo turno.
4. **Given** nenhum arquivo foi editado desde a última verificação aprovada, **When** o turno
   termina, **Then** nada roda e o turno é liberado sem custo perceptível.
5. **Given** a ferramenta do stack está ausente, a verificação estoura o tempo ou o estado está
   corrompido, **When** o turno termina, **Then** o turno é liberado (fail-open) e o motivo é
   registrado no log.
6. **Given** projeto .NET com SDK instalado e um teste falhando, **When** o turno termina, **Then** o
   mesmo comportamento dos cenários 1–3 ocorre (sem SDK: cenário não se aplica e o teste é pulado).
7. **Given** o marcador de grafo sujo existe no projeto, **When** o turno termina, **Then** a
   atualização do grafo é disparada em segundo plano, sem atrasar o fim do turno, e o marcador é
   consumido.

---

### User Story 2 - Correção vira lição (Priority: P2)

O usuário corrige a IA depois de ela ter editado algo ("não é isso", "errado", "you broke"). O kit
detecta o sinal e lembra a IA, em uma linha, de aplicar o roteiro de lição ao terminar. O roteiro
(também disponível por comando) leva a causa raiz a uma classe fixa e ao lugar mais forte possível
(teste > lint/arquitetura > hook > CLAUDE.md do módulo > memória > `lessons.md`) e registra a lição.

**Why this priority**: transforma retrabalho em prevenção; sem P1 ainda tem valor, mas é menos
mensurável.

**Independent Test**: enviar um prompt com sinal de correção numa sessão com edição registrada e
observar a linha injetada; sem edição prévia, nada é injetado.

**Acceptance Scenarios**:

1. **Given** a IA editou um arquivo na sessão, **When** o usuário envia prompt contendo um padrão de
   correção configurado, **Then** a IA recebe exatamente a linha
   `Correção detectada: ao terminar, aplicar skill \`lesson-loop\``.
2. **Given** nenhuma edição na sessão, **When** o mesmo prompt chega, **Then** nada é injetado.
3. **Given** o usuário invoca `/dk-lesson`, **When** o comando roda, **Then** a IA segue o roteiro
   `lesson-loop` e grava a lição em `.deviakit/lessons.md` no formato definido.
4. **Given** a lição vale para qualquer projeto, **When** o roteiro termina, **Then** a IA propõe a
   mudança ao DevIAKit e não a aplica sozinha.

---

### User Story 3 - Medição do ganho (Priority: P2)

Quem usa o kit roda `deviakit metrics` (ou `/dk-metrics`) e vê, além da taxa de retrabalho, quantas
verificações rodaram, quantas falhas foram pegas antes do usuário, quantas foram corrigidas no mesmo
turno e quantas foram liberadas com aviso.

**Why this priority**: é a prova exigida por §11 para manter os componentes (Princípio VI).

**Independent Test**: sobre um log de hooks de fixture com contagens conhecidas, os números do
relatório batem exatamente.

**Acceptance Scenarios**:

1. **Given** log com N verificações aprovadas, M falhas, K corrigidas no turno e G liberadas com
   aviso, **When** `metrics --json`, **Then** `verifyRounds` traz exatamente esses números (não
   `null`).
2. **Given** não há log de hooks, **When** `metrics`, **Then** `verifyRounds` é `null` e o texto
   mostra `n/d`.
3. **Given** a lista de padrões de correção foi alterada na config, **When** `metrics`, **Then** a
   taxa de retrabalho usa a mesma lista que o lembrete de lição.

---

### User Story 4 - Roteiros de assertividade (Priority: P3)

Antes de implementar uma tarefa não trivial, a IA lista premissas verificáveis e verifica cada uma
(S6). Antes de alterar código legado sem teste, congela o comportamento atual com teste de
caracterização (S5).

**Why this priority**: procedimento (skill), não automação; valor depende de gatilho bem escrito.

**Independent Test**: as skills existem, têm gatilho preciso, corpo ≤ 200 linhas e passam na higiene
do repo público.

**Acceptance Scenarios**:

1. **Given** o plugin carregado, **When** a lista de skills é lida, **Then** `lesson-loop`,
   `characterization-test` e `assumptions-first` aparecem com nome e descrição de gatilho.
2. **Given** qualquer uma das três, **When** validada, **Then** corpo ≤ 200 linhas e sem dado
   pessoal.

### Edge Cases

- Arquivo editado fora do projeto da sessão, apagado depois, ou de extensão sem stack conhecido →
  ignorado pela verificação (conta como verificado).
- Vários projetos tocados no mesmo turno (ex.: um .NET e um Node) → cada um verificado; o resumo
  junta as falhas dentro do limite de 30 linhas.
- Saída do verificador gigante ou com caracteres de controle → capturada com teto e resumida.
- Identificador de sessão com caracteres de caminho → nada é gravado (fail-open).
- Edição feita por comando de shell (sem ferramenta de edição) → não é rastreada (limitação
  conhecida, documentada).
- O usuário desliga o verify-gate ou o lembrete na config → comportamento desligado, sem erro.
- Tempo total do verificador maior que o limite → processo e filhos encerrados; turno liberado com
  aviso; não conta como rodada.
- Prompt que é um comando slash (`/…`) → não dispara lembrete.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (H9): Após cada edição de arquivo pela IA, o sistema MUST registrar o caminho do
  arquivo na lista de alterações da sessão, sem bloquear e sem saída para a IA.
- **FR-002** (H10): Ao fim do turno, se houver alterações não verificadas, o sistema MUST rodar o
  verificador de cada stack afetado (typecheck e depois testes) uma vez por fim de turno, dentro do
  tempo configurado (default 180 s).
- **FR-003** (H10): Falha MUST bloquear o fim do turno com resumo de ≤ 30 linhas, só erros, contendo
  o nome do teste ou o erro de compilação.
- **FR-004** (H10): O sistema MUST limitar a `maxRounds` (default 2) bloqueios seguidos por turno;
  a falha seguinte MUST liberar com aviso visível ao usuário, mantendo as alterações pendentes.
- **FR-005** (H10): Verificação aprovada MUST marcar as alterações até ali como verificadas.
- **FR-006** (H10): Ferramenta ausente, tempo esgotado, estado ilegível ou exceção MUST liberar o
  turno e registrar no log (fail-open); tempo esgotado MUST encerrar a árvore de processos.
- **FR-007** (contrato): Cada stack MUST entrar como módulo verificador com as operações detectar,
  typecheck e testes; o núcleo MUST NOT conhecer detalhes de stack. Fases 5 e 7 MUST poder
  estender (adapters, testes afetados) sem mudar o núcleo nem o protocolo de saída.
- **FR-008** (fallback §8.2): Sem testmap, os testes MUST ser os do projeto do arquivo alterado:
  .NET → projeto de teste que referencia o projeto do arquivo (ou o próprio, se for de teste);
  Node/TS → `vitest related`, `jest --findRelatedTests` ou `node --test` do projeto.
- **FR-009** (§8.2): Os comandos por stack MUST ser sobrescrevíveis na config do projeto.
- **FR-010** (H10/H7): Se o marcador de grafo sujo existir, o sistema MUST consumi-lo e disparar a
  atualização do grafo em segundo plano; se o marcador não existir, nada acontece.
- **FR-011** (H11): Prompt com padrão de correção (lista configurável pt/en, sem diferenciar
  maiúsculas) após edição na sessão MUST receber a linha de lembrete; o evento MUST ser registrado
  no log. O lembrete MUST NOT bloquear.
- **FR-012** (§7.6): `deviakit metrics` MUST reportar `verifyRounds` (verificações, falhas pegas,
  corrigidas no turno, liberadas com aviso, tempo esgotado) a partir do log de hooks, e `null`
  quando não houver log.
- **FR-013** (§7.6): A taxa de retrabalho MUST usar a mesma lista de padrões e a mesma função de
  detecção do H11.
- **FR-014** (§7.2): O sistema MUST fornecer `/dk-lesson` (aplica `lesson-loop`) e `/dk-metrics
  [--since 7d]` (chama `deviakit metrics` e formata).
- **FR-015** (§7.3): O sistema MUST fornecer as skills `lesson-loop`, `characterization-test` e
  `assumptions-first`, cada uma com gatilho preciso e corpo ≤ 200 linhas.
- **FR-016** (S4): `lesson-loop` MUST registrar cada lição em `.deviakit/lessons.md` no formato de
  `contracts/lessons-format.md` (consumido pelo session-brief da Fase 4).
- **FR-017**: Toda saída voltada ao usuário MUST estar em pt-BR.

### Key Entities

- **Lista de alterações da sessão**: caminhos editados, em ordem, por sessão; só cresce.
- **Estado de verificação da sessão**: quantas alterações já foram verificadas e a rodada atual.
- **Verificador de stack**: módulo que detecta o projeto de um arquivo e monta os comandos de
  typecheck e testes.
- **Entrada do log de hooks**: registro de cada decisão (bloqueio, aprovação, aviso, lembrete).
- **Lição**: data, classe, título, causa raiz, onde foi aplicada, escopo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Na fixture Node com teste quebrado, 100% das execuções: bloqueia com ≤ 30 linhas e o
  nome do teste; libera após correção; libera com aviso na 3ª falha seguida.
- **SC-002**: Fim de turno sem alterações pendentes termina em ≤ 300 ms p95 no Linux do CI
  (≤ 600 ms no Windows, mesmo desvio aceito na Fase 1).
- **SC-003**: Sobre log de fixture, `verifyRounds` e `rework` batem exatamente com as contagens
  conhecidas.
- **SC-004**: As 3 skills e 2 comandos passam nos testes de formato e higiene.
- **SC-005 (MANUAL)**: Em 2 semanas de uso real, a taxa de retrabalho cai vs baseline **ou** o
  relatório mostra ≥ 1 falha pega pelo verify-gate antes do usuário.

## Assumptions

- Fases 0–1 prontas (runtime de hooks, config em camadas, `hooks.log`, `deviakit metrics`).
- O evento de fim de turno do Claude Code informa se já está continuando por causa de um bloqueio
  anterior (`stop_hook_active`, verificado na doc oficial em 2026-11-23; ver `research.md` D2).
- O plugin `deviakit-core` é instalado de marketplace local (carregado no lugar), o que permite ao
  comando `/dk-metrics` achar o CLI do kit (ver `research.md` D9).
- Edições por shell não são rastreadas nesta fase.
- `home/CLAUDE.md` pertence à Fase 2; esta fase não o edita (as skills se ativam pela descrição).
- H7 (marcador de grafo sujo) é da Fase 4; aqui só se consome o marcador se existir.
