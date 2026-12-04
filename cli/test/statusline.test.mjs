import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const mod = await import(new URL(['..', '..', 'home', 'statusline', 'statusline.mjs'].join('/'), import.meta.url).href);
const { render, defaultGit } = mod;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', '..', 'home', 'statusline', 'statusline.mjs');
const fx = (n) => JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'statusline', n), 'utf8'));
const full = fx('full.json');
const minimal = fx('minimal.json');

const porcelain = (head, { dirty = false, oid = '1a2b3c4d5e6f' } = {}) =>
  `# branch.oid ${oid}\n# branch.head ${head}\n${dirty ? '1 .M N... 100644 100644 100644 aaa bbb file.txt\n' : ''}`;
const NC = { NO_COLOR: '1' };
const deps = (over = {}) => ({ env: NC, git: () => porcelain('main', { dirty: true }), readFile: () => 'acme-upload\n', ...over });
const withCtx = (pct) => ({ ...full, context_window: { used_percentage: pct } });

test('render: fixture full', () => {
  assert.equal(render(full, deps()), 'main* | ctx 43% | $0.82 | Opus | cache 91% | dossiê: acme-upload');
});
test('render: sem git → omite branch', () => {
  assert.equal(render(full, deps({ git: () => null })), 'ctx 43% | $0.82 | Opus | cache 91% | dossiê: acme-upload');
});
test('render: branch limpo sem asterisco', () => {
  assert.ok(render(full, deps({ git: () => porcelain('main') })).startsWith('main | ctx'));
});
test('render: HEAD solto → (sha7)', () => {
  assert.ok(render(full, deps({ git: () => porcelain('(detached)') })).startsWith('(1a2b3c4) | '));
});
test('render: sem dossiê → omite segmento', () => {
  const out = render(full, deps({ readFile: () => { throw new Error('ENOENT'); } }));
  assert.equal(out, 'main* | ctx 43% | $0.82 | Opus | cache 91%');
});
test('render: used_percentage null → omite ctx', () => {
  assert.equal(render(minimal, deps({ git: () => null, readFile: () => { throw new Error('x'); } })), 'Opus');
});
test('render: custo 0.5 → "$0.50"', () => {
  assert.match(render({ cost: { total_cost_usd: 0.5 } }, deps()), /\$0\.50/);
});
test('render: dossiê com 60 chars → corta em 40', () => {
  const out = render(full, deps({ readFile: () => `${'a'.repeat(60)}\nsegunda` }));
  assert.ok(out.endsWith(`dossiê: ${'a'.repeat(40)}`));
});

test('render: ctx 59 → sem sufixo', () => {
  const out = render(withCtx(59), deps());
  assert.match(out, /ctx 59%(?! \/)/);
});
test('render: ctx 60 → amarelo com /compact', () => {
  const out = render(withCtx(60), deps({ env: {} }));
  assert.ok(out.includes('\x1b[33mctx 60% /compact'));
});
test('render: ctx 79 → /compact', () => {
  assert.match(render(withCtx(79), deps()), /ctx 79% \/compact/);
});
test('render: ctx 80 → vermelho com /clear', () => {
  const out = render(withCtx(80), deps({ env: {} }));
  assert.ok(out.includes('\x1b[31mctx 80% /clear'));
});
test('render: NO_COLOR → sem ANSI', () => {
  assert.ok(!render(withCtx(85), deps()).includes('\x1b'));
});

test('render: entrada {} → string vazia', () => {
  assert.equal(render({}, deps({ git: () => null, readFile: () => { throw new Error('x'); } })), '');
});
test('render: tipos errados não lançam', () => {
  assert.doesNotThrow(() => render({ model: 5, cost: 'x', workspace: 3, context_window: 'a', prompt_cache: [] }, deps()));
  assert.doesNotThrow(() => render(null, deps()));
  assert.doesNotThrow(() => render('texto', deps()));
});

test('render: trabalho próprio <= 50 ms (média de 100 chamadas)', () => {
  const d = deps();
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) render(full, d);
  assert.ok((performance.now() - t0) / 100 <= 50);
});

const run = (input) => spawnSync(process.execPath, [SCRIPT], { input, encoding: 'utf8', timeout: 1500, env: { ...process.env, NO_COLOR: '1' } });

test('processo: stdin JSON → stdout 1 linha, exit 0', () => {
  const r = run(JSON.stringify({ model: { display_name: 'Opus' }, cost: { total_cost_usd: 1.1 } }));
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /\$1\.10 \| Opus\n$/);
  assert.equal(r.stdout.trimEnd().split('\n').length, 1);
});
test('processo: stdin vazio → exit 0 e stderr vazio', () => {
  const r = run('');
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
});
test('processo: stdin lixo → exit 0', () => {
  const r = run('{{ não é json');
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
});

test('git real: repo temporário sujo → branch + "*"', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk statusline '));
  const g = (...a) => spawnSync('git', ['-C', dir, '-c', 'user.name=Acme', '-c', 'user.email=noreply@acme.example', ...a], { encoding: 'utf8' });
  if (g('init', '-b', 'main').status !== 0) return t.skip('git indisponível');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'um\n');
  g('add', 'a.txt');
  assert.equal(g('commit', '-m', 'init').status, 0);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'dois\n');
  const out = render({ workspace: { current_dir: dir } }, { env: NC, git: (d) => defaultGit(d, { timeoutMs: 10000 }), readFile: () => { throw new Error('x'); } });
  assert.equal(out, 'main*');
});

// --- Fase 9 (D8): doctor aceita os dois comandos e procura em <configDir>/statusline ---
test('statuslineCheck: aceita comando antigo e novo; arquivo em <configDir>/statusline', async () => {
  const { statuslineCheck } = await import('../src/doctor/checks.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk sl9 '));
  const configDir = path.join(dir, '.claude-acme');
  const cmds = ['node "$HOME/.claude/statusline/statusline.mjs"', 'node "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/statusline/statusline.mjs"'];
  for (const command of cmds) {
    const settings = { data: { statusLine: { type: 'command', command } } };
    assert.equal(statuslineCheck({ home: dir, configDir }, settings)[0].status, 'fail');
  }
  fs.mkdirSync(path.join(configDir, 'statusline'), { recursive: true });
  fs.writeFileSync(path.join(configDir, 'statusline', 'statusline.mjs'), 'x\n');
  for (const command of cmds) {
    const settings = { data: { statusLine: { type: 'command', command } } };
    assert.equal(statuslineCheck({ home: dir, configDir }, settings)[0].status, 'ok');
  }
});
