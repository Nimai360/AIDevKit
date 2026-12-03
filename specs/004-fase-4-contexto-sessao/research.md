# Research — Fase 4 (decisões e evidências)

Evidências coletadas em 2026-11-23 nesta máquina (Windows, Git Bash) e na documentação oficial
(`code.claude.com/docs`). Onde há suposição, está marcada **SUPOSIÇÃO** e vira teste ou tarefa MANUAL.

## D1 — Q8: dossiês versionados ou locais?

**Decisão**: **locais (ignorados pelo git) por padrão**; opt-in `dossier.versioned: true` em
`.deviakit/config.json`. `active-dossier` é SEMPRE ignorado (ponteiro por desenvolvedor).

**Porquê**: o dossiê é estado vivo por sessão (tarefa atual, próximo passo, arquivos tocados) e muda a
cada etapa; versionado, polui o histórico, gera conflito de merge entre branches e mistura WIP de uma
pessoa com o da outra. O ganho medido da fase (retomar após `/clear`) é na mesma máquina, onde o
arquivo local basta. Quem quer passar o bastão ao time liga a flag e o `init` troca o bloco do
`.gitignore` (o bloco é derivado da config, logo reversível e idempotente). A spec do Spec Kit já é o
registro durável (objetivo e requisitos); o dossiê só a referencia.

**Impacto na spec de design**: §8 (árvore de `.deviakit/`) e §13 Q8 passam a "resolvido: ignorado por
padrão, `dossier.versioned` para versionar".

## D2 — Serena no `.mcp.json` do projeto (comando exato)

**Decisão**:

```json
"serena": {
  "type": "stdio",
  "command": "serena",
  "args": ["start-mcp-server", "--context", "claude-code", "--project-from-cwd"],
  "env": {}
}
```

**Evidência** (`serena 2.0.0.dev0`):
- `serena start-mcp-server --help` lista `--project`, `--context [default: desktop-app]` e
  `--project-from-cwd` ("Intended for CLI-based agents like Claude Code").
- `serena context list` inclui `claude-code`; **não** inclui `ide-assistant` (usado nos `.mcp.json`
  antigos desta máquina) — nome mudou entre versões, então não o replicamos.
- Handshake `initialize` real com exatamente esses args devolveu `{ ok: true, serverName: 'Serena' }`
  (`cli/src/lib/mcp-handshake.mjs`, timeout 90 s na 1ª subida).
- `--project-from-cwd` evita depender de `--project .` resolver contra o cwd do processo e funciona
  quando o Claude Code é aberto em subpasta (procura `.serena/project.yml` ou `.git` acima).
- Também existe `serena setup claude-code` (registra o MCP no scope do usuário). **Rejeitado**:
  escreve em `~/.claude.json` (global), contra a spec (§7.5: Serena é por projeto) e fora da
  idempotência do `.mcp.json` versionável.

**Risco**: o manifest fixa serena `1.6.2.dev0` (mínimo, comparação `>=`); a máquina tem `2.0.0.dev0` (resolvido por T023: pin corrigido; ver "Reconciliação").
`--project-from-cwd` e `claude-code` podem não existir em 1.x. Mitigação: o passo `serena` roda
`serena start-mcp-server --help` (read-only) e só grava a entrada se a saída contém
`--project-from-cwd`; senão ⚠ com instrução. Teste com saída gravada.

`.serena/project.yml`: `serena project create <root> --language <langs>` (verificado: cria
`project.yml` + `project.local.yml`; 2ª chamada falha com "already exists", por isso o passo só roda
quando o arquivo falta). Mapa stack→linguagem Serena: `dotnet→csharp`, `ts→typescript`; sem stack
detectado, omite `--language` (Serena infere).

## D3 — Graphify no init (comandos verificados)

Testado em repositório git temporário com `graphify 0.9.65`:

| Comando | Resultado |
|---|---|
| `graphify install --project` | Escreve `.claude/settings.json` (hooks PreToolUse `graphify hook-guard`), `.claude/skills/graphify/**`, `.claude/CLAUDE.md` e acrescenta seção `## graphify` ao `CLAUDE.md` da raiz. **Faz merge**: preservou `enabledPlugins` e o texto prévio do `CLAUDE.md`. 2ª execução: arquivos byte-idênticos. |
| `graphify extract . --code-only` e `graphify . --code-only` | Equivalentes; geram `graphify-out/graph.json` sem chave de API. Reexecução muda `graphify-out/cache/stat-index.json`. |
| `graphify hook install` | Instala `post-commit`/`post-checkout` e registra merge driver (`.gitattributes`). **Fora de repositório git: traceback** `RuntimeError: No git repository found` (e o exit do pipeline mascara). |

**Decisões**: (a) rodar `install --project` só se `.claude/skills/graphify/SKILL.md` falta; (b) rodar
`extract` só se `graphify-out/graph.json` falta (atualização é do H10/hook de commit, não do init);
(c) `hook install` só se `graphify hook status` (read-only, exit 0 sempre) imprime `post-commit: not installed`
(fora de git imprime `Not in a git repository.` → ⚠ e pula; verificado). Com `post-commit` do usuário já
existente, `hook install` faz **append** (marcador `# graphify-hook-start`), sem sobrescrever — verificado;
(d) usar o subcomando documentado `extract` (a spec/CLAUDE.md global usam a forma `graphify . --code-only`;
ambas funcionam, `extract` é a que aparece no `--help`); (e) ignorar `graphify-out/cache/` no bloco do
`.gitignore` (muda a cada execução); (f) ordem: `plugins` (20) antes de `graphify` (40) — o merge do
graphify preserva `enabledPlugins`, e o nosso escritor preserva `hooks`; teste cobre os dois sentidos.
Timeout do `extract`: 10 min (constante; repositório grande).

**Risco**: formato/efeitos do `graphify install --project` mudam entre versões. Mitigação: o teste de
integração real (skip se graphify ausente) roda `init` 2× e compara hash.

## D4 — Plugins de adapter no escopo do projeto

**Evidência**: `claude plugin install --help` (2.1.306): `-s, --scope <user|project|local>`;
`claude plugin list --json` traz `id, scope, enabled, projectEnabled, installPath`; doc de plugins:
"Project scope: enabled for everyone who works in this repository, through the committed
`.claude/settings.json`. Each collaborator still installs it on their own machine".

**Decisão**: para cada plugin do manifest com `enableWhen: "stack:<x>"` onde `<x>` foi detectado:
1. se `plugins/<nome>/` não existe no kit → ⚠ "adapter ainda não disponível" (Fase 5 os cria);
2. se `enabledPlugins[id] === true` em `<root>/.claude/settings.json` → ✓ inalterado;
3. senão `claude plugin install <id> --scope project` (cwd = root); sucesso → verifica o arquivo;
   `claude` ausente → grava `enabledPlugins` direto (escritor que preserva formato) + ⚠ "instale com
   claude plugin install". Falha de execução → ✗.

Uso do CLI em vez de escrita direta segue a decisão Q5 (mantém `installed_plugins.json` coerente).

**Requer** `createRunner` com opção `cwd` (T001): hoje não existe.

## D5 — SessionStart: contrato do Claude Code

**Evidência** (`code.claude.com/docs/en/hooks`, seção SessionStart): matcher por `source` com valores
`startup`, `resume`, `clear`, `compact` e **`fork`**; payload traz `session_id`, `transcript_path`,
`cwd`, `source`; saída `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"…"}}`
vira system reminder antes do 1º prompt; stdout puro também vira contexto (não misturar com JSON);
string > 10.000 caracteres é salva em arquivo (Claude recebe caminho + prévia de 2.000); exit 2 não
bloqueia. "Escreva como fatos, não instruções imperativas" (defesa contra prompt-injection).

**Decisões**: matcher `startup|resume|clear|compact|fork` (a spec lista 4; `fork` existe e merece o
brief); cap duro de 9.000 caracteres; o texto do brief são fatos ("branch: x"), sem imperativos, exceto
a linha de sugestão de `deviakit init`, escrita como constatação ("projeto sem .deviakit/ — `deviakit
init` prepara o contexto"). O `runHook` existente já emite esse JSON com `decision: 'context'` e
`hookEventName` vindo do payload — **nenhuma mudança em `runtime.mjs`**.

## D6 — Comandos `/dk-*`: `commands/` vs `skills/`

**Evidência** (`plugins/components`): `commands/` é "o formato antigo; skills o substituem em trabalho
novo"; comando vira `/<plugin>:<arquivo>` (ex.: `/deviakit-core:dk-doctor`); mesma frontmatter dos skills.

**Decisão**: seguir a spec (§7.2/§3: `commands/*.md`) — são arquivos finos e já previstos; migrar para
skill é troca mecânica se o Claude Code remover `commands/`. **Risco**: o nome curto `/dk-doctor` pode
exigir o prefixo `/deviakit-core:` (verificação MANUAL em T022). Os comandos não usam a sintaxe de
injeção de shell (`!`); instruem a IA a rodar `deviakit …` via Bash (frontmatter `allowed-tools`
restringe a `Bash(deviakit doctor:*)`).

## D7 — Como o plugin alcança o CLI do kit

Problema: `deviakit` não está no PATH (README usa `node cli/bin/deviakit.mjs`) e o plugin é copiado
para `~/.claude/plugins/cache/...`, então `${CLAUDE_PLUGIN_ROOT}/../../cli` não existe.

**Decisão**: `plugins/deviakit-core/bin/deviakit` (script Node com shebang). Doc: arquivos de `bin/`
entram no PATH do Bash tool enquanto o plugin está habilitado. O shim lê `kitRoot` de
`~/.claude/deviakit/install-state.json` (gravado por `install`, FR-016), com override `DEVIAKIT_CLI`,
e faz `spawn(node, [<kitRoot>/cli/bin/deviakit.mjs, ...args])` herdando stdio/exit code. As Fases 5+
reutilizam o shim para `/dk-flow`, `/dk-impact`, `/dk-metrics`. Windows: o shim roda no Bash tool
(Git Bash lê o shebang); no PowerShell tool o comando é `node "<kitRoot>/cli/bin/deviakit.mjs"`
(documentado no README). Bit executável no Linux: `git update-index --chmod=+x` (T004).

## D8 — `init` como lista de passos plugáveis

**Decisão**: descoberta automática. `cli/src/init/registry.mjs` faz `readdir` de
`cli/src/init/steps/*.mjs`, importa dinamicamente, valida `{id, order, run}` e ordena por `order`
(desempate por `id`). Fases 5/6 só **acrescentam um arquivo** (`steps/index.mjs` order 70;
`steps/speckit.mjs` 45; `steps/docs-ingest.mjs` 46) — nenhuma edição de arquivo compartilhado, logo
sem conflito de merge entre fases. Alternativa rejeitada: array explícito no registry (todo passo novo
edita o mesmo arquivo). `id` duplicado ou módulo inválido → erro claro e `init` aborta antes de escrever.

Falha de um passo (exceção) não derruba os demais: vira ✗ e o exit final é 1.

## D9 — CLI `deviakit dossier` (extensão da spec)

A spec §7.2 diz `/dk-dossier [nome]` "cria/ativa dossiê (skill S2)". Criar arquivo + ponteiro é
determinístico, então fica em **código** (princípio §2.1: lugar mais forte vence; Constituição VII):
`deviakit dossier [nome]`. A skill `feature-dossier` cuida do que exige julgamento (o que registrar,
quando atualizar). Parser/template/slug vivem em `plugins/deviakit-core/hooks/lib/dossier.mjs` porque o
hook H6 (empacotado no plugin) não pode importar de `cli/`, enquanto o CLI pode importar do plugin
(já o faz com `config.mjs`).

## D10 — Idade do grafo no brief

`graph.json` real tem milhares de nós (≈ 9 MB no exemplo da spec §8.1); parsear para ler
`built_at_commit` estoura o orçamento de 1 s do H6. **Decisão**: idade = `mtime` do arquivo;
"desatualizado" quando `mtime < data do commit HEAD` (`git log -1 --format=%ct`). Aproximação
documentada; `graphify update` (H10/hook de commit) renova o mtime.

## D11 — Formato de lições (contrato com a Fase 3)

A Fase 3 fixou o formato em `specs/003-fase-3-feedback-licao/contracts/lessons-format.md` (cabeçalho `## data · classe · título` + 3 bullets). **Decisão**: H6 consome exatamente esse formato (`contracts/lessons-format.md` desta fase só resume o que o parser usa). Divergência futura afeta só `parseLessons` (T005).

## D12 — Marcador de grafo sujo (contrato com a Fase 3)

Spec H7: "Marca 'sujo' em `.deviakit/state/graph-dirty`". Conteúdo: uma linha ISO-8601 da **primeira**
edição desde a última limpeza (não reescreve se existe → custo mínimo de I/O). Presença = sujo. H10
apaga o arquivo depois de `graphify update .`. Só arquivos de código (`isCodeFile` de `guard-common`)
dentro da raiz do projeto marcam; `.md` não muda o grafo `--code-only`.

## D13 — Questões da spec de design nesta fase

- **Q8**: resolvida em D1.
- Spec §8 passo 4 usa `graphify . --code-only`; adotamos `graphify extract . --code-only` (D3).
- Spec §7.2 `/dk-dossier` sem CLI próprio; adicionamos `deviakit dossier` (D9).
- Spec §7.1 H6 matcher de 4 valores; adotamos 5 com `fork` (D5).
- Spec §8 passo 3 não fixa o comando do Serena; fixado em D2 (contexto `claude-code`).

## D14 — Fora do `init`: o que NÃO fazemos

- Não habilitamos nem aprovamos servidores de `.mcp.json` (`enabledMcpjsonServers`): aprovação de MCP
  de repositório é decisão do usuário; o relatório lembra que o Claude Code vai perguntar.
- Não desligamos MCPs por projeto (higiene §7.5): Q4 é da Fase 6.
- Não rodamos `graphify cluster-only` (gera GRAPH_REPORT.md): é passo manual sugerido.

## Reconciliação entre fases (2026-11-23)

Análise cruzada das Fases 3–7 (Fase 2 fixa; ordem de implementação 3 → 4 → 5 → 6 → 7). Correções que afetam esta fase:

- **Registro de passos do `init`**: tabela de ordens ganhou `47 mcp-hygiene` e `48 db-plugin` (Fase 6), sem colisão com 45/46/70.
  Passos podem declarar flags booleanas (`flags = ['with-db']`) sem editar `init.mjs` (T009).
- **Parser de `lessons.md`**: dono é a Fase 3 (`hooks/lib/lessons.mjs`, T022); `parseLessons` (T005) só compõe as funções dela.
  Removida linha duplicada/obsoleta do ACCEPT de T005 (formato antigo "itens datados").
- **`findProjectRoot`**: definida na Fase 3 (T012); `dossier.mjs` a re-exporta (T003); H7 e H10 apontam para o mesmo `.deviakit/`.
- **`hooks.json`**: testes passam a verificar **inclusão** por entrada (T006/T007/T021) em vez de "PreToolUse idêntico ao da
  Fase 1": a Fase 2 já adicionou H12, a Fase 3 H9/H10/H11 e a Fase 5 adicionará H8.
- **Pins**: graphify 0.9.65 é da Fase 3 T021 (consumido aqui). **Serena**: o pin `1.6.2.dev0` não existe no PyPI; T023 o corrige
  com a menor evidência necessária (flag `--project-from-cwd` + contexto `claude-code`). Item que pode exigir decisão do usuário
  se 2.0.0/2.1.0 não tiverem a flag.
- **`cwd` do runner**: é desta fase (T001); a Fase 6 deixa de reimplementá-lo.

### T023 — pin do serena (verificado em 2026-12-02, `uvx --from serena-agent==<v>`)

| Versão | `serena --version` | `start-mcp-server --help` contém `--project-from-cwd` | `serena context list` contém `claude-code` |
|---|---|---|---|
| 2.1.0 | `Serena 2.1.0` | sim | sim |
| 2.0.0 | (não impresso; testadas as mesmas duas condições) | sim | sim |

Escolhida a mais alta que passa: **2.1.0** (estável; sem `--prerelease=allow`). O manifest passa a fixar
`serena` em `2.1.0` com `uv tool install serena-agent==2.1.0`. A máquina de dev tem `2.0.0.dev0` (de git), abaixo do
pin: o `doctor` acusará `tool:serena` até `uv tool install serena-agent==2.1.0` (ou `deviakit install`).

Achado do T015 (init real): `serena project create <root>` sem `--language` faz perguntas interativas (ex.: "Enable vue?") e
aborta com stdin fechado; o passo `serena` responde com Enter (`input: '\n'` repetido, padrão `[N]`).
