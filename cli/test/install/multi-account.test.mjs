// Fase 9 (US3): várias contas num install/sync. Duas contas com settings.json, CLAUDE.md e rules/ linkados
// para uma pasta base compartilhada. Fixtures só "Acme"; HOME temporário; env controlado pelo teste.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { toolPins } from '../helpers/tool-pins.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { main as install } from '../../src/install.mjs';
import { main as sync } from '../../src/sync.mjs';

const KIT = fileURLToPath(new URL('../../../', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/settings/settings.crlf.json', import.meta.url));
const TOOLS = toolPins({ include: ['codex'] });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk multi '));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const norm = (p) => path.resolve(p).toLowerCase();

class NoLink extends Error {}
function link(target, file, type) {
  try {
    fs.symlinkSync(target, file, process.platform === 'win32' && type === 'dir' ? 'junction' : type);
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') throw new NoLink(e.code);
    throw e;
  }
}

// home/<.claude-shared> com settings.json, CLAUDE.md e rules/; contas A e B linkam os três.
function fixture({ claudeMd = 'kit' } = {}) {
  const home = tmp();
  const base = path.join(home, '.claude-shared');
  fs.mkdirSync(path.join(base, 'rules'), { recursive: true });
  fs.copyFileSync(FIXTURE, path.join(base, 'settings.json'));
  if (claudeMd === 'kit') fs.copyFileSync(path.join(KIT, 'home', 'CLAUDE.md'), path.join(base, 'CLAUDE.md'));
  else fs.writeFileSync(path.join(base, 'CLAUDE.md'), claudeMd);
  fs.writeFileSync(path.join(base, 'rules', 'acme.md'), '# regra Acme\n');
  const mk = (name) => {
    const dir = path.join(home, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.credentials.json'), '{}');
    link(path.join(base, 'settings.json'), path.join(dir, 'settings.json'), 'file');
    link(path.join(base, 'CLAUDE.md'), path.join(dir, 'CLAUDE.md'), 'file');
    link(path.join(base, 'rules'), path.join(dir, 'rules'), 'dir');
    return dir;
  };
  return { home, base, A: mk('.claude-acme'), B: mk('.claude-acme-alt') };
}

function runner({ onClaude, failFor } = {}) {
  const state = new Map(); // por conta: { installed, markets }
  const of = (opts) => {
    const k = norm(opts.env?.CLAUDE_CONFIG_DIR ?? 'default');
    if (!state.has(k)) state.set(k, { installed: new Set(), markets: [] });
    return state.get(k);
  };
  const table = {
    node: { stdout: 'v22.13.0' },
    git: { stdout: 'git version 2.45.0' },
    python: { stdout: 'Python 3.12.0' },
    ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
  };
  table.claude = (args, opts) => {
    onClaude?.(args, opts);
    const s = of(opts);
    const k = args.join(' ');
    if (failFor && opts.env?.CLAUDE_CONFIG_DIR && norm(opts.env.CLAUDE_CONFIG_DIR) === norm(failFor) && args[1] === 'marketplace' && args[2] === 'add') {
      return { code: 1, stderr: 'falha Acme' };
    }
    if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
    if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(s.markets.map((name) => ({ name }))) };
    if (args[1] === 'marketplace' && args[2] === 'add') s.markets.push(args[3].includes('codex') ? 'openai-codex' : args[3].includes('claude-plugins-official') ? 'claude-plugins-official' : 'aidevkit');
    if (k === 'plugin list --json') return { stdout: JSON.stringify([...s.installed].map((id) => ({ id, enabled: true }))) };
    if (args[0] === 'plugin' && args[1] === 'install') s.installed.add(args[2]);
    return {};
  };
  return fakeRunner(table);
}

function claudeByAccount(r) {
  const by = new Map();
  r.calls.forEach((key, i) => {
    if (!key.startsWith('claude ')) return;
    const dir = r.callOpts[i]?.env?.CLAUDE_CONFIG_DIR;
    if (!dir) return;
    by.set(norm(dir), [...(by.get(norm(dir)) ?? []), key]);
  });
  return by;
}

async function go(fn, argv, { r = runner(), env = {} } = {}) {
  const out = []; const err = [];
  const io = { out: (l) => out.push(l), err: (l) => err.push(l), runner: r, env: { ...env }, now: () => new Date() };
  const code = await fn(argv, io);
  return { code, out, err, all: [...out, ...err].join('\n'), r };
}

// Roda o corpo; se o SO não deixa criar link, pula o teste.
const withLinks = (name, body) => test(name, async (t) => {
  try { await body(t); } catch (e) { if (e instanceof NoLink) return t.skip(`sem permissão para criar link (${e.message})`); throw e; }
});

const snap = (f) => ({ hash: sha(f), mtime: fs.statSync(f).mtimeMs });
const sharedFiles = (base) => [path.join(base, 'settings.json'), path.join(base, 'CLAUDE.md'), path.join(base, 'rules', 'aidevkit', 'README.md')]
  .filter((f) => fs.existsSync(f));
const backupsOf = (dir) => (fs.existsSync(path.join(dir, 'backups')) ? fs.readdirSync(path.join(dir, 'backups')).filter((n) => n.startsWith('aidevkit-')) : []);
const stateOf = (dir, name = 'install-state.json') => JSON.parse(fs.readFileSync(path.join(dir, 'aidevkit', name), 'utf8'));

withLinks('US3/AC1 (SC-003): 2ª conta não regrava alvos compartilhados; links continuam links', async () => {
  const f = fixture();
  let atEndOfA;
  const r = runner({
    onClaude: (args, opts) => {
      if (atEndOfA || !opts.env?.CLAUDE_CONFIG_DIR || norm(opts.env.CLAUDE_CONFIG_DIR) !== norm(f.B)) return;
      atEndOfA = new Map(fs.readdirSync(f.base, { recursive: true }).map((rel) => path.join(f.base, rel))
        .filter((p) => fs.statSync(p).isFile()).map((p) => [p, snap(p)]));
    },
  });
  const res = await go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B], { r });
  assert.ok(atEndOfA && atEndOfA.size > 0, res.all);
  for (const [p, s] of atEndOfA) assert.deepEqual(snap(p), s, `${p} regravado pela 2ª conta`);
  for (const dir of [f.A, f.B]) {
    for (const n of ['settings.json', 'CLAUDE.md', 'rules']) assert.ok(fs.lstatSync(path.join(dir, n)).isSymbolicLink(), `${dir}/${n}`);
  }
  assert.ok(fs.existsSync(path.join(f.base, 'rules', 'aidevkit')), 'regras do kit gravadas uma vez na base');
});

withLinks('US3/AC2: CLAUDE.md compartilhado diferente do kit → conflito nas duas contas, arquivo intacto', async () => {
  const f = fixture({ claudeMd: '# Acme próprio\n' });
  const before = sha(path.join(f.base, 'CLAUDE.md'));
  const res = await go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B]);
  const hits = res.out.filter((l) => /conflict CLAUDE\.md/.test(l));
  assert.equal(hits.length, 2, res.all);
  assert.equal(res.code, 1);
  assert.equal(sha(path.join(f.base, 'CLAUDE.md')), before);
});

withLinks('US3/AC3: chamadas claude por conta com seu env; estado e backups nas duas', async () => {
  const f = fixture();
  const res = await go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B]);
  const by = claudeByAccount(res.r);
  for (const dir of [f.A, f.B]) {
    assert.ok((by.get(norm(dir)) ?? []).length >= 3, `${dir}: ${[...by.keys()]}`);
    assert.ok(fs.existsSync(path.join(dir, 'aidevkit', 'install-state.json')));
    assert.ok(fs.existsSync(path.join(dir, 'aidevkit', 'sync-state.json')));
    assert.equal(backupsOf(dir).length, 1);
  }
});

withLinks('US3/AC4: backup de todas as contas antes de aplicar a primeira; backup de B tem o original', async () => {
  const f = fixture();
  const original = fs.readFileSync(path.join(f.base, 'settings.json'));
  let checked = false;
  let problem = null;
  const r = runner({
    onClaude: (args, opts) => {
      if (checked || !opts.env?.CLAUDE_CONFIG_DIR) return;
      checked = true;
      try {
        assert.equal(norm(opts.env.CLAUDE_CONFIG_DIR), norm(f.A));
        const bs = backupsOf(f.B);
        assert.equal(bs.length, 1, 'backup de B já existe antes do 1º claude de A');
        assert.ok(original.equals(fs.readFileSync(path.join(f.B, 'backups', bs[0], 'files', 'settings.json'))));
      } catch (e) { problem = e; } // o runner engoliria a exceção como falha do install
    },
  });
  await go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B], { r });
  assert.ok(checked);
  assert.equal(problem, null, problem?.message);
});

withLinks('US3/AC5: cabeçalho "conta: ~/…" por bloco, sem caminho cru; falha em B soma no exit', async () => {
  const f = fixture();
  const res = await go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B], { r: runner({ failFor: f.B }) });
  const heads = res.out.filter((l) => l.startsWith('conta: '));
  assert.equal(heads.length, 2, res.all);
  assert.match(heads[0], /^conta: ~[\\/]\.claude-acme$/);
  assert.match(heads[1], /^conta: ~[\\/]\.claude-acme-alt$/);
  for (const h of heads) assert.ok(!h.includes(f.home));
  assert.ok(res.out.indexOf(heads[0]) < res.out.indexOf(heads[1]));
  assert.equal(res.code, 1);
  assert.match(res.out.at(-1), /install concluído — [1-9]\d* falha/);
  assert.ok(fs.existsSync(path.join(f.A, 'aidevkit', 'install-state.json')), 'A processada mesmo com B falhando');
});

withLinks('US3/AC6: --config-dir A --config-dir A/ processa uma vez', async () => {
  const one = fixture();
  const a = await go(install, ['--home', one.home, '--config-dir', one.A]);
  const two = fixture();
  const b = await go(install, ['--home', two.home, '--config-dir', two.A, '--config-dir', two.A + path.sep]);
  assert.equal(b.r.calls.length, a.r.calls.length);
  assert.ok(!b.out.some((l) => l.startsWith('conta: ')));
});

withLinks('estado: peers cruzados, sharedItems na pasta base e originBackup = backup de A', async () => {
  const f = fixture();
  await go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B]);
  const sa = stateOf(f.A); const sb = stateOf(f.B);
  assert.ok(sa.peers.some((p) => norm(p) === norm(f.B)));
  assert.ok(sb.peers.some((p) => norm(p) === norm(f.A)));
  const realBase = fs.realpathSync.native(f.base);
  for (const s of [sa, sb]) {
    const items = new Map(s.sharedItems.map((i) => [i.item, i]));
    assert.ok(items.has('settings.json'));
    assert.ok(items.has('rules/aidevkit'));
    assert.equal(norm(items.get('settings.json').realPath), norm(path.join(realBase, 'settings.json')));
    assert.equal(norm(items.get('rules/aidevkit').realPath), norm(path.join(realBase, 'rules', 'aidevkit')));
    assert.equal(norm(items.get('settings.json').originBackup), norm(sa.backups[0]));
  }
});

withLinks('sync com as duas contas: backup só das pendentes', async () => {
  const f = fixture();
  await go(install, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B]);
  const quiet = await go(sync, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B]);
  assert.equal(backupsOf(f.A).length, 1, quiet.all);
  assert.equal(backupsOf(f.B).length, 1, quiet.all);
  fs.rmSync(path.join(f.A, 'output-styles', 'terse.md'));
  await go(sync, ['--home', f.home, '--config-dir', f.A, '--config-dir', f.B]);
  assert.equal(backupsOf(f.A).length, 2);
  assert.equal(backupsOf(f.B).length, 1);
  assert.ok(fs.existsSync(path.join(f.A, 'output-styles', 'terse.md')));
});
