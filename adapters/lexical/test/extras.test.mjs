// ACCEPT (rodada 2): prefixos de grupo, rotas antes ignoradas, ANY, Kotlin, JAX-RS, Symfony, Spring DI e mensageria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateBoundaries } from '../../../cli/src/index/schema.mjs';

const CONFIG = { boundaries: {}, guards: { syncedPaths: [] } };
function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-lex2-'));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body.replace(/^\n/, ''));
  }
  return root;
}
async function extract(lang, files) {
  const { extractBoundaries } = await import('../src/extract.mjs');
  const doc = extractBoundaries({ root: project(files), config: CONFIG, lang });
  assert.deepEqual(validateBoundaries(doc).errors, []);
  return doc;
}
const routesOf = (doc, kind = 'http_serves') => doc.edges.filter((e) => e.kind === kind).map((e) => `${e.from} -> ${e.to}`).sort();
function has(doc, kind, from, to, meta = {}) {
  const e = doc.edges.find((x) => x.kind === kind && x.from === from && x.to === to);
  assert.ok(e, `falta ${kind} ${from} -> ${to}\n${JSON.stringify(doc.edges.map((x) => `${x.kind} ${x.from} -> ${x.to}`), null, 1)}`);
  for (const [k, v] of Object.entries(meta)) assert.equal(e.meta?.[k], v, `meta.${k}`);
}

test('python: APIRouter(prefix=) e Blueprint(url_prefix=)', async () => {
  const d = await extract('python', { 'app/r.py': `
from fastapi import APIRouter
from flask import Blueprint
router = APIRouter(prefix="/api/v1", tags=["x"])
bp = Blueprint("admin", __name__, url_prefix="/admin")

@router.get("/items/{id}")
def item(id): ...

@bp.route("/users", methods=["DELETE"])
def drop(): ...
` });
  has(d, 'http_serves', 'py:app/r.py#item', 'http:GET /api/v1/items/{}');
  has(d, 'http_serves', 'py:app/r.py#drop', 'http:DELETE /admin/users');
});

test('go: Group encadeado (gin/echo), chi Route e net/http sem verbo → ANY', async () => {
  const d = await extract('go', { 'main.go': `
package main

func routes(r *gin.Engine, c chi.Router) {
	api := r.Group("/api")
	v1 := api.Group("/v1")
	v1.GET("/users", listUsers)
	c.Route("/admin", func(r chi.Router) {
		r.Delete("/cache", flush)
	})
	http.HandleFunc("/legacy", legacy)
}
` });
  has(d, 'http_serves', 'go:main.go#listUsers', 'http:GET /api/v1/users');
  has(d, 'http_serves', 'go:main.go#flush', 'http:DELETE /admin/cache');
  has(d, 'http_serves', 'go:main.go#legacy', 'http:ANY /legacy');
});

test('rust: axum nest com função de rotas e actix scope/resource', async () => {
  const d = await extract('rust', { 'src/main.rs': `
fn app() -> Router {
    Router::new().nest("/api", api_routes())
}

fn api_routes() -> Router {
    Router::new().route("/users", get(list_users))
}

fn config(cfg: &mut web::ServiceConfig) {
    cfg.service(web::scope("/v2").route("/ping", web::get().to(ping)));
    cfg.service(web::resource("/res").route(web::post().to(create_res)));
}
` });
  has(d, 'http_serves', 'rs:src/main.rs#list_users', 'http:GET /api/users');
  has(d, 'http_serves', 'rs:src/main.rs#ping', 'http:GET /v2/ping');
  has(d, 'http_serves', 'rs:src/main.rs#create_res', 'http:POST /res');
});

test('php: Route::prefix()->group, Route::group([prefix]), resource, apiResource, match, any', async () => {
  const d = await extract('php', { 'routes/web.php': `
<?php
Route::prefix('admin')->group(function () {
    Route::get('/users', [UserController::class, 'index']);
});
Route::group(['prefix' => 'v2'], function () {
    Route::post('/orders', [OrderController::class, 'store']);
});
Route::resource('photos', PhotoController::class);
Route::apiResource('tags', TagController::class);
Route::match(['get', 'post'], '/search', [SearchController::class, 'run']);
Route::any('/hook', [HookController::class, 'handle']);
` });
  const f = 'php:routes/web.php';
  has(d, 'http_serves', `${f}#UserController.index`, 'http:GET /admin/users');
  has(d, 'http_serves', `${f}#OrderController.store`, 'http:POST /v2/orders');
  for (const [m, p, a] of [['GET', '/photos', 'index'], ['GET', '/photos/create', 'create'], ['POST', '/photos', 'store'], ['GET', '/photos/{}', 'show'],
    ['GET', '/photos/{}/edit', 'edit'], ['PUT', '/photos/{}', 'update'], ['PATCH', '/photos/{}', 'update'], ['DELETE', '/photos/{}', 'destroy']]) {
    has(d, 'http_serves', `${f}#PhotoController.${a}`, `http:${m} ${p}`);
  }
  has(d, 'http_serves', `${f}#TagController.index`, 'http:GET /tags');
  assert.ok(!d.nodes.some((n) => n.id === 'http:GET /tags/create'), 'apiResource sem create');
  has(d, 'http_serves', `${f}#SearchController.run`, 'http:GET /search');
  has(d, 'http_serves', `${f}#SearchController.run`, 'http:POST /search');
  has(d, 'http_serves', `${f}#HookController.handle`, 'http:ANY /hook');
});

test('php: Symfony #[Route] com prefixo de classe', async () => {
  const d = await extract('php', { 'src/Controller/Shop.php': `
<?php
#[Route('/shop')]
class Shop {
    #[Route('/cart', methods: ['GET'])]
    public function cart() {}
}
` });
  has(d, 'http_serves', 'php:src/Controller/Shop.php#Shop.cart', 'http:GET /shop/cart');
});

test('ruby: match via:, get :simbolo, resource singular e resources aninhado', async () => {
  const d = await extract('ruby', { 'config/routes.rb': `
Rails.application.routes.draw do
  match 'search', to: 'search#run', via: [:get, :post]
  scope '/admin' do
    get :status, to: 'health#status'
  end
  resource :profile, only: [:show]
  resources :posts, only: [:index] do
    resources :comments, only: [:create]
  end
end
` });
  const f = 'rb:config/routes.rb';
  has(d, 'http_serves', `${f}#search.run`, 'http:GET /search');
  has(d, 'http_serves', `${f}#search.run`, 'http:POST /search');
  has(d, 'http_serves', `${f}#health.status`, 'http:GET /admin/status');
  has(d, 'http_serves', `${f}#profiles.show`, 'http:GET /profile');
  has(d, 'http_serves', `${f}#posts.index`, 'http:GET /posts');
  has(d, 'http_serves', `${f}#comments.create`, 'http:POST /posts/{}/comments');
});

test('java: JAX-RS, @RequestMapping sem método → ANY, method = RequestMethod.PUT', async () => {
  const d = await extract('java', { 'src/A.java': `
@Path("/api/books")
public class BookResource {
    @GET
    @Path("/{id}")
    public Book get(long id) { return null; }

    @POST
    public Book add(Book b) { return null; }
}
`, 'src/B.java': `
@RestController
public class Legacy {
    @RequestMapping("/old")
    public String old() { return ""; }

    @RequestMapping(value = "/put", method = RequestMethod.PUT)
    public String put() { return ""; }
}
` });
  has(d, 'http_serves', 'java:src/A.java#BookResource.get', 'http:GET /api/books/{}');
  has(d, 'http_serves', 'java:src/A.java#BookResource.add', 'http:POST /api/books');
  has(d, 'http_serves', 'java:src/B.java#Legacy.old', 'http:ANY /old');
  has(d, 'http_serves', 'java:src/B.java#Legacy.put', 'http:PUT /put');
});

test('java/kotlin: Spring em .kt é lido pelo adapter java', async () => {
  const d = await extract('java', { 'src/main/kotlin/acme/Ping.kt': `
@RestController
@RequestMapping("/api")
class PingController(private val client: RestTemplate) {
    @GetMapping("/ping")
    fun ping(): String {
        val key = System.getenv("PING_KEY")
        client.getForObject("/api/pong", String::class.java)
        return "ok"
    }
}
` });
  const f = 'java:src/main/kotlin/acme/Ping.kt#PingController.ping';
  has(d, 'http_serves', f, 'http:GET /api/ping');
  has(d, 'http_calls', f, 'http:GET /api/pong', { confidence: 'exact' });
  has(d, 'reads_config', f, 'cfg:env:PING_KEY');
});

test('java: Spring DI (interface → @Service/@Component/@Repository) e Kafka/Rabbit', async () => {
  const d = await extract('java', {
    'src/Gateway.java': 'public interface PaymentGateway { void pay(); }\n',
    'src/Stripe.java': `
@Service
public class StripeGateway implements PaymentGateway, Closeable {
    public void pay() {
        kafkaTemplate.send("payments.done", evt);
        rabbitTemplate.convertAndSend("audit", evt);
    }
}
`,
    'src/Listener.java': `
@Component
public class OrderListener {
    @KafkaListener(topics = "orders.created", groupId = "g")
    public void onOrder(String m) {}

    @RabbitListener(queues = "audit")
    public void onAudit(String m) {}
}
`,
  });
  has(d, 'di_binds', 'java:src/Gateway.java#PaymentGateway', 'java:src/Stripe.java#StripeGateway', { lifetime: 'Singleton' });
  assert.ok(!d.edges.some((e) => e.kind === 'di_binds' && e.from.endsWith('#Closeable')), 'interface fora do projeto não vira binding');
  has(d, 'publishes', 'java:src/Stripe.java#StripeGateway.pay', 'msg:payments.done');
  has(d, 'publishes', 'java:src/Stripe.java#StripeGateway.pay', 'msg:audit');
  has(d, 'consumes', 'msg:orders.created', 'java:src/Listener.java#OrderListener.onOrder');
  has(d, 'consumes', 'msg:audit', 'java:src/Listener.java#OrderListener.onAudit');
  const topic = d.nodes.find((n) => n.id === 'msg:audit');
  assert.equal(topic.kind, 'topic');
});

test('python: Celery task e .delay(), Kafka producer.send/KafkaConsumer', async () => {
  const d = await extract('python', { 'w.py': `
from celery import shared_task

@shared_task
def resize(img_id): ...

def upload(img_id):
    resize.delay(img_id)
    producer.send("images.uploaded", b"x")

consumer = KafkaConsumer("images.uploaded", group_id="g")
` });
  has(d, 'consumes', 'msg:celery:resize', 'py:w.py#resize');
  has(d, 'publishes', 'py:w.py#upload', 'msg:celery:resize');
  has(d, 'publishes', 'py:w.py#upload', 'msg:images.uploaded');
  has(d, 'consumes', 'msg:images.uploaded', 'py:w.py#<module>');
});
