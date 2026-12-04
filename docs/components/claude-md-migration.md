# Migração do CLAUDE.md original

Rastreio de cada regra do `home/CLAUDE.md` original (commit `bc14603`) para o destino atual. O teste `cli/test/claude-md-migration.test.mjs` valida a tabela contra os arquivos reais.

| id | status | destino | âncora | nota |
|---|---|---|---|---|
| imports-1 | kept | home/CLAUDE.md | @RTK.md |  |
| verif-1 | kept | home/CLAUDE.md | escreva TESTE no projeto |  |
| verif-2 | kept | home/CLAUDE.md | Verificação manual só para |  |
| verif-3 | kept | home/CLAUDE.md | caminho de PRODUÇÃO |  |
| verif-4 | kept | home/CLAUDE.md | build, teste e lint executados |  |
| gdrive-1 | skill | plugins/aidevkit-core/skills/dotnet-gdrive-artifacts/SKILL.md | Nunca compile nem teste com `obj`/`bin` |  |
| gdrive-2 | skill | plugins/aidevkit-core/skills/dotnet-gdrive-artifacts/SKILL.md | --artifacts-path |  |
| gdrive-3 | skill | plugins/aidevkit-core/skills/dotnet-gdrive-artifacts/SKILL.md | Não diagnostique esse erro de novo |  |
| diag-1 | kept | home/CLAUDE.md | escreva a hipótese |  |
| diag-2 | kept | home/CLAUDE.md | Duas tentativas sem hipótese nova |  |
| diag-3 | kept | home/CLAUDE.md | teste que falha ANTES do fix |  |
| diag-4 | kept | home/CLAUDE.md | Não conserte sintoma |  |
| codex-1 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | Respeite o limiar de custo |  |
| codex-2 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | Let Codex run the loop |  |
| codex-3 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | no máximo UMA vez |  |
| codex-4 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | NÃO delegue mudança óbvia |  |
| codex-5 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | MODE: READ_ONLY |  |
| codex-6 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | Achados são consultivos |  |
| contrato-1 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | mais quatro campos |  |
| contrato-2 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | escritas por quem delega ANTES |  |
| contrato-3 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | requisito ainda não decidido |  |
| contrato-4 | skill | plugins/aidevkit-core/skills/codex-collaboration/SKILL.md | Arquivo tocado fora de `FILES` é rejeição |  |
| gemini-1 | skill | plugins/aidevkit-core/skills/large-context-gemini/SKILL.md | UM uso |  |
| gemini-2 | skill | plugins/aidevkit-core/skills/large-context-gemini/SKILL.md | Code review, diagnóstico ou segunda opinião |  |
| gemini-3 | skill | plugins/aidevkit-core/skills/large-context-gemini/SKILL.md | O free tier devolve 503 sob carga |  |
| gemini-4 | skill | plugins/aidevkit-core/skills/large-context-gemini/SKILL.md | pergunta fechada |  |
| comm-1 | style | home/output-styles/terse.md | extremamente curto e direto |  |
| comm-2 | style | home/output-styles/terse.md | Mantenha a clareza técnica |  |
| comm-3 | style | home/output-styles/terse.md | Prefira código e diffs a prosa |  |
| comm-4 | style | home/output-styles/terse.md | expor um risco |  |
| ctx-1 | kept | home/CLAUDE.md | busque o contexto do projeto |  |
| ctx-2 | kept | home/CLAUDE.md | não para pergunta genérica |  |
| ctx-3 | kept | home/CLAUDE.md | .serena/memories/ |  |
| serena-1 | kept | home/CLAUDE.md | **PROIBIDO** grep/Read/Glob |  |
| serena-2 | kept | home/CLAUDE.md | Serena fora do ar: PARE |  |
| serena-3 | kept | home/CLAUDE.md | Não vale para arquivo que a Serena não indexa |  |
| serena-4 | kept | home/CLAUDE.md | Reindexe depois de criar |  |
| serena-5 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | o ponto não é preferir a Serena |  |
| graphify-1 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | # Navegação de código: Serena e Graphify |  |
| graphify-2 | kept | home/CLAUDE.md | onde está X |  |
| graphify-3 | kept | home/CLAUDE.md | quem chama / referencia X |  |
| graphify-4 | kept | home/CLAUDE.md | interface para implementação |  |
| graphify-5 | kept | home/CLAUDE.md | como A chega até B |  |
| graphify-6 | kept | home/CLAUDE.md | GRAPH_REPORT.md |  |
| graphify-7 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | devolve a cadeia com `[EXTRACTED]` |  |
| graphify-8 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | decepcionou na medição |  |
| graphify-9 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | dispatches_to [INFERRED] | regra corrigida (D11): interface com 1 implementação é atravessável |
| graphify-10 | kept | home/CLAUDE.md | graphify update . |  |
| graphify-11 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | ## Projeto novo |  |
| graphify-12 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | graphify install --project |  |
| graphify-13 | skill | plugins/aidevkit-core/skills/code-navigation/SKILL.md | Uma chamada responde o que várias |  |
| rtk-1 | kept | home/CLAUDE.md | Prefer RTK-wrapped commands |  |
| rtk-2 | dropped |  |  | reescrita automática pelo hook H1 |
| rtk-3 | hook | plugins/aidevkit-core/hooks/hooks.json | rtk hook claude | reescrita automática pelo hook H1 |
| rtk-4 | kept | home/CLAUDE.md | use raw only if RTK hides |  |
| rtk-5 | dropped |  |  | saída já filtrada pelo RTK reescrito pelo hook H1 |
| eng-1 | kept | home/CLAUDE.md | Apply pragmatically: SOLID |  |
| eng-2 | kept | home/CLAUDE.md | KISS and YAGNI override |  |
| eng-3 | kept | home/CLAUDE.md | Prefer enums/constrained types |  |
| eng-4 | kept | home/CLAUDE.md | mature, maintained library |  |
| eng-5 | kept | home/CLAUDE.md | add no dependency whose cost exceeds |  |
| arch-1 | kept | home/CLAUDE.md | Modular domains with clear boundaries |  |
| arch-2 | kept | home/CLAUDE.md | external systems behind explicit ports |  |
| arch-3 | kept | home/CLAUDE.md | provider adapters |  |
| arch-4 | kept | home/CLAUDE.md | only when real complexity justifies them |  |
| arch-5 | kept | home/CLAUDE.md | only when real complexity justifies them |  |
| arch-6 | kept | home/CLAUDE.md | DDD, CQRS, events, Saga |  |
| arch-7 | kept | home/CLAUDE.md | never add a pattern merely because it exists |  |
| arch-8 | kept | home/CLAUDE.md | graceful degradation |  |
| config-1 | kept | home/CLAUDE.md | Never hardcode environment |  |
| config-2 | kept | home/CLAUDE.md | read it through an explicit interface |  |
| config-3 | kept | home/CLAUDE.md | Precedence: runtime config provider |  |
| config-4 | kept | home/CLAUDE.md | runtime config provider |  |
| config-5 | kept | home/CLAUDE.md | Avoid `.env` |  |
| secrets-1 | kept | home/CLAUDE.md | Secrets are not configuration |  |
| secrets-2 | kept | home/CLAUDE.md | platform secret manager |  |
| secrets-3 | kept | home/CLAUDE.md | never source or commits |  |
| secrets-4 | kept | home/CLAUDE.md | support rotation |  |
| integr-1 | kept | home/CLAUDE.md | behind explicit ports |  |
| integr-2 | kept | home/CLAUDE.md | provider adapters |  |
| integr-3 | kept | home/CLAUDE.md | provider adapters |  |
| security-1 | skill | plugins/aidevkit-core/skills/security-checklist/SKILL.md | Quando for relevante para a mudança, verifique |  |
| security-2 | skill | plugins/aidevkit-core/skills/security-checklist/SKILL.md | Validação e sanitização no servidor |  |
| security-3 | skill | plugins/aidevkit-core/skills/security-checklist/SKILL.md | Mass-assignment |  |
| security-4 | skill | plugins/aidevkit-core/skills/security-checklist/SKILL.md | Upload seguro |  |
| security-5 | skill | plugins/aidevkit-core/skills/security-checklist/SKILL.md | Headers de segurança e CSP |  |
| security-6 | skill | plugins/aidevkit-core/skills/security-checklist/SKILL.md | Nunca trate validação do frontend |  |
| perf-1 | skill | plugins/aidevkit-core/skills/performance-checklist/SKILL.md | Quando for relevante, verifique |  |
| perf-2 | skill | plugins/aidevkit-core/skills/performance-checklist/SKILL.md | N+1 em consultas |  |
| perf-3 | skill | plugins/aidevkit-core/skills/performance-checklist/SKILL.md | Chamadas bloqueantes |  |
| perf-4 | skill | plugins/aidevkit-core/skills/performance-checklist/SKILL.md | Pool de conexões |  |
| perf-5 | skill | plugins/aidevkit-core/skills/performance-checklist/SKILL.md | compressão e minificação |  |
| perf-6 | skill | plugins/aidevkit-core/skills/performance-checklist/SKILL.md | EXPLAIN ANALYZE |  |
| perf-7 | skill | plugins/aidevkit-core/skills/performance-checklist/SKILL.md | meça antes de otimizar |  |
| ui-1 | skill | plugins/aidevkit-core/skills/web-ui-checklist/SKILL.md | Normalize a entrada |  |
| ui-2 | skill | plugins/aidevkit-core/skills/web-ui-checklist/SKILL.md | WCAG 2.1 AA |  |
| ui-3 | skill | plugins/aidevkit-core/skills/web-ui-checklist/SKILL.md | nunca no lugar de um texto claro |  |
| ui-4 | skill | plugins/aidevkit-core/skills/web-ui-checklist/SKILL.md | skeleton que imita o layout |  |
| seo-1 | skill | plugins/aidevkit-core/skills/web-ui-checklist/SKILL.md | `noindex` |  |
| seo-2 | skill | plugins/aidevkit-core/skills/web-ui-checklist/SKILL.md | um H1 claro |  |
| seo-3 | skill | plugins/aidevkit-core/skills/web-ui-checklist/SKILL.md | Não acrescente complexidade de SEO |  |
| delivery-1 | kept | home/CLAUDE.md | Follow the repository's branching strategy |  |
| delivery-2 | kept | home/CLAUDE.md | Conventional Commits when adopted |  |
| delivery-3 | kept | home/CLAUDE.md | inspect the diff, run the smallest |  |
| delivery-4 | kept | home/CLAUDE.md | Prefer RTK-wrapped commands |  |

Fases 5 e 6 acrescentam linhas à tabela de roteamento do `home/CLAUDE.md` (máximo 6 linhas de dados).

## Novas regras (sem origem no original)

- Premissas primeiro: tarefa não trivial lista premissas verificáveis e as verifica com ferramenta (seção `Premissas` do CLAUDE.md).
- Tabela de roteamento inclui o subagente Explore para varredura ampla.
- Ponteiros de skills e seção de delegação resumida no CLAUDE.md.
- Consumidores listados com evidência antes de mudança entre módulos ou de interface pública; sem confirmação = não verificado; o diff é comparado com o escopo declarado (código temporário, shim, consumidor não verificado).
- Biblioteca só para funcionalidade genérica (registry antes do GitHub), decisão adopt/extend/compose/build declarada.
- Regras por linguagem em `~/.claude/rules/aidevkit/`, carregadas só ao tocar o tipo de arquivo.

## Conteúdo pessoal: onde vai

O `home/CLAUDE.md` do kit não carrega conteúdo de máquina nem de conta. Cada pessoa mantém o seu em
`~/.claude/rules/personal.md`: arquivos `rules/*.md` sem `paths` carregam em toda sessão como o CLAUDE.md,
e o instalador só escreve `CLAUDE.md` e `RTK.md`, então `rules/` fica intocado. O orçamento (120 linhas, 6144 bytes)
vale para o CLAUDE.md do kit, não para esse arquivo.

Procedimento: crie `~/.claude/rules/personal.md`, cole nele os blocos abaixo que se aplicam a você e rode `aidevkit sync`.

Blocos que NÃO foram para o kit: launcher e conta do Codex, segunda conta do Claude, voz (hook e aviso),
orquestração própria e fluxo Spec Kit pessoal. O único bloco de máquina do original (projetos .NET em pasta
sincronizada) virou a skill genérica `dotnet-gdrive-artifacts` mais o guard H12.
