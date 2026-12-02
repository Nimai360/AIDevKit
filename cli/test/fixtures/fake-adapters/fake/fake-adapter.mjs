// Adapter falso para testes do núcleo (contrato: specs/005-fase-5-fronteiras/contracts/adapter.md).
// Env: FAKE_EXIT=<n> sai com n e stderr; FAKE_INVALID=1 escreve aresta de kind inválido.
import fs from 'node:fs';
import path from 'node:path';

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const root = arg('root');
const out = arg('out');
// `node --test` sem argumentos carrega todo .mjs sob test/: sem --out não é uma execução de adapter.
if (!out) process.exit(0);
const config = JSON.parse(fs.readFileSync(arg('config'), 'utf8'));
if (process.env.FAKE_EXIT) {
  process.stderr.write('aviso: rode fake restore em projeto.fake\n');
  process.exit(Number(process.env.FAKE_EXIT));
}
process.stderr.write('aviso: adapter falso\n');
const files = fs.readdirSync(root).filter((f) => f.endsWith('.fake')).length;
const doc = {
  version: 1,
  generatedAt: '2026-11-23T00:00:00.000Z',
  commit: null,
  lang: 'fake',
  nodes: [
    { id: 'http:POST /api/receive', kind: 'route', method: 'POST', path: '/api/receive' },
    { id: 'ts:acme-web/src/api/receive.ts#sendReceive', kind: 'method', name: 'sendReceive', file: 'acme-web/src/api/receive.ts', line: 1, lang: 'ts' },
  ],
  edges: [
    { from: 'ts:acme-web/src/api/receive.ts#sendReceive', to: 'http:POST /api/receive', kind: process.env.FAKE_INVALID ? 'calls' : 'http_calls', meta: { confidence: 'exact', at: 'acme-web/src/api/receive.ts:2', client: config?.boundaries?.client ?? 'fetch' } },
  ],
  stats: { files, unresolved: 0 },
};
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out + '.tmp', JSON.stringify(doc, null, 2));
fs.renameSync(out + '.tmp', out);
