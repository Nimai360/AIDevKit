# Fronteiras: index, adapters, consultas e H8

Como o AIDevKit enxerga o que o AST do Graphify não vê: rotas HTTP, filas, DI e configuração, atravessando o limite entre projetos e linguagens.

## Comandos

| comando | o que faz |
|---|---|
| `aidevkit index [--force]` | roda os adapters aplicáveis, mescla os boundaries e gera o grafo mesclado (incremental por fingerprint; `--force` ignora o cache) |
| `aidevkit route <MÉTODO> <path>` | servidor e clientes de uma rota (lê só `boundaries.json`) |
| `aidevkit impl <interface>` | implementações e registros de DI |
| `aidevkit flow <origem> [<destino>]` | caminho entre dois pontos atravessando HTTP, fila e DI (`/dk-flow`) |
| `aidevkit impact <arquivo ou símbolo>` | resumo de impacto (o mesmo que o H8 entrega) |

O passo 70 do `aidevkit init` roda `aidevkit index` quando o projeto tem stack com adapter (todos: `dotnet`, `ts`, `python`, `go`, `rust`, `java`, `php`, `ruby`). Falha de adapter vira aviso, nunca derruba o `init`.

## Arquivos gerados

Todos em `.aidevkit/` e já ignorados pelo bloco do `.gitignore` da Fase 4:

- `.aidevkit/state/boundaries.<lang>.json`: saída bruta de cada adapter.
- `.aidevkit/boundaries.json`: boundaries mesclados e rotas ligadas.
- `.aidevkit/graph.merged.json`: grafo do Graphify (`graphify-out/graph.json`, intocado) mais os nós e arestas de fronteira. Decisão e aceite: `docs/decisions/0001-graphify-merged-graph.md`.

Versão do Graphify validada pelo teste de contrato: `0.9.65`.

## Adapters

`adapters/<lang>/adapter.json` declara `lang`, `detect`, `inputs`, `exclude` e o comando. O adapter `dotnet` usa Roslyn; o `ts` usa ts-morph (precisa de `npm ci --prefix adapters/ts`). Adapter sem a ferramenta fica `skipped`, com aviso.

### Adapters léxicos (python, go, rust, java, php, ruby)

Um motor compartilhado em `adapters/lexical/` (Node, sem dependência): remove comentários preservando linhas, lê literais e interpolações de cada linguagem e acha o dono (função, método, classe) por linha. Cada `adapters/<lang>/adapter.json` só aponta para `lexical/bin/boundaries.mjs --lang <lang>`. Heurístico, não AST.

| lang | serve (`http_serves`) | chama (`http_calls`) | config (`reads_config`) |
|---|---|---|---|
| python | FastAPI `@router.get` (`APIRouter(prefix=)`), Flask `@app.route(methods=)` (`Blueprint(url_prefix=)`) | `requests`, `httpx` | `os.getenv`, `os.environ` |
| go | gin/echo `r.GET` + `x := r.Group("/p")`, chi `r.Get` + `r.Route("/p", func…)`, net/http `HandleFunc("POST /x")` (sem verbo = `ANY`) | `http.Get/Post`, `http.NewRequest` | `os.Getenv`, `os.LookupEnv` |
| rust | axum `.route(get(h))` + `.nest("/p", fn()/var)`, actix `#[get]`, `web::scope("/p").route(…)`, `web::resource("/r").route(web::get().to(h))` | `reqwest::get`, `client.<verbo>` | `env::var`, `env!` |
| java/kotlin | Spring `@RequestMapping` (sem `method` = `ANY`) + `@GetMapping`…, JAX-RS `@Path` + `@GET`…; lê `.java` e `.kt` | RestTemplate, WebClient | `System.getenv`, `@Value("${a.b}")` |
| php | Laravel `Route::get/any/match/resource/apiResource`, `Route::prefix()->group`, `Route::group(['prefix'])`; Symfony `#[Route]` (classe = prefixo) | `Http::`, Guzzle `->request` | `getenv`, `env()`, `$_ENV` |
| ruby | Rails `routes.rb` (`namespace`, `scope`, `resources`/`resource` aninhados, `only:/except:`, `match via:`, `get :sym`), Sinatra | HTTParty, Faraday, `Net::HTTP` | `ENV[]`, `ENV.fetch` |

Além de rotas: Spring DI vira `di_binds` (interface do projeto → classe `@Service/@Component/@Repository/@Controller/@RestController` que a `implements`; passada em dois tempos, lifetime `Singleton`). Mensageria vira nó `msg:<tópico>` (kind `topic`) com `publishes`/`consumes`: Java `kafkaTemplate.send`, `rabbitTemplate.convertAndSend`, `@KafkaListener`, `@RabbitListener`; Python Celery (`msg:celery:<tarefa>`) e Kafka `producer.send/produce`, `KafkaConsumer`; Go `kafka.Writer/Reader{Topic:}`; Ruby Sidekiq (`msg:sidekiq:<Classe>`).

Ids: `py:`, `go:`, `rs:`, `java:`, `php:`, `rb:` + `<arquivo>#<dono>`; env vira `cfg:env:<NOME>`. Rota registrada por chamada (gin, axum, Laravel, Rails) tem como dono o handler citado, no arquivo do registro.

### Adapter TS (ts-morph)

Além de `http_calls` (fetch, axios, clientes configurados), emite `http_serves` e `reads_config`:

- Express/Fastify/Hono/Koa-router: `<recv>.<verbo>('/p', handler)` com recv em `app|router|server|fastify|api|routes|r` ou variável atribuída de `express()`, `express.Router()`, `Router()`, `fastify()`, `new Hono()`. `all` vira `ANY`. Dono: handler nomeado (identificador ou `function nome`); arrow anônima usa o dono envolvente ou `<module>`. `x.use('/prefixo', router)` (e `route`) aplica o prefixo às rotas do router no mesmo arquivo. Registro com handler nunca vira `http_calls`.
- NestJS: `@Controller('p')` + `@Get(':id')`/`@Post()`/… → dono `Classe.metodo`.
- Config: `process.env.X`, `process.env['X']`, `const { X } = process.env` → `cfg:env:X`.

### Rota `ANY`

`http:ANY /p` (servidor que aceita qualquer verbo) atende clientes de qualquer verbo no mesmo path: `joinRoutes`, `aidevkit route GET /p` e o grafo mesclado (link `http_any` da rota do cliente para a rota ANY) a consideram. ANY só é órfã se nenhum verbo tem cliente.

## H8 `impact-brief`

Hook PreToolUse em `Edit|MultiEdit`. Antes de editar um arquivo com impacto (chamadores acima de `impactBrief.minCallers` ou fronteira no arquivo), mostra o resumo ao modelo.

- Modo padrão `denyOnce`: a 1ª tentativa de edição do arquivo na sessão é negada com o resumo; a seguinte passa. Motivo: o PreToolUse aceita `additionalContext`, mas ele chega ao modelo junto do resultado da ferramenta, isto é, depois da edição aplicada (documentação oficial em `code.claude.com/docs/en/hooks`, lida em 2026-11-23). Só o `deny` entrega o resumo antes.
- Modo `additionalContext`: sem round-trip; o resumo chega com o resultado da 1ª edição.
- Fail-open: erro, graphify ausente ou sessão com id inválido liberam a edição e registram em `hooks.log`.
- Com `.aidevkit/testmap.json` (Fase 7), o resumo ganha a linha `testes:`.

## Latências medidas

- `graphify affected <id> --depth 1` num grafo de 12 nós: 454 a 540 ms (Windows, 3 execuções).
- H8 com cache frio: orçamento total de 1,2 s para até 3 símbolos em paralelo; o que estourar some da linha de chamadores.
- Sem `.aidevkit/graph.merged.json` nem `graphify-out/graph.json`: libera em menos de 300 ms, sem processo filho.

## Limitações

- Adapters léxicos: heurísticos, sem AST. Prefixo de grupo vale por escopo léxico (variável `Group` por função; `nest` só para função/variável do mesmo arquivo); rotas sem verbo explícito saem como `ANY`. DI só Spring, só interface declarada no projeto e nome de tipo único (nome ambíguo não gera aresta); sem DI para as demais linguagens. Mensageria só com tópico literal; Kotlin cobre Spring/`RestTemplate` básicos (sem `object`, extensões ou DSL de rotas).
- DI com 0 ou várias implementações, registro explícito e factories: o grafo não decide; use Serena `find_implementations`.
- Chamadas HTTP com URL dinâmica entram como `guess` e podem não ligar a uma rota.
- O índice é um instantâneo: rode `aidevkit index` depois de mudanças estruturais.
