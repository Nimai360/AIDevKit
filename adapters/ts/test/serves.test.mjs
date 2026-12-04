// ACCEPT: adapter TS também emite rotas servidas (Express, Fastify, Hono, NestJS) e leitura de process.env.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBoundaries } from '../../../cli/src/index/schema.mjs';

const ADAPTER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = fs.existsSync(path.join(ADAPTER, 'node_modules', 'ts-morph')) ? false : 'ts-morph ausente (npm ci --prefix adapters/ts)';
const CONFIG = { boundaries: {}, guards: { syncedPaths: [] } };

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tss-'));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return root;
}
async function extract(files) {
  const { extractBoundaries } = await import('../src/extract.mjs');
  const d = extractBoundaries({ root: project(files), config: CONFIG });
  assert.deepEqual(validateBoundaries(d).errors, []);
  return d;
}
function has(d, kind, from, to) {
  assert.ok(d.edges.some((e) => e.kind === kind && e.from === from && e.to === to),
    `falta ${kind} ${from} -> ${to}\n${JSON.stringify(d.edges.map((e) => `${e.kind} ${e.from} -> ${e.to}`), null, 1)}`);
}

test('express/fastify/hono: app.get, router.post com handler nomeado, router.use(prefixo)', { skip }, async () => {
  const d = await extract({
    'tsconfig.json': '{"compilerOptions":{"allowJs":true},"include":["src"]}',
    'src/server.ts': `
import express from 'express';
const app = express();
const router = express.Router();
export function listUsers(req: any, res: any) { res.json([]); }
app.get('/api/users', listUsers);
router.post('/orders/:id/pay', async (req: any, res: any) => { res.end(); });
app.use('/api/v2', router);
fastify.delete('/api/cache', function flush() {});
`,
  });
  has(d, 'http_serves', 'ts:src/server.ts#listUsers', 'http:GET /api/users');
  has(d, 'http_serves', 'ts:src/server.ts#<module>', 'http:POST /api/v2/orders/{}/pay');
  has(d, 'http_serves', 'ts:src/server.ts#flush', 'http:DELETE /api/cache');
  assert.ok(!d.edges.some((e) => e.kind === 'http_calls' && e.to === 'http:GET /api/users'), 'app.get de servidor não é chamada de cliente');
});

test('NestJS: @Controller prefixo + @Get/@Post', { skip }, async () => {
  const d = await extract({
    'tsconfig.json': '{"compilerOptions":{"experimentalDecorators":true},"include":["src"]}',
    'src/cats.controller.ts': `
@Controller('cats')
export class CatsController {
  @Get(':id')
  findOne() { return process.env.CATS_DB; }
  @Post()
  create() { return 1; }
}
`,
  });
  has(d, 'http_serves', 'ts:src/cats.controller.ts#CatsController.findOne', 'http:GET /cats/{}');
  has(d, 'http_serves', 'ts:src/cats.controller.ts#CatsController.create', 'http:POST /cats');
  has(d, 'reads_config', 'ts:src/cats.controller.ts#CatsController.findOne', 'cfg:env:CATS_DB');
});

test('process.env: ponto, colchete e desestruturação', { skip }, async () => {
  const d = await extract({
    'tsconfig.json': '{"include":["src"]}',
    'src/cfg.ts': `
export function load() {
  const a = process.env.API_URL;
  const b = process.env['API_KEY'];
  const { PORT } = process.env;
  return [a, b, PORT];
}
`,
  });
  for (const n of ['API_URL', 'API_KEY', 'PORT']) has(d, 'reads_config', 'ts:src/cfg.ts#load', `cfg:env:${n}`);
});
