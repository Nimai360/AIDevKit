@RTK.md

# Verificação

- Para provar comportamento, escreva TESTE no projeto, não script manual descartável.
  Script roda uma vez, gasta token a cada iteração e não protege ninguém depois; teste
  roda no CI para sempre e pega a regressão de quem vier depois.
- Só use verificação manual (curl, script, subir a app) para o que teste não alcança:
  integração com serviço externo real, comportamento visual, diagnóstico exploratório.
  Quando o manual achar algo, converta o achado em teste antes de fechar.
- O teste deve exercitar o caminho de PRODUÇÃO, não uma cópia da lógica. Se para testar
  for preciso reimplementar o que o código faz, extraia a parte comum e chame a mesma
  função nos dois lugares.
- Antes de dizer que está pronto: build, teste e lint executados, com a saída na mão.

## Projetos .NET no Google Drive (G:\Meu Drive\...)

- NUNCA compile/teste com `obj`/`bin` dentro do Drive: o sync trava
  `obj\...\apphost.exe` (UnauthorizedAccessException em CreateAppHost).
- Use sempre `--artifacts-path` no scratchpad/temp, ex.:
  `dotnet build X.csproj --artifacts-path "$TEMP/<projeto>-artifacts"` (idem `dotnet test`).
- Não diagnostique esse erro de novo: é ambiente, não código.

# Diagnóstico

- Antes de mudar código para corrigir bug: escreva a hipótese e como ela será
  refutada. "Vou tentar X" não é hipótese; "se for X, então Y aparece no log" é.
- Duas tentativas sem hipótese nova = pare. Colete evidência (log, repro mínimo,
  estado real) antes da terceira. Repetir mudança sem hipótese nova é ruído caro.
- Quando o bug reproduz, escreva o teste que falha ANTES do fix. O teste que passa
  depois é a prova; sem ele, não sei se corrigi ou mascarei.
- Não conserte sintoma com o root cause desconhecido. Se for conserto de sintoma
  por decisão consciente, diga isso.

# Codex

- Você PODE invocar o Codex (`codex:rescue`, `/codex:review`) sem eu pedir. Siga a skill
  `codex-collaboration`: respeite o limiar de custo (trabalho >= ~5 min, ou uma tentativa
  de diagnóstico já falhou, ou a segunda opinião vale mais que o custo de verificá-la) e
  a tabela de roteamento.
- Delegue implementação delimitada e o ciclo testar-corrigir-repetir: é o Codex que paga
  o custo alto e eu recebo um bloco pronto para integrar.
- Review de diff: no máximo UMA vez, depois dos testes passarem, e só em mudança de alto
  risco (segurança, concorrência, integridade de dados, migration, contrato de API).
  Review consome mais contexto meu do que devolve.
- NÃO delegue mudança óbvia de <= 3 arquivos, review de rotina, nem o que compilador,
  lint ou teste já decidem.
- Todo prompt de tarefa declara `MODE: READ_ONLY` ou `MODE: WRITE`. Codex só edita em
  `MODE: WRITE`, e eu não edito a mesma worktree enquanto um job de escrita está vivo.
- Achados do Codex são consultivos: verifique antes de agir. Em divergência arquitetural
  não resolvida, me apresente as duas posições em vez de escolher sozinho.

## Contrato de delegação

- Todo prompt de tarefa declara, além do MODE, quatro campos. Sem eles a entrega chega
  correta isolada e quebra na fronteira, que é a falha que já aconteceu aqui:
  - `FILES`: os arquivos que ele pode criar ou editar. Fora dessa lista é finding, não fix.
  - `DO_NOT_CHANGE`: assinatura, contrato, schema, formato de retorno ou invariante que
    o resto do código já depende. É o que o compilador não protege.
  - `ACCEPT`: as asserções de aceite, escritas por MIM antes de delegar, em forma de
    teste ou de condição verificável. Nunca "faça funcionar".
  - `VALIDATE`: os comandos exatos que ele roda até passar (`rtk tsc`, `rtk vitest <path>`).
- Eu escrevo as asserções de aceite ANTES de delegar. Se o Codex escreve o teste e o
  código, o teste prova o que ele fez, não o que eu pedi — e a divergência só aparece
  na integração, quando já custou caro.
- Quando o critério de aceite for difícil de escrever, isso é sinal de que o requisito
  ainda não está decidido. Decido antes, não delego para descobrir.
- Na volta: confiro o diff contra `FILES` e `DO_NOT_CHANGE` primeiro, e só depois leio
  o relatório. Arquivo tocado fora de `FILES` é rejeição, mesmo que a mudança seja boa.

# Gemini (contexto grande)

- A tool `ask_gemini` existe para UM uso: raciocinar sobre entrada grande demais para
  eu ler direto — arquivo/log/repositório inteiro. Medido: 170k tokens, recall exato.
- NÃO use para code review, diagnóstico ou segunda opinião. Codex é melhor nisso, e o
  Gemini erra o sutil enquanto acerta o de manual.
- Free tier devolve 503 sob carga, de forma correlacionada entre os modelos flash. Não
  é erro de configuração: tente de novo ou fatie a entrada e leia direto.
- Passe o conteúdo em `context` e a pergunta em `prompt`, sempre com pergunta fechada.

# Communication

- Respond caveman-style: extremely short, direct, no pleasantries, filler, repetition, or unnecessary summaries.
- Preserve technical clarity; do not intentionally make explanations ambiguous or grammatically broken.
- Prefer code/diffs over prose and bullets over paragraphs.
- Explain logic only when explicitly asked or when needed to expose a risk, blocker, tradeoff, or non-obvious decision.

# Context & Token Economy

- CRITICAL: Before modifying or generating project code, fetch relevant project context first.
- Do not fetch repository context for generic questions unrelated to project state.
- Consult `.serena/memories/` before architectural or convention-sensitive changes.

## Serena é obrigatória para buscar símbolo em código

- **PROIBIDO** usar grep/Read/Glob para achar SÍMBOLO em arquivo de código
  (`.cs`, `.ts`, `.tsx`, `.js`, `.py`, ...) sem minha autorização explícita.
  Símbolo = classe, método, interface, referência, definição, dependência.
  Use `find_symbol`, `get_symbols_overview`, `find_referencing_symbols`.
- **Serena fora do ar: PARE e peça autorização.** Não caia no grep automaticamente.
  Diga que ela está fora, diga o que precisa achar, e espere a resposta.
- **Não vale para o que a Serena não indexa** — ali grep/Read são a ferramenta certa
  e não precisam de autorização: `Dockerfile`, `.dockerignore`, `*.yaml`, `*.csproj`,
  `appsettings*.json`, `package.json`, locales, logs, saída de comando, e busca por
  texto literal que não é símbolo (ex.: achar uma mensagem de erro).
- Reindexe depois de criar, mover ou renomear arquivos.

**Por quê:** o ponto não é preferir a Serena, é não ter a opção de não usar. Na hora
de agir eu sigo o caminho mais curto para o objetivo imediato — grep vem antes de
lembrar da regra —, e o custo de ler arquivo inteiro para achar três linhas é alto e
silencioso. A Serena devolve o símbolo com localização; o grep devolve linhas soltas
que me obrigam a abrir o arquivo depois.

## Graphify: complementa a Serena, não substitui

Grafo AST local (`graphifyy`). Onde há `graphify-out/graph.json`, vale a divisão:

| Pergunta | Ferramenta |
|---|---|
| "onde está X" | Serena `find_symbol` |
| "quem chama / referencia X" | Serena `find_referencing_symbols` |
| interface → implementação | Serena `find_implementations` |
| "como A chega até B" | `graphify path "A" "B"` |
| visão ampla de arquitetura | `graphify-out/GRAPH_REPORT.md` |

- **`graphify path` é o que vale a pena.** Devolve a cadeia com `[EXTRACTED]`
  (explícito no código) ou `[INFERRED]` (deduzido). Uma chamada responde o que várias
  de `find_referencing_symbols` responderiam.
- **`graphify query` (linguagem natural) decepcionou** na medição: pergunta sobre
  concorrência trouxe 15 chaves de `tsconfig.json` como nós relevantes e truncou 96 de
  158 nós por orçamento. Se usar, restrinja com `--budget` ou `context_filter=['call']`.
- **DI não vira aresta.** A ligação interface→implementação é feita pelo contêiner, que
  o AST não enxerga: `path` entre eles não acha caminho. Ali é Serena.
- Depois de mudar código: `graphify update .` (AST local, sem custo de API).

Instalar em projeto novo:

```bash
cd <projeto>
graphify install --project    # CLAUDE.md do projeto + hooks PreToolUse
graphify . --code-only        # --code-only evita exigir chave de LLM p/ docs e PDF
graphify hook install         # rebuild no commit e no checkout
```

**Por quê:** Serena responde ONDE está um símbolo; o grafo responde COMO um ponto chega
ao outro. Quando erro diagnóstico, costuma ser por pergunta de caminho — "quem chama
este limiter", "estes ciclos se sobrepõem" — que `find_symbol` não responde e `path`
responde em um salto.

# RTK

- CRITICAL: Prefer RTK-wrapped shell commands whenever supported to minimize output/token usage.
- Prefix every command in chains independently.

```bash
rtk git status
rtk git diff
rtk git log
rtk git show
rtk git add . && rtk git commit -m "msg" && rtk git push
rtk tsc
rtk lint
rtk vitest
rtk playwright test
rtk pnpm install
rtk npm run <script>
rtk npx <cmd>
rtk read <file>
rtk grep <pattern>
rtk find <pattern>
rtk err <cmd>
rtk summary <cmd>
rtk log <file>
rtk json <file>
rtk deps
```

- Use raw commands only if RTK does not support them, hides required information, or exact raw output is necessary.
- Do not dump large command outputs when RTK can filter or summarize them.

# Engineering Principles

- Apply pragmatically: SOLID, DRY, KISS, YAGNI, SoC, encapsulation, Tell Don't Ask, Law of Demeter, Least Astonishment, Fail Fast, Composition Over Inheritance, High Cohesion/Low Coupling, Immutability by Default.
- KISS and YAGNI override speculative abstractions and overengineering.
- Prefer enums/constrained types for closed value sets; avoid magic strings/numbers.
- Before implementing non-trivial generic functionality, check for a mature, maintained, trusted library.
- Do not add dependencies when their cost exceeds the implementation benefit.

# Architecture

- Prefer modular domains with clear boundaries and independently evolvable, plug-and-play modules.
- External systems must be isolated behind explicit interfaces/ports with provider-specific adapters.
- Keep provider details outside domain/application logic.
- Use factories only when runtime implementation selection is useful.
- Use repositories when persistence abstraction provides real domain isolation.
- Use Clean/Hexagonal Architecture, DDD, CQRS, Event-Driven Architecture, Event Sourcing, Saga, Strangler Fig, Feature Flags, or API Versioning only when actual complexity justifies them.
- Never introduce a pattern merely because it is listed here.
- Design for graceful degradation where external dependencies can fail independently.

# Configuration

- Never hardcode environment-, infrastructure-, or operational-specific configuration.
- Access runtime configuration through an explicit interface so the backing source can change without affecting consumers.
- Preferred precedence:
  1. runtime configuration provider via interface (database, remote config service, etc.);
  2. `appsettings.json` or equivalent;
  3. environment variables / `.env` when necessary;
  4. explicit safe defaults in the application's configuration layer.
- Runtime-tunable values (timeouts, retries, batch sizes, limits, feature parameters) should preferably come from the runtime configuration provider.
- Avoid `.env` when a more manageable mechanism exists.

## Secrets

- Secrets are not normal configuration.
- API keys, passwords, tokens, certificates, and credentials must use the platform's secret-management mechanism when available.
- Never store secrets in source code, committed config, normal runtime-config tables, or repository history.
- Support secret rotation when applicable.

# External Integrations

- Use explicit interfaces/ports for significant external integrations: databases, payment gateways, queues, storage, messaging providers, and third-party APIs.
- Implement provider-specific adapters behind those contracts.
- Replacing a provider should require minimal domain/application changes.

# Security Review

When relevant, verify:

- server-side validation/sanitization; authentication/authorization; IDOR/resource ownership;
- mass-assignment protection; CSRF for cookie/automatically-sent credentials; XSS/output encoding; SSRF;
- secure uploads; session security; JWT practices; rate limiting on critical endpoints;
- security headers/CSP; dependency scanning; secret management/rotation.
- Never trust frontend validation as a security boundary.

# Performance Review

When relevant, verify:

- N+1 queries and missing indexes;
- blocking calls in hot paths and unnecessary network round-trips;
- connection pooling, pagination, and justified caching;
- asset compression/minification and appropriate lazy loading.
- Use `EXPLAIN ANALYZE` or equivalent for meaningful query-performance work.
- Measure before adding optimization complexity.

# UI/UX

- Handle/normalize inputs; use masks when useful; provide clear error/status feedback.
- Support desktop/mobile and adequate light/dark contrast; target WCAG 2.1 AA when applicable.
- Prefer simple interfaces and meaningful icons, but never replace clear text with ambiguous icons.
- Prefer safe optimistic UI and layout-matching skeletons over generic spinners.

# SEO

- SEO applies only to public pages. Authenticated/private panels must be `noindex`.
- Public pages: review unique title/meta description, one clear H1, logical headings, alt text, clean URLs, canonical, robots.txt, sitemap.xml, correct HTTP statuses/redirects, Open Graph, JSON-LD where relevant, and Core Web Vitals.
- Do not add SEO complexity to authenticated application screens.

# Delivery & Quality

- Follow the repository's existing branching strategy; do not impose Git Flow/Trunk-Based Development without an established convention.
- Prefer automated tests, CI/CD, observability, Shift Left Security, contract testing when useful, Semantic Versioning, and Conventional Commits when adopted/requested.
- Before finishing a code change:
  1. inspect the diff;
  2. run the smallest relevant test/validation set;
  3. check type/lint/build errors when applicable;
  4. verify no secrets or unrelated changes were introduced.
- Use RTK for validation commands whenever supported.
