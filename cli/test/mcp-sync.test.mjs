// Fase 9 (US7): `aidevkit mcp sync`. Fixtures só "Acme"; HOME/contas temporários; runner falso (nunca toca o .claude.json real
// nem executa servidor MCP). O valor de segredo da fixture jamais pode aparecer na saída (SC-004a).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeRunner } from './helpers/fake-runner.mjs';
import { main } from '../src/mcp.mjs';
import { planMcpSync, findInlineSecrets } from '../src/mcp/sync.mjs';

const SECRET = 'acme-segredo-123'; // gitleaks:allow (fixture fictícia, não é segredo)
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk mcp '));
const ACME = { command: 'node', args: ['acme.js'], env: { LOG_LEVEL: 'debug', ACME_TOKEN: '${ACME_TOKEN}' } };

function account(home, name, mcpServers, extra = {}) {
  const dir = path.join(home, name);
  fs.mkdirSync(dir, { recursive: true });
  if (mcpServers !== undefined) fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ numStartups: 1, mcpServers, ...extra }, null, 2));
  return dir;
}

async function run(args, { home, runner = fakeRunner({ claude: { code: 0 } }), env = { PATH: process.env.PATH }, os: osName } = {}) {
  const out = [];
  const err = [];
  const code = await main(args, { out: (l) => out.push(l), err: (l) => err.push(l), runner, env, home, ...(osName ? { os: osName } : {}) });
  return { code, out: out.join('\n'), err: err.join('\n'), runner };
}

test('planMcpSync: add, update (só com overwrite), same, conflict, secret; only filtra', () => {
  const from = { a: { command: 'x' }, b: { command: 'y' }, c: { command: 'z' }, d: { command: 'w', env: { ACME_TOKEN: SECRET } } };
  const to = { b: { command: 'y' }, c: { command: 'outro' }, d: { command: 'w' } };
  const p = planMcpSync(from, to, {});
  assert.deepEqual(p.add, ['a']);
  assert.deepEqual(p.same, ['b']);
  assert.deepEqual(p.conflict, ['c']);
  assert.deepEqual(p.update, []);
  assert.deepEqual(p.secret, [{ name: 'd', fields: ['env.ACME_TOKEN'] }]);
  const o = planMcpSync(from, to, { overwrite: true });
  assert.deepEqual(o.update, ['c']);
  assert.deepEqual(o.conflict, []);
  const only = planMcpSync(from, to, { only: 'a' });
  assert.deepEqual(only, { add: ['a'], update: [], same: [], conflict: [], secret: [] });
});

test('findInlineSecrets: literal com nome de segredo, Bearer e args', () => {
  const f = (def) => findInlineSecrets(def).map((s) => s.field);
  assert.deepEqual(f({ env: { ACME_TOKEN: 'abc' } }), ['env.ACME_TOKEN']);
  assert.deepEqual(f({ env: { ACME_TOKEN: '${ACME_TOKEN}' } }), []);
  assert.deepEqual(f({ headers: { Authorization: 'Bearer x' } }), ['headers.Authorization']);
  assert.deepEqual(f({ headers: { Authorization: 'Bearer ${ACME_TOKEN}' } }), []);
  assert.deepEqual(f({ args: ['--api-key', 'x'] }), ['args[1]']);
  assert.deepEqual(f({ args: ['--api-key=x'] }), ['args[0]']);
  assert.deepEqual(f({ args: ['--api-key', '${ACME_KEY}'] }), []);
  assert.deepEqual(f({ env: { LOG_LEVEL: 'debug' }, args: ['--verbose'] }), []);
});

test('sync: backup antes da 1ª chamada; add-json com env da conta destino e JSON igual à origem', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: ACME });
  const B = account(home, '.claude-acme-b', { outro: { command: 'o' } });
  const bkRoot = path.join(B, 'backups');
  let backupSeen = null;
  const runner = fakeRunner({
    claude: () => {
      backupSeen ??= fs.existsSync(bkRoot) ? fs.readdirSync(bkRoot).filter((n) => n.startsWith('mcp-sync-')) : [];
      return { code: 0 };
    },
  });
  const r = await run(['sync', '--from', A, '--to', B], { home, runner });
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(backupSeen.length, 1);
  const bk = path.join(bkRoot, backupSeen[0], 'claude.json.mcpServers.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(bk, 'utf8')), { outro: { command: 'o' } });
  assert.equal(runner.calls.length, 1);
  assert.match(runner.calls[0], /^claude mcp add-json acme .* --scope user$/);
  const args = runner.calls[0].split(' ');
  assert.equal(args[1], 'mcp');
  const json = runner.calls[0].slice('claude mcp add-json acme '.length, -' --scope user'.length);
  assert.deepEqual(JSON.parse(json), ACME);
  assert.equal(runner.callOpts[0].env.CLAUDE_CONFIG_DIR, B);
  assert.match(r.out, /✓ mcp-add acme/);
});

test('sync: segredo inline não é copiado e o valor nunca aparece', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: { command: 'node', env: { ACME_TOKEN: SECRET } }, ok: { command: 'ok' } });
  const B = account(home, '.claude-acme-b', {});
  const r = await run(['sync', '--from', A, '--to', B], { home });
  assert.equal(r.code, 0);
  assert.equal(r.runner.calls.length, 1);
  assert.match(r.runner.calls[0], /add-json ok /);
  assert.match(r.out, /⚠ mcp-secret acme\.env\.ACME_TOKEN/);
  assert.ok(!(r.out + r.err + r.runner.calls.join('\n')).includes(SECRET));
});

test('sync: conflito sem overwrite avisa e não chama; com overwrite faz remove + add-json; igual é inalterado', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: ACME, same: { command: 's' } });
  const B = account(home, '.claude-acme-b', { acme: { command: 'diferente' }, same: { command: 's' } });
  const r1 = await run(['sync', '--from', A, '--to', B], { home });
  assert.equal(r1.code, 0);
  assert.equal(r1.runner.calls.length, 0);
  assert.match(r1.out, /⚠ mcp-conflict acme/);
  assert.match(r1.out, /✓ mcp same — inalterado/);
  const r2 = await run(['sync', '--from', A, '--to', B, '--overwrite'], { home });
  assert.equal(r2.code, 0);
  assert.deepEqual(r2.runner.calls.map((c) => c.split(' ').slice(0, 5).join(' ').replace(/ {.*/, '')), ['claude mcp remove acme --scope', 'claude mcp add-json acme']);
});

test('sync: --dry-run não chama o runner nem cria backup', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: ACME });
  const B = account(home, '.claude-acme-b', {});
  const r = await run(['sync', '--from', A, '--to', B, '--dry-run'], { home });
  assert.equal(r.code, 0);
  assert.equal(r.runner.calls.length, 0);
  assert.match(r.out, /⚠ mcp-add acme — dry-run/);
  assert.ok(!fs.existsSync(path.join(B, 'backups')));
});

test('sync: --to repetido; projects[*].mcpServers ignorado', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: ACME }, { projects: { '/p': { mcpServers: { local: { command: 'l' } } } } });
  const B = account(home, '.claude-acme-b', {});
  const C = account(home, '.claude-acme-c', undefined);
  const r = await run(['sync', '--from', A, '--to', B, '--to', C], { home });
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.runner.calls.length, 2);
  assert.ok(r.runner.calls.every((c) => c.includes('add-json acme ')));
  assert.deepEqual(r.runner.callOpts.map((o) => o.env.CLAUDE_CONFIG_DIR), [B, C]);
  assert.ok(fs.existsSync(path.join(C, 'backups')));
});

test('sync: --from igual a --to é uso inválido (exit 2)', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: ACME });
  const r = await run(['sync', '--from', A, '--to', A], { home });
  assert.equal(r.code, 2);
  assert.equal(r.runner.calls.length, 0);
});

test('sync: --to default usa <home>/.claude.json e env sem CLAUDE_CONFIG_DIR', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: ACME });
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: {} }));
  const r = await run(['sync', '--from', A, '--to', 'default'], { home, env: { PATH: process.env.PATH, CLAUDE_CONFIG_DIR: A } });
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.runner.calls.length, 1);
  assert.ok(!('CLAUDE_CONFIG_DIR' in r.runner.callOpts[0].env));
  assert.ok(fs.readdirSync(path.join(home, '.claude', 'backups')).some((n) => n.startsWith('mcp-sync-')));
});

test('sync: falha do runner dá ✗ e exit 1; JSON com % é pulado com aviso (Windows)', async () => {
  const home = tmp();
  const A = account(home, '.claude-acme', { acme: ACME });
  const B = account(home, '.claude-acme-b', {});
  const bad = fakeRunner({ claude: { code: 1, stderr: 'boom\nsegunda linha' } });
  const r = await run(['sync', '--from', A, '--to', B], { home, runner: bad });
  assert.equal(r.code, 1);
  assert.match(r.out, /✗ mcp-add acme — código 1: boom/);
  const A2 = account(home, '.claude-acme-p', { pct: { command: 'node', args: ['100%'] } });
  const r2 = await run(['sync', '--from', A2, '--to', B], { home, os: 'win32' });
  assert.equal(r2.code, 0);
  assert.equal(r2.runner.calls.length, 0);
  assert.match(r2.out, /⚠ mcp-skip pct/);
});

test('mcp sem subcomando ou subcomando desconhecido: exit 2', async () => {
  const home = tmp();
  assert.equal((await run([], { home })).code, 2);
  assert.equal((await run(['foo'], { home })).code, 2);
});
