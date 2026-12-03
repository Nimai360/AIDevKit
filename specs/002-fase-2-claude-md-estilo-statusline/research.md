# Research e decisões — Fase 2

Fontes consultadas em 2026-11-23 (Claude Code local 2.1.306; docs em code.claude.com).

## Q1 — Plugins aceitam `output-styles/`? (RESOLVIDO)

- **Evidência:** doc "Output styles": "Plugins can also ship output styles in an `output-styles/` directory"; doc "Plugin manifest reference": layout padrão tem `output-styles/` e o campo `outputStyles` (path). Frontmatter de plugin ganha `force-for-plugin` (aplica o estilo ao habilitar o plugin, sobrepondo `outputStyle` do usuário).
- **Decisão D1:** o `terse` vai em `home/output-styles/terse.md` (nível usuário), não no plugin. Motivos: (a) o nome com que um estilo de plugin é referenciado em `outputStyle` não está documentado (namespacing provável) e não dá para verificar sem rodar o Claude Code interativo; (b) `force-for-plugin` sobrepõe a escolha do usuário; (c) o instalador já copia `home/` e o backup já lista `output-styles`/`statusline` (`backup.mjs` ITEMS); (d) `uninstall` restaura byte-idêntico.
- **Fatos que governam o arquivo:** nome do arquivo = nome do estilo, a menos que `name` seja dado; `outputStyle` é **case-sensitive** (valor sem match cai no Default em silêncio) → `name: terse` e `outputStyle: "terse"`; `keep-coding-instructions: true` só tem efeito no prompt de sistema completo (no curto a seção nem existe) → sem env extra; estilos são lidos na inicialização do Claude Code; trocar estilo no meio da sessão invalida o prompt cache da 1a mensagem seguinte (princípio 5 da spec: o install grava antes das sessões).
- **Alternativa avaliada:** estilo built-in `Concise` (v2.1.237+). Não cobre "bullets/diffs no lugar de prosa" nem as exceções explícitas pedidas pela spec. Mantém-se custom; a medição da T026 compara tokens de saída e, sem ganho, o `terse` sai (constituição VI).

## Q6 — Spec Kit: versão e nomes de comando (RESOLVIDO)

- **Evidência (executada):** `git ls-remote --tags https://github.com/github/spec-kit.git` → última tag `v1.4.3`. `uvx --from git+https://github.com/github/spec-kit.git@v1.4.3 specify init --here --force --non-interactive --integration claude --script ps` em diretório temporário: `specify --version` = `specify 1.4.3`; cria as 9 skills `speckit-{analyze,checklist,clarify,constitution,converge,implement,plan,specify,tasks}` e `.specify/integration.json` com `invoke_separator: "-"` (comandos `/speckit-<nome>`). Flags `--here --force --non-interactive --integration --script` existem em `specify init --help` (1.4.1.dev0 local).
- **Decisão D2:** manifest ganha `{ name: "specify", check: "specify --version", pin: "1.4.3", optional: true, install: { any: "uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3" } }`. `optional: true` até a Fase 6 (que liga o `init`); a máquina do mantenedor tem 1.4.1.dev0, que vira aviso, não falha. Marketplace/binário de terceiro fixado por tag (constituição VIII).

## Q? — Statusline (verificado, sem questão aberta na spec)

- Config: `statusLine: { type: "command", command, padding?, refreshInterval? }` em `settings.json`. No Windows o comando roda no Git Bash (se instalado) ou PowerShell; caminhos com barra normal; `$HOME` existe nos dois shells → `node "$HOME/.claude/statusline/statusline.mjs"` (mesma convenção dos hooks legados).
- stdin (campos usados): `model.display_name`, `workspace.current_dir`/`project_dir`, `cost.total_cost_usd`, `context_window.used_percentage` (pode ser `null` no início), `prompt_cache.hit_ratio` (v2.1.251+, ausente até o 1o response), `transcript_path`, `session_id`. Atualização com debounce de 300 ms; execução em andamento é cancelada por nova atualização; ANSI permitido.
- **Decisão D3 (orçamento de latência):** "< 150 ms" da spec §6.3 passa a significar "trabalho próprio <= 150 ms, fora o startup do Node" (startup medido ~110 ms idle nesta máquina; p95 de hook Node no Windows já foi desviado na Fase 1). Como o Claude Code debounça e cancela, a statusline não bloqueia nada. Teste: `render()` in-process com git injetado <= 50 ms; spawn real <= 1500 ms (só detecta travamento).
- **Decisão D4:** 1 única chamada git (`git status --porcelain=v2 --branch --untracked-files=no`, timeout 120 ms) dá branch e dirty. Sem rede, sem ler transcript.

## D5 — Tabela de roteamento do CLAUDE.md: 3 linhas hoje, não 6

A spec §6.1 pede "1 tabela de 6 linhas (Serena / graphify path / ast-grep / deviakit flow / Explore / Context7)". `deviakit flow` nasce na Fase 5; ast-grep e Context7 na Fase 6. Citar ferramenta inexistente num arquivo carregado em toda sessão induz tentativa e erro. **Decisão:** a tabela tem as linhas das ferramentas que existem (Serena, `graphify path`, Explore); as fases 5/6 acrescentam as suas (máx. 6). O teste de orçamento aceita 3 a 6 linhas na tabela. *Muda a spec §6.1 (T023).*

## D6 — Conteúdo pessoal fora do `home/`

- **Evidência:** doc de memória: `~/.claude/rules/*.md` aplica-se a todos os projetos, carrega no início como o CLAUDE.md (sem `paths`), e imports em arquivos de escopo usuário não pedem aprovação. Import de arquivo inexistente não é documentado → não usar `@CLAUDE.local.md` como gancho.
- **Decisão:** parte pessoal (launcher do Codex, 2ª conta, voz, orquestração própria, `G:\`) vive em `~/.claude/rules/personal.md`, fora do repo e fora do instalador. O instalador só escreve `CLAUDE.md`/`RTK.md`, então `rules/` fica intocado. `docs/components/claude-md-migration.md` ganha a seção "Conteúdo pessoal: onde vai" com esse procedimento. Observação: unscoped `rules/*.md` carregam em toda sessão, então contam no contexto — o orçamento se aplica ao CLAUDE.md do kit, não ao que o usuário põe lá.
- O `home/CLAUDE.md` atual do repo tem uma única seção pessoal (`G:\Meu Drive`); ela vira a skill `dotnet-gdrive-artifacts` genérica (pasta sincronizada = Drive/OneDrive/Dropbox, lista `guards.syncedPaths`) + o guard H12. Revoga o Ruling "keep G:\Meu Drive section" do ledger T18 (a skill nova é genérica).

## D7 — `@RTK.md`

O import carrega `RTK.md` (~1 KB) em toda sessão. A spec manda a lista de comandos sair do CLAUDE.md porque o hook H1 reescreve sozinho. **Decisão:** mantém o import (traz os meta-comandos `rtk gain/proxy` e o aviso de colisão de nome), remove a lista de ~20 comandos. O doctor/teste reporta "efetivo = CLAUDE.md + imports" e a T026 mede o contexto total, que é o que importa.

## D8 — Orçamento: onde mora a regra

Constantes e função `measureClaudeMd` ficam em `cli/src/lib/claude-md-budget.mjs` (hoje duplicadas em `checks.mjs`). `doctor` (`~/.claude/CLAUDE.md` instalado) e o teste de CI (`home/CLAUDE.md` do repo) chamam a mesma função (CLAUDE.md global: "teste exercita o caminho de produção"). O CI já roda `npm test`, então o teste É o gate de CI (spec §10) — nenhum passo novo no workflow.

## D9 — Merge de `statusLine`/`outputStyle`

`mergeSettings` hoje sobrescreve toda chave do fragment. Spec §5.4 exige `statusLine` "só se ausente ou do kit"; pela mesma razão `outputStyle`. **Decisão:** conjunto fechado `SOFT_KEYS = { statusLine, outputStyle }`; aplica se ausente, igual ao valor do kit, ou "do kit" (statusLine cujo `command` contém `statusline/statusline.mjs`; outputStyle `=== "terse"`). Caso contrário preserva e devolve `skipped: [chave]`; o install imprime aviso. Demais chaves: comportamento atual (sobrescreve). Idempotência preservada porque o valor do kit é "do kit".

## D10 — Inventário de regras do CLAUDE.md original

Base: `git show bc14603:home/CLAUDE.md` (268 linhas). Unidade de regra = cada bullet de 1o nível, linha de tabela, parágrafo "Por quê", bloco de código e o parágrafo introdutório sob um heading. Ids estáveis `<secao>-<n>` (ex.: `verif-1`, `gdrive-2`, `serena-5`). O fixture `cli/test/fixtures/claude-md/original-rules.json` guarda `{id, section, summary}` (resumo <= 100 chars, sem copiar o texto inteiro) — não guarda o arquivo original, que segue no histórico do git. Status permitidos: `kept` (no CLAUDE.md, verbatim ou condensado), `skill` (âncora na SKILL.md), `hook` (âncora em hooks.json/`.mjs`), `rtkmd` (âncora em `home/RTK.md`), `style` (âncora em `terse.md`), `dropped` (exige motivo; só duplicata exata ou conteúdo pessoal já movido). Âncora = string literal curta que MUST existir no arquivo destino.

## D11 — Correção "DI não vira aresta" (§8.1)

Evidência da spec: graphifyy 0.9.63, resolver `csharp_dispatch` cria `dispatches_to` (INFERRED) com exatamente 1 implementação (23 arestas no grafo testado). Texto novo na skill `code-navigation`: "interface com 1 implementação: `graphify path` atravessa via `dispatches_to [INFERRED]`; 0 ou várias implementações, registro explícito/Scrutor, lifetime, `AddHostedService`, factories: Serena `find_implementations`" (e `deviakit impl` na Fase 5). Teste: a skill contém `dispatches_to` e não contém "DI não vira aresta".

## D12 — Latência: "1 processo Node para os guards"

- **Dados já conhecidos:** `node -e 0` p50 ~110 ms / p95 ~135 ms (10 execuções, máquina idle, 2026-11-23); Fase 1 mediu 223 ms sob carga e guards p95 224-368 ms. O Claude Code executa em paralelo todos os hooks cujo matcher casa com a chamada; uma chamada `Bash` dispara `rtk hook claude` (binário Rust) + `guard-shell-grep` (Node); `Read` dispara só `guard-read`; `Grep` só `guard-grep-symbol`; `Write` só `guard-throwaway`. Hoje, portanto, **cada tool call paga no máximo 1 processo Node** — um dispatcher único não reduz a latência de relógio (só o custo de CPU), exceto se o startup do Node + imports for o gargalo (imports de `lib/*` em cada guard).
- **Decisão D12 (provisória, fechada pela T020):** a T020 mede (a) `node -e 0`, (b) cada guard com payload real, (c) cada guard sem imports (stub), (d) protótipo de dispatcher que carrega todos os guards. **Regra:** só implementa o dispatcher (T021) se p95(dispatcher) <= 0,7 x p95(guard atual) E ganho absoluto >= 50 ms por chamada; caso contrário registra "não adotar" com os números. Hipótese a refutar: "o custo está nos imports, não no startup" — se p95(guard stub) ~ p95(guard real), os imports não pesam e o dispatcher não ajuda. Expectativa: não adotar.

## Itens do ledger "deferred to Phase 2" — triagem

| Item | Decisão | Tarefa |
|---|---|---|
| uninstall: `backup.mjs:125` dereference segue links aninhados (ciclo → ELOOP; links viram cópia) | Corrigir: dereference só do item de topo | T016 |
| uninstall rerun com `state.restored` exige backup existente | Corrigir: com `restored` e sem `--backup`, não resolve backup | T016 |
| `--backup` + `state.restored` + restore lança → limpa `restored` | Corrigir: preserva `restored` anterior quando o novo restore falha | T016 |
| restore parcial: rerun nunca termina (skill já movida → "origem não existe") | Corrigir: skill com `dst` existente e `src` ausente = já restaurada | T016 |
| T17 `checks.mjs:211` OS list/hint duplicada com `install.mjs` | Corrigir: `envHint()` único | T017 |
| T17 `mcp-handshake.mjs` env usa `process.env`; `.cmd` não-node | Corrigir env; `.cmd` rejeitado com mensagem clara (sem `shell:true`) | T017 |
| T17 `checks.mjs:142` exit != 0 reportado como "claude não encontrado" | Corrigir | T017 |
| T17 `checks.mjs:188` mcp:core "não instalado" quando `plugin list` falhou | Corrigir | T017 |
| T17 `doctor.mjs:90` `?? os.homedir()` morto | Corrigir (remover) | T017 |
| T17 colapso só testado por formatText sintético | Corrigir: teste via `main` com >40 checks | T017 |
| T18 hygiene lê só conteúdo, não caminhos | Corrigir | T019 |
| T18 hygiene `readFileSync` em gitlink lança | Corrigir | T019 |
| T18 `noreply@` só no início do endereço | **Rejeitado:** a exceção estreita é intencional (afrouxar deixaria passar e-mail real com sufixo `noreply`) | — |
| T18 README `<owner>` | Preencher só se houver `origin`; senão MANUAL na T027 | T019 / T027 |
| T18 ci.yml push sem filtro + pull_request = execução dupla | Corrigir: `push: branches: [main]` | T019 |
| T1 parked / T3 parked (minors de metrics) | Fora de escopo (não são "to Phase 2") | — |
| `listBackups` sem try/catch | Já resolvido no fix wave (`corrupt[]`) | — |
| M6 teste de timing fraco no Linux | Fora de escopo (ledger: deferido) | — |

## Medição (SC-003)

`aggregate()` não tem hoje o tamanho do contexto inicial. **Decisão D13:** `initialContextTokens` = média, sobre sessões principais (não subagente) com >= 1 usage na janela, de `input + cacheRead + cacheWrite` do 1o `usage` da sessão (proxy do system prompt + CLAUDE.md + skills + MCP carregados). O baseline gravado na Fase 0 não tem o campo; o procedimento manual calcula o "antes" rodando `deviakit metrics --since` sobre transcritos antigos (CLAUDE.md velho) e o "depois" sobre sessões novas — os dois lados saem da mesma função. Ruído conhecido: o 1o request também carrega o prompt do usuário e a lista de skills/MCPs; por isso o critério usa diferença >= 1500 tokens (queda esperada do CLAUDE.md: ~8 KB ≈ 2300-2700 tokens em pt-BR) e a checagem determinística (bytes) fica automatizada.
