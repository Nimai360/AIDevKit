// Extras do adapter TS: app.all → ANY, prefixo aninhado, cliente api.* com config não vira rota servida.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ADAPTER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = fs.existsSync(path.join(ADAPTER, 'node_modules', 'ts-morph')) ? false : 'ts-morph ausente (npm ci --prefix adapters/ts)';

test('app.all → ANY; use aninhado compõe prefixos; api.get(url, config) segue cliente', { skip }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tsx-'));
  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"include":["src"]}');
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 's.ts'), `
const app = express();
const v1 = express.Router();
const users = Router();
function health() {}
app.all('/health', health);
users.get('/', (req: any, res: any) => {});
v1.use('/users', users);
app.use('/v1', v1);
export async function load() { return api.get('/items', { params: {} }); }
`);
  const { extractBoundaries } = await import('../src/extract.mjs');
  const d = extractBoundaries({ root, config: { boundaries: {}, guards: { syncedPaths: [] } } });
  const has = (kind, from, to) => d.edges.some((e) => e.kind === kind && e.from === from && e.to === to);
  assert.ok(has('http_serves', 'ts:src/s.ts#health', 'http:ANY /health'));
  assert.ok(has('http_serves', 'ts:src/s.ts#<module>', 'http:GET /v1/users'));
  assert.ok(has('http_calls', 'ts:src/s.ts#load', 'http:GET /items'));
});

test('api.get(url, configIdentificador) é cliente: `api` só é servidor se atribuído de express()/Router()/fastify()/Hono', { skip }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tsy-'));
  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"include":["src"]}');
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'c.ts'), `
const api = axios.create({ baseURL: '/x' });
const cfg = { headers: {} };
export async function list() { return api.get('/users', cfg); }
`);
  fs.writeFileSync(path.join(root, 'src', 's.ts'), `
const api = express.Router();
function users() {}
api.get('/users', users);
`);
  const { extractBoundaries } = await import('../src/extract.mjs');
  const d = extractBoundaries({ root, config: { boundaries: {}, guards: { syncedPaths: [] } } });
  const has = (kind, from, to) => d.edges.some((e) => e.kind === kind && e.from === from && e.to === to);
  assert.ok(has('http_calls', 'ts:src/c.ts#list', 'http:GET /users'), JSON.stringify(d.edges));
  assert.ok(!has('http_serves', 'ts:src/c.ts#cfg', 'http:GET /users'), 'cliente virou rota');
  assert.ok(has('http_serves', 'ts:src/s.ts#users', 'http:GET /users'));
});
