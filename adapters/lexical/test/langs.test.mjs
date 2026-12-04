// ACCEPT dos adapters léxicos (python, go, rust, java, php, ruby). Zero deps: roda sempre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateBoundaries } from '../../../cli/src/index/schema.mjs';
import { discoverAdapters, runAdapter } from '../../../cli/src/index/adapters.mjs';
import { STACK_ORDER } from '../../../cli/src/init/stacks.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LEXICAL = path.resolve(HERE, '..');
const ADAPTERS = path.resolve(LEXICAL, '..');
const LANGS = ['python', 'go', 'rust', 'java', 'php', 'ruby'];
const CONFIG = { boundaries: {}, guards: { syncedPaths: [] } };

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-lex-'));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body.replace(/^\n/, ''));
  }
  return root;
}
const lineOf = (body, needle) => body.replace(/^\n/, '').split('\n').findIndex((l) => l.includes(needle)) + 1;

async function extract(lang, files, config = CONFIG) {
  const { extractBoundaries } = await import('../src/extract.mjs');
  const doc = extractBoundaries({ root: project(files), config, lang });
  assert.deepEqual(validateBoundaries(doc).errors, [], 'saída fora do schema');
  assert.equal(doc.lang, lang);
  return doc;
}
const edge = (doc, kind, from, to) => doc.edges.find((e) => e.kind === kind && e.from === from && e.to === to);
function expectEdges(doc, kind, pairs) {
  for (const [from, to, meta = {}] of pairs) {
    const e = edge(doc, kind, from, to);
    assert.ok(e, `falta ${kind} ${from} → ${to}\narestas: ${JSON.stringify(doc.edges.map((x) => `${x.kind} ${x.from} → ${x.to}`), null, 1)}`);
    for (const [k, v] of Object.entries(meta)) assert.equal(e.meta?.[k], v, `${from} → ${to}: meta.${k}`);
  }
}
const noCommented = (doc) => assert.ok(!doc.nodes.some((n) => n.kind === 'route' && n.path.includes('commented')), 'chamada em comentário virou aresta');

// ---------- Python ----------
const PY = `
import os
import requests
from fastapi import APIRouter

router = APIRouter()
API = os.getenv("API_BASE")

@router.get("/api/users/{user_id}")
def get_user(user_id: int):
    return {}

@app.route("/api/upload", methods=["POST"])
def upload():
    token = os.environ["UPLOAD_TOKEN"]
    return ""

class Client:
    def send(self, rid):
        # requests.get("/api/commented")
        return requests.post(f"{API}/api/receive/{rid}", json={})

def dynamic(url):
    return requests.get(url)
`;
test('python: FastAPI/Flask serves, requests calls, env config', async () => {
  const d = await extract('python', { 'app/api.py': PY });
  const f = 'py:app/api.py';
  expectEdges(d, 'http_serves', [[`${f}#get_user`, 'http:GET /api/users/{}'], [`${f}#upload`, 'http:POST /api/upload']]);
  expectEdges(d, 'http_calls', [[`${f}#Client.send`, 'http:POST /api/receive/{}', { confidence: 'template', client: 'requests', at: `app/api.py:${lineOf(PY, 'requests.post(')}` }]]);
  expectEdges(d, 'reads_config', [[`${f}#upload`, 'cfg:env:UPLOAD_TOKEN'], [`${f}#<module>`, 'cfg:env:API_BASE']]);
  const owner = d.nodes.find((n) => n.id === `${f}#get_user`);
  assert.equal(owner.kind, 'method');
  assert.equal(owner.file, 'app/api.py');
  assert.equal(owner.line, lineOf(PY, 'def get_user'));
  assert.equal(d.stats.unresolved, 1, 'requests.get(url) dinâmico');
  noCommented(d);
});

// ---------- Go ----------
const GO = `
package main

import (
	"net/http"
	"os"
)

func routes(r *gin.Engine) {
	r.GET("/api/health", health)
	r.POST("/api/files/:id", handlers.SaveFile)
	http.HandleFunc("POST /api/receive", receive)
}

func (c *Client) Fetch(id string) error {
	base := os.Getenv("FILES_URL")
	// http.Get("/api/commented")
	resp, err := http.Get(base + "/api/files/" + id)
	req, _ := http.NewRequest("DELETE", "/api/files/1", nil)
	_ = req
	_ = resp
	return err
}
`;
test('go: gin/net/http serves, http.Get/NewRequest calls, os.Getenv', async () => {
  const d = await extract('go', { 'cmd/server/main.go': GO });
  const f = 'go:cmd/server/main.go';
  expectEdges(d, 'http_serves', [
    [`${f}#health`, 'http:GET /api/health'],
    [`${f}#handlers.SaveFile`, 'http:POST /api/files/{}'],
    [`${f}#receive`, 'http:POST /api/receive'],
  ]);
  expectEdges(d, 'http_calls', [
    [`${f}#Client.Fetch`, 'http:GET /api/files/{}', { confidence: 'guess' }],
    [`${f}#Client.Fetch`, 'http:DELETE /api/files/1', { confidence: 'exact' }],
  ]);
  expectEdges(d, 'reads_config', [[`${f}#Client.Fetch`, 'cfg:env:FILES_URL']]);
  assert.ok(!d.edges.some((e) => e.kind === 'http_serves' && e.to === 'http:GET /api/files/{}'), 'http.Get é cliente, não rota');
  noCommented(d);
});

// ---------- Rust ----------
const RS = `
use axum::{routing::{get, post}, Router};

fn app() -> Router {
    Router::new()
        .route("/api/items", get(list_items).post(create_item))
        .route("/api/items/:id", get(get_item))
}

#[delete("/api/items/{id}")]
async fn delete_item() -> impl Responder { "" }

async fn sync(client: &reqwest::Client, base: &str, id: u32) {
    let key = std::env::var("SYNC_KEY").unwrap();
    let cache = map.get("not-a-route");
    // client.get("/api/commented")
    client.post("http://svc/api/sync").send().await;
    reqwest::get(format!("{}/api/items/{}", base, id)).await;
}
`;
test('rust: axum/actix serves, reqwest calls, env::var', async () => {
  const d = await extract('rust', { 'src/main.rs': RS });
  const f = 'rs:src/main.rs';
  expectEdges(d, 'http_serves', [
    [`${f}#list_items`, 'http:GET /api/items'],
    [`${f}#create_item`, 'http:POST /api/items'],
    [`${f}#get_item`, 'http:GET /api/items/{}'],
    [`${f}#delete_item`, 'http:DELETE /api/items/{}'],
  ]);
  expectEdges(d, 'http_calls', [
    [`${f}#sync`, 'http:POST /api/sync', { confidence: 'exact' }],
    [`${f}#sync`, 'http:GET /api/items/{}', { confidence: 'template' }],
  ]);
  expectEdges(d, 'reads_config', [[`${f}#sync`, 'cfg:env:SYNC_KEY']]);
  assert.ok(!d.nodes.some((n) => n.kind === 'route' && n.path.includes('not-a-route')), 'map.get não é cliente HTTP');
  noCommented(d);
});

// ---------- Java ----------
const JAVA = `
package acme;

@RestController
@RequestMapping("/api/users")
public class UserController {
    @Value("\${billing.url}")
    private String billingUrl;

    @GetMapping("/{id}")
    public User get(@PathVariable long id) { return null; }

    @PostMapping
    public User create(@RequestBody User u) {
        String key = System.getenv("USERS_KEY");
        return null;
    }

    public void notify(long id) {
        // restTemplate.getForObject("/api/commented", String.class);
        restTemplate.postForEntity("/api/notify/" + id, null, String.class);
        webClient.get().uri("/api/status").retrieve();
    }
}
`;
test('java: Spring serves com prefixo de classe, RestTemplate/WebClient, getenv e @Value', async () => {
  const d = await extract('java', { 'src/main/java/acme/UserController.java': JAVA });
  const f = 'java:src/main/java/acme/UserController.java';
  expectEdges(d, 'http_serves', [[`${f}#UserController.get`, 'http:GET /api/users/{}'], [`${f}#UserController.create`, 'http:POST /api/users']]);
  expectEdges(d, 'http_calls', [
    [`${f}#UserController.notify`, 'http:POST /api/notify/{}', { confidence: 'guess' }],
    [`${f}#UserController.notify`, 'http:GET /api/status', { confidence: 'exact' }],
  ]);
  expectEdges(d, 'reads_config', [[`${f}#UserController.create`, 'cfg:env:USERS_KEY'], [`${f}#UserController`, 'cfg:billing.url']]);
  noCommented(d);
});

// ---------- PHP ----------
const PHP_ROUTES = `
<?php
Route::get('/api/invoices/{id}', [InvoiceController::class, 'show']);
Route::post('/api/invoices', 'InvoiceController@store');
`;
const PHP_SVC = `
<?php
class Billing {
    #[Route('/api/billing/run', methods: ['POST'])]
    public function run($id) {
        $key = getenv('BILLING_KEY');
        $name = $request->get('name');
        // Http::get('/api/commented');
        Http::post('/api/charge', []);
        $this->client->request('PUT', "/api/charge/{$id}");
    }
}
`;
test('php: Laravel/Symfony serves, Http::/Guzzle calls, getenv', async () => {
  const d = await extract('php', { 'routes/api.php': PHP_ROUTES, 'app/Services/Billing.php': PHP_SVC });
  expectEdges(d, 'http_serves', [
    ['php:routes/api.php#InvoiceController.show', 'http:GET /api/invoices/{}'],
    ['php:routes/api.php#InvoiceController.store', 'http:POST /api/invoices'],
    ['php:app/Services/Billing.php#Billing.run', 'http:POST /api/billing/run'],
  ]);
  const f = 'php:app/Services/Billing.php#Billing.run';
  expectEdges(d, 'http_calls', [
    [f, 'http:POST /api/charge', { confidence: 'exact' }],
    [f, 'http:PUT /api/charge/{}', { confidence: 'template' }],
  ]);
  expectEdges(d, 'reads_config', [[f, 'cfg:env:BILLING_KEY']]);
  assert.ok(!d.nodes.some((n) => n.kind === 'route' && n.path === '/name'), '$request->get não é cliente HTTP');
  noCommented(d);
});

// ---------- Ruby ----------
const RB_ROUTES = `
Rails.application.routes.draw do
  namespace :api do
    resources :orders, only: [:index, :show]
    post 'orders/:id/pay', to: 'orders#pay'
  end
  get '/health', to: 'health#show'
end
`;
const RB_SVC = `
class Sync
  def run(id)
    key = ENV.fetch('SYNC_TOKEN')
    # HTTParty.get('/api/commented')
    HTTParty.post("#{BASE}/api/orders/#{id}/pay")
    Faraday.get('/health')
  end
end
`;
test('ruby: Rails routes (namespace, resources only:), HTTParty/Faraday, ENV', async () => {
  const d = await extract('ruby', { 'config/routes.rb': RB_ROUTES, 'app/services/sync.rb': RB_SVC });
  const r = 'rb:config/routes.rb';
  expectEdges(d, 'http_serves', [
    [`${r}#orders.index`, 'http:GET /api/orders'],
    [`${r}#orders.show`, 'http:GET /api/orders/{}'],
    [`${r}#orders.pay`, 'http:POST /api/orders/{}/pay'],
    [`${r}#health.show`, 'http:GET /health'],
  ]);
  assert.ok(!d.nodes.some((n) => n.id === 'http:POST /api/orders'), 'only: exclui create');
  const f = 'rb:app/services/sync.rb#Sync.run';
  expectEdges(d, 'http_calls', [
    [f, 'http:POST /api/orders/{}/pay', { confidence: 'template' }],
    [f, 'http:GET /health', { confidence: 'exact' }],
  ]);
  expectEdges(d, 'reads_config', [[f, 'cfg:env:SYNC_TOKEN']]);
  noCommented(d);
});

// ---------- Contrato com o núcleo ----------
test('cada stack tem adapters/<stack>/adapter.json descoberto pelo núcleo', () => {
  const found = discoverAdapters(ADAPTERS).map((d) => d.lang);
  for (const s of STACK_ORDER) assert.ok(found.includes(s), `sem adapter para ${s}`);
});

for (const lang of LANGS) {
  test(`${lang}: runAdapter (bin via adapter.json) gera saída válida`, async () => {
    const d = discoverAdapters(ADAPTERS).find((x) => x.lang === lang);
    assert.ok(d, lang);
    assert.equal(d.run.cmd, 'node');
    assert.ok(!d.requires, 'adapter léxico não exige ferramenta externa');
    const files = { python: { 'a.py': PY }, go: { 'm.go': GO }, rust: { 'm.rs': RS }, java: { 'U.java': JAVA }, php: { 'r.php': PHP_ROUTES }, ruby: { 'config/routes.rb': RB_ROUTES } }[lang];
    const root = project(files);
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-lex-out-')), 'b.json');
    const runner = { run: async (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return { code: r.status, stdout: r.stdout, stderr: r.stderr }; } };
    const r = await runAdapter({ descriptor: d, root, config: {}, out, runner });
    assert.equal(r.status, 'ok', JSON.stringify(r.warnings));
    assert.ok(r.doc.edges.length > 0);
  });
}

test('ignora diretórios de dependência (venv, vendor, target, node_modules)', async () => {
  const d = await extract('python', { '.venv/lib/x.py': PY, 'venv/y.py': PY, 'node_modules/z.py': PY });
  assert.equal(d.edges.length, 0);
});

test('saída determinística (mesma entrada → mesmos nós e arestas)', async () => {
  const a = await extract('go', { 'm.go': GO });
  const b = await extract('go', { 'm.go': GO });
  assert.deepEqual(a.nodes, b.nodes);
  assert.deepEqual(a.edges, b.edges);
});
