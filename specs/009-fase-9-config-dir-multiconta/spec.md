# Feature Specification: Fase 9 — Diretório de config do Claude (CLAUDE_CONFIG_DIR) e várias contas

**Feature Branch**: `feat/fase-9`

**Created**: 2026-12-03

**Status**: Draft

**Input**: `.superpowers/sdd/fase-9/BRIEF.md` (escopo e decisões 1–6 do orquestrador). Pesquisa sobre como o
Claude Code resolve a pasta de config e o `.claude.json`: [research.md](research.md) R1–R3.

## Contexto

Hoje o kit monta `<home>/.claude` direto em 15 arquivos de `cli/src` e `plugins/deviakit-core/hooks` e lê sempre
`<home>/.claude.json`. Quem usa várias contas roda o Claude Code com `CLAUDE_CONFIG_DIR=<dir>` (ex.: `~/.claude-acme`,
`~/.claude-acme-alt`), e o install grava na pasta errada, os plugins vão para a conta errada e os hooks leem log,
config e marcadores da pasta errada.

Layout de referência (nomes genéricos): várias pastas de config, cada uma com credenciais e `.claude.json` próprios;
itens compartilháveis são links (junction no Windows, symlink no Unix) para uma pasta base comum (ex.: `~/.claude-shared`),
que **não** é uma pasta de config.

**Adendo do usuário (2026-12-03)**: as contas devem ser **idênticas**; só a assinatura muda, para continuar um projeto de
onde parou trocando de conta. Lista de compartilhados recomendada: `settings.json`, `hooks/`, `skills/`, `rules/`, `agents/`,
`commands/`, `projects/`, **`CLAUDE.md`, `RTK.md`, `output-styles/`, `statusline/` e a raiz de plugins** (plugins de escopo
user e os MCPs que vêm deles iguais nas contas; forma recomendada em research R5). Por conta, nunca compartilhado: credenciais
e `.claude.json` (estado da conta, MCP de escopo user). MCP avulso do usuário é replicado entre contas por um comando do kit
(US7); o `doctor` multi-conta avisa quando as contas divergem (US8). O kit continua **sem** criar ou mexer nos links.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Instalar na conta certa (Priority: P1) 🎯 MVP

O usuário roda o Claude Code com `CLAUDE_CONFIG_DIR` apontando para a pasta da conta. Ao rodar `deviakit install`
(ou `sync`, `uninstall`, `doctor`) nesse shell, ou passando `--config-dir <dir>`, o kit grava, lê e faz backup na
pasta dessa conta, e os comandos `claude plugin …`/`claude mcp …` afetam essa conta.

**Why this priority**: sem isso o install é inútil para quem tem mais de uma conta (cai em `~/.claude`).

**Independent Test**: install/doctor/uninstall contra HOME temporário com pasta `Acme` fora de `<home>/.claude`,
runner falso registrando o env de cada chamada ao `claude`.

**Acceptance Scenarios**:

1. **Given** `--config-dir <tmp>/.claude-acme`, **When** `install`, **Then** `CLAUDE.md`, `settings.json`,
   `output-styles/`, `statusline/`, `rules/deviakit/`, `backups/deviakit-*` e `deviakit/install-state.json` ficam em
   `<tmp>/.claude-acme/` e nada é criado em `<tmp>/.claude/`.
2. **Given** env `CLAUDE_CONFIG_DIR=<tmp>/.claude-acme` e sem `--config-dir` nem `--home`, **When** `install`, **Then**
   mesmo resultado do cenário 1.
3. **Given** `--config-dir A` e env `CLAUDE_CONFIG_DIR=B`, **When** `install`, **Then** vale `A` (flag > env).
4. **Given** nada definido, **When** `install`, **Then** comportamento atual (`<home>/.claude` e `<home>/.claude.json`),
   byte a byte igual ao da Fase 8.
5. **Given** conta explícita, **When** o install chama `claude plugin install|enable|disable|update`,
   `claude plugin marketplace add|update|list` ou `claude mcp remove`, **Then** cada chamada recebe
   `CLAUDE_CONFIG_DIR=<dir da conta>` no env; na conta padrão a variável é **removida** do env do subprocesso.
6. **Given** `--home <tmp>` sem `--config-dir` e o shell com `CLAUDE_CONFIG_DIR` real, **When** qualquer comando,
   **Then** o env é ignorado e vale `<tmp>/.claude` (sandbox de teste nunca vaza para a conta real).
7. **Given** `--config-dir` apontando para pasta inexistente ou que não parece config do Claude (ex.: a pasta
   compartilhada), **When** `install`/`sync`, **Then** aborta antes de qualquer escrita com mensagem dizendo como
   inicializar a conta.

---

### User Story 2 - `.claude.json` da conta certa (Priority: P1)

O kit lê e altera `mcpServers` de escopo user (backup, restore, `llm-bridge` legado, checks de duplicata do doctor)
no mesmo arquivo que o Claude Code usa para aquela conta.

**Why this priority**: ler o `.claude.json` de outra conta remove/duplica MCP da conta errada.

**Independent Test**: função única de resolução testada em tabela; backup/doctor contra HOME temporário com
`.claude.json` só em um dos lugares.

**Acceptance Scenarios**:

1. **Given** conta explícita `<dir>` (flag ou env) diferente de `<home>/.claude`, **Then** o arquivo é
   `<dir>/.claude.json`, exista ou não; `<home>/.claude.json` não é lido.
2. **Given** conta padrão (nada definido, ou `--config-dir` textualmente igual a `<home>/.claude`), **Then** o arquivo é
   `<home>/.claude.json`.
3. **Given** conta explícita sem `<dir>/.claude.json`, **When** `install`, **Then** backup registra `mcpServers: 'no-file'`
   e nada falha; `doctor` não acusa duplicata por causa de `<home>/.claude.json`.
4. **Given** `<dir>/.claude.json` inválido, **When** `install`, **Then** aborta sem efeito colateral (regra atual, agora
   no arquivo da conta).

---

### User Story 3 - Várias contas num install (Priority: P1)

O usuário roda `deviakit install --config-dir ~/.claude-acme --config-dir ~/.claude-acme-alt` e as duas contas
ficam prontas, com os arquivos compartilhados (via link) gravados uma vez só.

**Why this priority**: é o aceite da fase e o caso real do usuário.

**Independent Test**: HOME temporário com duas pastas de conta e uma pasta base com `settings.json` e `rules/`
linkados nas duas (junction/symlink, `skip` em EPERM).

**Acceptance Scenarios**:

1. **Given** duas contas com `settings.json` e `rules/` linkados para a mesma pasta base, **When** install com as duas,
   **Then** a primeira conta grava (`✓`) e a segunda reporta `inalterado` para os mesmos alvos reais; o arquivo real é
   escrito uma vez; os links continuam links.
2. **Given** `CLAUDE.md` (compartilhado por link ou próprio de cada conta) diferente do kit, **When** install, **Then** cada
   conta reporta conflito (arquivo mantido, diff mostrado), sem sobrescrever.
3. **Given** duas contas, **Then** plugins, marketplaces e o passo `llm-bridge` rodam **por conta** (com o env de cada uma);
   com raiz de plugins compartilhada, a segunda conta vê os plugins já instalados e não repete a instalação; backup,
   `install-state.json` e `sync-state.json` existem em `<dir>/deviakit/` e `<dir>/backups/` de cada conta.
4. **Given** duas contas, **When** install, **Then** os backups de **todas** as contas são criados antes da primeira
   escrita em qualquer conta (o backup da segunda nunca captura arquivo já alterado pela primeira).
5. **Given** a saída do install/sync/doctor com mais de uma conta, **Then** cada bloco começa com
   `conta: <dir>` (caminho sanitizado) e o resumo final soma as falhas de todas.
6. **Given** a mesma pasta passada duas vezes (mesmo caminho resolvido), **Then** é processada uma vez.

---

### User Story 4 - Desinstalar uma conta sem quebrar a outra (Priority: P2)

O usuário desinstala o kit de uma conta enquanto a outra continua usando os mesmos arquivos reais compartilhados.

**Why this priority**: evita apagar/reverter arquivo que a outra conta ainda usa (decisão 4).

**Independent Test**: duas contas instaladas com item compartilhado; uninstall de uma, depois da outra.

**Acceptance Scenarios**:

1. **Given** A e B instaladas e `settings.json`/`rules/deviakit` compartilhados, **When** `uninstall --config-dir A`,
   **Then** os itens compartilhados com B ficam intactos e cada um gera `⚠ compartilhado` citando B; itens só de A
   (ex.: `CLAUDE.md` próprio) são restaurados; plugins/marketplaces de A são removidos.
2. **Given** depois `uninstall --config-dir B` (última conta que usa o alvo), **Then** os itens compartilhados voltam ao
   conteúdo **original** (o do backup mais antigo entre as contas que os registraram), não ao estado já alterado pelo kit.
3. **Given** `uninstall --config-dir A --config-dir B` numa chamada, **Then** o resultado final é igual ao de (1)+(2).
4. **Given** conta cujo par registrado não tem mais `install-state.json` (já desinstalado ou pasta apagada), **Then** o par
   é ignorado e o item é restaurado normalmente.
5. **Given** A e B com a mesma raiz de plugins (link ou `CLAUDE_CODE_PLUGIN_CACHE_DIR`), **When** `uninstall --config-dir A`
   com B ativa, **Then** `claude plugin uninstall`/`marketplace remove`/`plugin enable` **não** rodam para A (avisam
   `⚠ compartilhado`), porque removeriam o plugin de B; rodam no uninstall da última conta.

---

### User Story 5 - Hooks usam a pasta da sessão (Priority: P2)

Numa sessão aberta com `CLAUDE_CONFIG_DIR=<dir>`, os hooks gravam `hooks.log`, estado por sessão e leem
`config.json` e o marcador `serena-off` em `<dir>/deviakit/`, não em `~/.claude/deviakit/`.

**Why this priority**: sem isso o log e as métricas de uma conta se misturam e o `serena-off` de uma conta não vale.

**Independent Test**: hooks executados por `spawnSync` com `CLAUDE_CONFIG_DIR` temporário e sem `DEVIAKIT_HOME`.

**Acceptance Scenarios**:

1. **Given** env `CLAUDE_CONFIG_DIR=<tmp>/.claude-acme` (sem `DEVIAKIT_HOME`), **When** um hook roda, **Then** a linha de log
   vai para `<tmp>/.claude-acme/deviakit/logs/hooks.log`.
2. **Given** `<dir>/deviakit/serena-off` ou o legado `<dir>/hooks/.serena-off`, **Then** os guards de símbolo liberam.
3. **Given** `DEVIAKIT_HOME=<tmp>` (testes), **Then** vale `<tmp>/.claude` mesmo que `CLAUDE_CONFIG_DIR` esteja no env.
4. **Given** nada definido, **Then** `~/.claude/deviakit` (comportamento atual).
5. **Given** `deviakit metrics` com `--config-dir <dir>` ou env, **Then** lê `<dir>/projects/` e `<dir>/deviakit/logs/hooks.log`.

---

### User Story 6 - Documentação do padrão multi-conta (Priority: P3)

O usuário quer um guia de como montar várias contas com pasta base compartilhada e como rodar o kit nelas.

**Acceptance Scenarios**:

1. **Given** `docs/components/multi-account.md`, **Then** explica `CLAUDE_CONFIG_DIR`, onde fica o `.claude.json` (R1),
   o padrão recomendado com a lista completa de compartilhados do adendo (inclui `CLAUDE.md`, `RTK.md`, `output-styles/`,
   `statusline/` e a raiz de plugins pela forma de R5), o que **não** compartilhar (credenciais, `.claude.json`, `plugins/synced`),
   como replicar MCP avulso (`deviakit mcp sync`), que o kit não cria nem gerencia os links, o install com `--config-dir`
   repetido, o `doctor` multi-conta e o uninstall por conta.
2. **Given** README e `docs/components/hooks.md`, **Then** citam `--config-dir`, `deviakit mcp sync` e a pasta de sessão dos hooks.

---

### User Story 7 - Replicar MCP avulso entre contas (Priority: P2)

MCP de escopo user mora no `.claude.json` de cada conta (não dá para linkar). O usuário quer, depois de adicionar um MCP
avulso numa conta, copiá-lo para as outras sem reconfigurar à mão e sem espalhar segredo.

**Why this priority**: sem isso as contas não ficam idênticas; MCP de plugin já resolve o caso do kit.

**Independent Test**: `.claude.json` de origem e destino em HOME temporário; runner falso registrando as chamadas
`claude mcp add-json` com o env da conta destino.

**Acceptance Scenarios**:

1. **Given** origem com `mcpServers.acme` (sem segredo inline) e destino sem ele, **When**
   `deviakit mcp sync --from A --to B`, **Then** o destino ganha `acme` com a mesma definição, por `claude mcp add-json acme
   '<json>' --scope user` com `CLAUDE_CONFIG_DIR=B`, e antes disso o `mcpServers` atual de B é salvo em
   `B/backups/mcp-sync-<timestamp>/`.
2. **Given** servidor com valor literal em `env`/`headers` cujo nome parece segredo (`key`, `token`, `secret`, `password`,
   `auth`, `bearer`) e que não é referência `${VAR}`, **Then** não é copiado; `⚠` cita servidor e campo (nunca o valor) e
   sugere trocar por `${VAR}`.
3. **Given** mesmo nome nos dois com definição diferente, **Then** mantém o destino e avisa; `--overwrite` substitui.
4. **Given** mesmo nome e mesma definição, **Then** `inalterado`. **Given** `--dry-run`, **Then** só relata.
5. **Given** `--to` repetido, **Then** replica para cada destino; nada é removido do destino (só acrescenta/atualiza).
6. **Given** MCP de escopo local/projeto (`projects[*].mcpServers`), **Then** é ignorado (fora do escopo).

---

### User Story 8 - Doctor multi-conta aponta divergência (Priority: P2)

Com mais de um `--config-dir`, o `doctor` avisa o que deveria ser igual entre as contas e não é.

**Independent Test**: duas contas em HOME temporário com itens linkados e itens divergentes; runner falso com
`plugin list` diferente por conta.

**Acceptance Scenarios**:

1. **Given** item da lista de compartilhados com caminho real diferente **e** conteúdo diferente entre as contas, **Then**
   `⚠ shared-drift:<item>` citando as contas; caminho real diferente com conteúdo igual → `✓` com nota "cópia, não link".
2. **Given** plugin habilitado numa conta e ausente/desabilitado na outra, **Then** `⚠ plugin-drift:<id>`.
3. **Given** MCP de escopo user presente numa conta e ausente na outra, **Then** `⚠ mcp-drift:<nome>` com a dica
   `deviakit mcp sync --from <tem> --to <falta>`.
4. **Given** uma conta só, **Then** nenhum check de divergência roda (saída atual).

### Edge Cases

- `CLAUDE_CONFIG_DIR` com `~` no início ou relativo: `~` expande para o home; relativo resolve contra o cwd; vazio = ausente.
- Pasta de config que é ela mesma um link (ex.: `~/.claude` → `~/.claude-acme-alt`): conta padrão continua usando
  `<home>/.claude.json`; `--config-dir ~/.claude-acme-alt` usa `<dir>/.claude.json` (igual ao Claude Code, que decide
  pelo caminho da variável, não pelo realpath). As duas formas são contas diferentes para o kit.
- Item compartilhado é link quebrado: falha registrada por arquivo e o resto segue (regra da Fase 8).
- `statusLine` no `settings.json` compartilhado: o comando não pode fixar `$HOME/.claude` (aponta para a conta errada
  ou para pasta inexistente); MUST usar a pasta da sessão.
- Duas contas com `settings.json` **não** compartilhado: cada uma recebe o merge normalmente.
- `--config-dir` em `init`/`metrics`: aceito uma vez só; repetir é erro de uso.
- Uninstall de conta sem `install-state.json`: regra atual (aborta e lista backups).

## Requirements *(mandatory)*

### Functional Requirements

**Resolução da pasta de config (decisão 1)**

- **FR-001**: MUST existir **uma** função de resolução usada por install, sync, uninstall, doctor, metrics, init, index,
  testmap/tests-for e pelos hooks: `--config-dir <dir>` > env `CLAUDE_CONFIG_DIR` > `<home>/.claude`.
- **FR-002**: `--home` continua existindo; quando `--home` (CLI) ou `DEVIAKIT_HOME` (hooks e comandos de projeto) é
  definido explicitamente, o env `CLAUDE_CONFIG_DIR` MUST ser ignorado (sandbox de teste); `--config-dir` continua valendo.
- **FR-003**: `--config-dir` MUST ser repetível em install, sync, uninstall e doctor; caminhos iguais após resolução
  MUST ser deduplicados; em `init` e `metrics` MUST ser aceito no máximo uma vez.
- **FR-004**: Conta explícita MUST existir e parecer pasta de config do Claude (contém ao menos um de
  `.credentials.json`, `.claude.json`, `plugins/`, `projects/`, `history.jsonl`, `sessions/` — **e** não é só a pasta base:
  `.credentials.json`, `.claude.json` ou `plugins/` presentes); senão install/sync/uninstall/doctor MUST abortar antes de
  escrever, com dica `CLAUDE_CONFIG_DIR=<dir> claude` + `/login`. A conta padrão mantém o comportamento atual (pode não existir).

**`.claude.json` (decisão 2)**

- **FR-005**: MUST existir uma função única e testada: conta explícita cujo caminho resolvido é diferente de
  `<home>/.claude` → `<dir>/.claude.json`; conta padrão → `<home>/.claude.json`. Sem fallback entre os dois.
- **FR-006**: validate, backup/restore de `mcpServers`, passo `llm-bridge` e os checks `dup-mcp:*` do doctor MUST usar
  essa função.

**Subprocessos `claude` (decisão 3)**

- **FR-007**: Toda chamada ao CLI `claude` feita pelo kit (install/sync/uninstall/doctor/init) MUST receber o env da conta:
  conta explícita → `CLAUDE_CONFIG_DIR=<dir>`; conta padrão → env sem `CLAUDE_CONFIG_DIR`.

**Várias contas (decisão 4)**

- **FR-008**: Install/sync com N contas MUST validar todas, depois criar o backup de todas, depois aplicar conta a conta
  (home, settings, plugins, estado, doctor) na ordem dos argumentos.
- **FR-009**: Arquivos do kit MUST ser gravados através dos links (sem substituir link); um alvo real já igual ao kit MUST
  ser reportado `inalterado` (sem regravar).
- **FR-010**: Plugins, marketplaces, `llm-bridge` e `.claude.json` MUST ser tratados por conta; backup,
  `install-state.json`, `sync-state.json` e `kitHome` (`<dir>/deviakit/`) MUST ser por conta.
- **FR-011**: `install-state.json` MUST registrar `configDir`, `peers` (as outras contas instaladas junto ou antes, união
  entre execuções) e `sharedItems`: para cada item do backup cujo caminho real está fora da pasta da conta,
  `{ item, realPath, originBackup }`, onde `originBackup` é o backup que guarda o conteúdo original (o de outra conta que
  já registrou o mesmo `realPath`, se houver; senão o desta conta).
- **FR-012**: Uninstall de uma conta MUST NOT restaurar nem remover item compartilhado enquanto algum par com
  `install-state.json` presente registrar o mesmo `realPath`; MUST avisar `⚠ compartilhado` com o par. Quando nenhum par
  ativo o usa, MUST restaurar a partir de `originBackup`. Itens não compartilhados seguem a regra atual.

- **FR-012a**: Raiz de plugins compartilhada = `realpath(<A>/plugins)` igual ao de um par ativo, ou `CLAUDE_CODE_PLUGIN_CACHE_DIR`
  igual no env das duas contas. Nesse caso o uninstall de A MUST NOT rodar `plugin uninstall`, `marketplace remove` nem
  `plugin enable` (retire) enquanto houver par ativo; MUST avisar `⚠ compartilhado` e transferir esses ids para o
  `install-state.json` do par ativo (união em `pluginsInstalled`/`marketplacesAdded`/`retired`), para que o uninstall da
  última conta os desfaça.

**MCP entre contas (adendo b)**

- **FR-020**: Novo comando `deviakit mcp sync --from <dir> --to <dir> [--to <dir>…] [--dry-run] [--overwrite] [--only <nome>]`
  MUST replicar o `mcpServers` de escopo user do `.claude.json` da conta origem (FR-005) para cada destino, por
  `claude mcp add-json <nome> <json> --scope user` com o env da conta destino (FR-007).
- **FR-021**: Antes da primeira escrita num destino, MUST salvar o `mcpServers` atual dele em
  `<to>/backups/mcp-sync-<timestamp>/claude.json.mcpServers.json` (ou `no-file`); nada é removido do destino.
- **FR-022**: Servidor com valor literal com cara de segredo em `env`, `headers` ou `args` (nome de chave casando
  `/key|token|secret|passw|auth|bearer|cookie/i`, ou valor começando com `Bearer `) que não seja referência `${VAR}` MUST NOT
  ser copiado; o aviso cita servidor e campo, nunca o valor (saída passa pelo sanitizador).
- **FR-023**: Mesmo nome com definição diferente → mantém e avisa (`--overwrite` substitui via `claude mcp remove` +
  `add-json`); igual → `inalterado`; `projects[*].mcpServers` ignorado; `--from` igual a `--to` é erro de uso.
- **FR-024**: Compartilhar MCP por `managed-mcp.json` ou `managedMcpServers` MUST NOT ser usado nem recomendado (research R6:
  exclusivo/admin/só HTTP).

**Doctor multi-conta (adendo c)**

- **FR-025**: Com 2+ contas, o `doctor` MUST rodar os checks de cada conta e, ao fim, um bloco `contas:` com
  `shared-drift:<item>` para cada item da lista de compartilhados (`CLAUDE.md`, `RTK.md`, `settings.json`, `output-styles`,
  `statusline`, `hooks`, `skills`, `rules`, `agents`, `commands`, `projects`, `plugins`) cujo realpath difere entre contas e
  cujo conteúdo difere (hash de arquivo, ou de árvore para pastas, com teto de 2000 arquivos; `projects` e `plugins`
  comparados só por realpath e, para `plugins`, pelo `plugin list`). Status `warn`, nunca `fail`.
- **FR-026**: MUST avisar `plugin-drift:<id>` (habilitado em uma conta, ausente/desabilitado em outra, pelo
  `claude plugin list --json` de cada conta) e `mcp-drift:<nome>` (`mcpServers` de escopo user presente em uma e ausente em
  outra), com a dica do `deviakit mcp sync`.

**Hooks em runtime (decisão 5)**

- **FR-013**: Hooks MUST resolver a pasta da sessão: `DEVIAKIT_HOME` definido → `<DEVIAKIT_HOME>/.claude`; senão
  `CLAUDE_CONFIG_DIR`; senão `~/.claude`. `kitHome` = `<pasta>/deviakit`; `hooks.log`, `state/`, `config.json`,
  `serena-off` usam esse `kitHome`.
- **FR-014**: O marcador legado `<pasta>/hooks/.serena-off` MUST continuar aceito.
- **FR-015**: O comando de `statusLine` do fragmento MUST resolver a pasta da sessão
  (`${CLAUDE_CONFIG_DIR:-$HOME/.claude}`) e o merge MUST atualizar o valor antigo do kit; o check `statusline` do doctor
  MUST olhar a pasta da conta.

**Fora do escopo e docs (decisão 6)**

- **FR-016**: O kit MUST NOT criar, trocar nem remover links da pasta base compartilhada.
- **FR-017**: `docs/components/multi-account.md` MUST documentar o padrão (US6) com a lista de compartilhados do adendo e a
  forma recomendada para plugins (R5); README e `hooks.md` MUST citar `--config-dir`, `deviakit mcp sync` e a pasta de sessão.

**Compatibilidade e restrições**

- **FR-018**: Sem `--config-dir` e sem `CLAUDE_CONFIG_DIR`, todo comportamento MUST ficar idêntico ao da Fase 8 (a suíte
  atual passa sem mudar asserções além das de assinatura interna).
- **FR-019**: Mensagens e `doctor` MUST sanitizar caminhos (sem nome de usuário); fixtures só com `Acme`; Node ≥ 20 sem
  deps; hooks fail-open; `npm test` verde; sem GitHub Actions.

### Key Entities

- **Conta (ConfigTarget)**: `{ dir, home, explicit, claudeJson, kitHome, childEnv }`; `explicit` = veio de flag/env e difere
  de `<home>/.claude`.
- **Item compartilhado**: item do backup cujo realpath sai da pasta da conta; registrado em `sharedItems`.
- **Par (peer)**: outra conta registrada no `install-state.json`; ativo se o `install-state.json` dela existe.
- **Servidor MCP de escopo user**: entrada de topo em `mcpServers` do `.claude.json` da conta; replicável por `mcp sync` se não tiver segredo literal.
- **Divergência (drift)**: item compartilhável, plugin ou MCP que difere entre contas; sempre `warn`.
- **Raiz de plugins**: `<dir>/plugins` ou `CLAUDE_CODE_PLUGIN_CACHE_DIR`; compartilhada quando o realpath ou a variável coincidem.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Com conta explícita, 0 arquivos criados ou alterados em `<home>/.claude` e `<home>/.claude.json` em
  install → sync → uninstall (teste com árvore antes/depois).
- **SC-002**: 100% das chamadas ao `claude` feitas pelo kit carregam o env da conta alvo (runner falso, todas as chamadas).
- **SC-003**: Install com 2 contas que compartilham `settings.json` e `rules/` grava cada alvo real 1 vez (mtime/hash e
  relatório `inalterado` na segunda), e os links seguem links.
- **SC-004**: Uninstall de A com B ativa deixa os arquivos compartilhados byte-idênticos; uninstall de B depois devolve o
  original byte-idêntico ao de antes do primeiro install.
- **SC-004a**: `mcp sync` copia 100% dos servidores sem segredo inline e 0 com segredo inline; nenhum valor de segredo aparece
  na saída (teste procura o valor da fixture na saída e falha se achar).
- **SC-004b**: Doctor com 2 contas acusa 100% das divergências semeadas na fixture (item, plugin, MCP) e 0 falsos `warn` quando
  as contas compartilham tudo por link.
- **SC-005**: Sem flag/env, a suíte da Fase 8 passa (comportamento padrão inalterado); `npm test` verde em Windows e Linux.
- **SC-006** (manual, T-final): install real com `--config-dir ~/.claude-personal --config-dir ~/.claude-alt`: `doctor` verde
  nas duas; arquivos compartilhados gravados uma vez; `CLAUDE.md` diferente do kit mantido (conflito avisado, não
  sobrescrito); `doctor --config-dir A --config-dir B` sem `shared-drift`/`plugin-drift` depois que o usuário montar os links
  do adendo; `deviakit mcp sync` replica um MCP avulso de teste.

## Assumptions

- Regra do `.claude.json` (FR-005) vem da doc oficial (research R1, confiança alta para "segue `CLAUDE_CONFIG_DIR`");
  a evidência local é parcial (uma conta com `<dir>/.claude.json`, outra sem) e será conferida no aceite manual.
- O Claude Code repassa seu env (incluindo `CLAUDE_CONFIG_DIR` vindo do shell) aos processos de hook (confiança média,
  R3); se a variável vier só do bloco `env` do `settings.json`, o hook pode não vê-la — documentado como limitação.
- `DEVIAKIT_HOME` é variável de teste/override; não há uso de produção que dependa de ela vencer `CLAUDE_CONFIG_DIR` de
  outro modo.
- O CLI `claude` executado com `CLAUDE_CONFIG_DIR` instala plugins/marketplaces em `<dir>/plugins` e grava
  `enabledPlugins` no `settings.json` da conta (que pode ser o compartilhado) — R3.

### Decisões em aberto para o usuário (padrão adotado entre parênteses)

1. `--home`/`DEVIAKIT_HOME` explícitos anulam `CLAUDE_CONFIG_DIR` (adotado: sim, para teste nunca vazar para conta real).
2. Restaurar item compartilhado só na última conta, a partir do backup original (adotado); alternativa mais simples:
   nunca restaurar item compartilhado, só avisar.
3. Mudar o `statusLine` do fragmento para `${CLAUDE_CONFIG_DIR:-$HOME/.claude}` (adotado; depende de o Claude Code
   rodar o comando num shell POSIX também no Windows, como já faz com `$HOME`).
4. Raiz de plugins compartilhada: recomendar `CLAUDE_CODE_PLUGIN_CACHE_DIR=<pasta base>/plugins` em vez de linkar `plugins/`
   inteiro (adotado na doc, research R5: o link mistura `plugins/synced/`, que é por conta claude.ai). O kit suporta as duas
   formas (FR-012a, FR-025).
5. `mcp sync` escreve via `claude mcp add-json` (adotado; respeita a trava do `.claude.json` com sessão aberta) em vez de
   editar o JSON direto.
