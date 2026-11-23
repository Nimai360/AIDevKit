# Contrato: esqueleto do novo `home/CLAUDE.md`

Alvo: <= 120 linhas e <= 6144 bytes (meta de trabalho: ~80 linhas, ~5 KB, folga para as fases 5/6 adicionarem linhas na tabela).
Idioma: manter o idioma original de cada bloco (pt-BR para Verificação/Diagnóstico; inglês para os blocos de engenharia),
sem acrescentar prosa. Sem emojis. Sem caminho de máquina, sem conta, sem launcher.

| # | Seção | Linhas | Conteúdo obrigatório |
|---|---|---|---|
| 1 | `@RTK.md` | 1 | import |
| 2 | Comunicação | 3-4 | estilo curto/direto; explicar só risco, bloqueio, tradeoff, decisão não óbvia; "detalhe do estilo: output style `terse`" |
| 3 | Verificação | 6-8 | teste > script descartável; manual só para o que teste não alcança e converter achado em teste; teste exercita caminho de produção; build+teste+lint com saída na mão antes de "pronto" |
| 4 | Diagnóstico | 6-8 | hipótese refutável antes de mudar código; 2 tentativas sem hipótese nova = parar e coletar evidência; teste que falha ANTES do fix; não consertar sintoma com causa desconhecida (ou declarar que é decisão consciente) |
| 5 | Premissas | 2-3 | tarefa não trivial: listar premissas verificáveis e verificar com ferramenta; não verificada → perguntar ou marcar risco (SEM ponteiro de skill: `assumptions-first` só existe na Fase 3) |
| 6 | Contexto | 4-6 | buscar contexto do projeto antes de alterar código (não para pergunta genérica); consultar `.serena/memories/` antes de mudança arquitetural; **PROIBIDO** grep/Read/Glob para achar símbolo em código — usar Serena; Serena fora do ar = parar e pedir autorização; não vale para arquivo que a Serena não indexa; reindexar após criar/mover/renomear |
| 7 | Roteamento (tabela `Pergunta \| Ferramenta`) | 5-8 | onde está X → Serena `find_symbol`; quem chama → `find_referencing_symbols`; interface→impl → `find_implementations`; como A chega em B → `graphify path "A" "B"`; arquitetura → `graphify-out/GRAPH_REPORT.md`; busca ampla → subagente Explore. Máx. 6 linhas de dados (FR-004). Depois `graphify update .` após mudar código |
| 8 | Skills (ponteiros de 1 linha) | 7-9 | `codex-collaboration` (delegar ao Codex), `large-context-gemini`, `code-navigation`, `security-checklist`, `performance-checklist`, `web-ui-checklist`, `dotnet-gdrive-artifacts`, `parallel-worktrees` |
| 9 | Delegação | 3-4 | todo prompt de delegação declara MODE, FILES, DO_NOT_CHANGE, ACCEPT (escrito por quem delega, antes) e VALIDATE; conferir diff contra FILES na volta; achados do outro agente são consultivos. Detalhe na skill `codex-collaboration` |
| 10 | Engineering / Architecture / Config / Secrets / Integrations | 12-16 | cada bloco condensado a bullets de 1 linha: princípios pragmáticos (KISS/YAGNI vencem abstração especulativa); módulos com fronteira e portas/adapters para sistemas externos; sem configuração de ambiente hardcoded (precedência provider > appsettings > env > default); segredo ≠ configuração (secret manager, nunca em código/commit, rotação); padrões (DDD/CQRS/etc.) só com complexidade que justifique; preferir lib madura a reinventar |
| 11 | Delivery & Quality | 4-5 | seguir a estratégia de branch do repo; antes de terminar: ler o diff, rodar o menor conjunto de testes relevante, tipo/lint/build, conferir ausência de segredo e de mudança alheia; usar RTK na validação |
| 12 | RTK | 2 | preferir comandos RTK quando suportados; usar bruto se RTK esconde algo necessário (sem a lista de comandos — o hook H1 reescreve) |

Regras de redação:
- Cada linha removida do original mapeia para um destino na tabela de rastreio; cada linha que fica tem âncora literal no próprio `home/CLAUDE.md`.
- O parágrafo "Por quê" da Serena e do Graphify NÃO fica (vai para a skill `code-navigation`); fica a regra.
- A linha do Graphify sobre DI NÃO é copiada (D11); a regra corrigida vive só na skill.
- Blocos de comando de instalação do graphify (`graphify install --project`...) vão para `code-navigation`.
