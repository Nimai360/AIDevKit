@RTK.md

# Comunicação

- Respostas curtas e diretas; bullets e diffs no lugar de prosa. Detalhe: output style `terse`.
- Explique lógica só se pedirem ou para expor risco, bloqueio, tradeoff ou decisão não óbvia.

# Verificação

- Para provar comportamento, escreva TESTE no projeto, não script manual descartável.
- Verificação manual só para o que teste não alcança (serviço externo real, visual, exploratório); o achado vira teste antes de fechar.
- O teste exercita o caminho de PRODUÇÃO, não uma cópia da lógica; extraia a parte comum.
- Antes de dizer que está pronto: build, teste e lint executados, com a saída na mão.
- Regras por linguagem: ~/.claude/rules/deviakit/ (carregam só ao tocar o tipo de arquivo).

# Diagnóstico

- Antes de mudar código para corrigir bug: escreva a hipótese e como será refutada.
- Duas tentativas sem hipótese nova = pare e colete evidência (log, repro mínimo, estado real).
- Quando o bug reproduz, escreva o teste que falha ANTES do fix.
- Não conserte sintoma com causa desconhecida; se for decisão consciente, diga isso.

# Premissas

- Tarefa não trivial: liste as premissas verificáveis e verifique com ferramenta.
- Premissa não verificada: pergunte ou marque o risco.

# Contexto

- Antes de alterar código, busque o contexto do projeto (não para pergunta genérica).
- Consulte `.serena/memories/` antes de mudança arquitetural ou de convenção.
- **PROIBIDO** grep/Read/Glob para achar SÍMBOLO em código: use Serena.
- Serena fora do ar: PARE e peça autorização.
- Não vale para arquivo que a Serena não indexa (Dockerfile, yaml, csproj, appsettings, package.json, logs, texto literal).
- Reindexe depois de criar, mover ou renomear arquivos.

| Pergunta | Ferramenta |
|---|---|
| onde está X; quem chama / referencia X; interface para implementação | Serena `find_symbol`, `find_referencing_symbols`, `find_implementations` |
| como A chega até B; arquitetura | `graphify path "A" "B"`; `graphify-out/GRAPH_REPORT.md` |
| como A chega em B atravessando HTTP/fila/DI | `deviakit flow <origem> <destino>` (exige `deviakit index`; `/dk-flow`) |
| varredura ampla | subagente Explore |
| padrão estrutural de código (achar/refatorar por AST) | `ast-grep` via CLI (receitas na skill `code-navigation`) |
| API/versão de biblioteca externa | Context7 (MCP do core) |

Depois de mudar código: `graphify update .`.

# Skills

- `code-navigation`: Serena, Graphify, DI, instalação do grafo.
- `codex-collaboration`: delegar ao Codex.
- `large-context-gemini`: entrada grande demais para ler.
- `security-checklist`, `performance-checklist`, `web-ui-checklist`: revisões.
- `dotnet-gdrive-artifacts`: .NET em pasta sincronizada.
- `parallel-worktrees`: agentes em paralelo.

# Delegação

- Todo prompt declara MODE, FILES, DO_NOT_CHANGE, ACCEPT (escrito por quem delega, antes) e VALIDATE.
- Na volta, confira o diff contra FILES; achados do outro agente são consultivos. Detalhe: `codex-collaboration`.

# Engineering

- Apply pragmatically: SOLID, DRY, KISS, YAGNI, SoC, Fail Fast, Composition Over Inheritance, Immutability by Default.
- KISS and YAGNI override speculative abstractions.
- Prefer enums/constrained types for closed value sets; avoid magic strings/numbers.
- Check for a mature, maintained library only for generic functionality (registry before GitHub); decide adopt/extend/compose/build and state it; add no dependency whose cost exceeds its benefit.
- Modular domains with clear boundaries; external systems behind explicit ports with provider adapters.
- Use DDD, CQRS, events, Saga, etc. only when real complexity justifies them; never add a pattern merely because it exists.
- Design for graceful degradation when external dependencies fail independently.

# Configuration and secrets

- Never hardcode environment or operational configuration; read it through an explicit interface.
- Precedence: runtime config provider, appsettings, env vars, safe defaults. Avoid `.env` when something better exists.
- Secrets are not configuration: use the platform secret manager, never source or commits, support rotation.

# Delivery

- Follow the repository's branching strategy; prefer tests, CI/CD, Conventional Commits when adopted.
- Before a cross-module or public-interface change: list consumers from evidence (Serena find_referencing_symbols, graphify path); unconfirmed = não verificado.
- Before finishing: inspect the diff, run the smallest relevant tests, check type/lint/build, verify no secrets or unrelated changes; compare the diff to the declared scope (authorized? temporary code, shim or unverified consumer?); report it, don't hide it.

# RTK

- Prefer RTK-wrapped commands when supported; use raw only if RTK hides something needed.
