import { toolPins } from '../helpers/tool-pins.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { main as install } from '../../src/install.mjs';
import { main as uninstall } from '../../src/uninstall.mjs';

// Recuperação do uninstall: rerun após falhas (backups apagados, restore parcial, --backup quebrado).
const KIT = fileURLToPath(new URL('../../../', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/settings/settings.crlf.json', import.meta.url));
const TOOLS = toolPins({ include: ['codex'] });
const SKILLS = ['codex-collaboration', 'parallel-worktrees'];

function mkHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk uninst '));
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  fs.copyFileSync(FIXTURE, path.join(claude, 'settings.json'));
  for (const s of SKILLS) {
    fs.mkdirSync(path.join(claude, 'skills', s), { recursive: true });
    fs.writeFileSync(path.join(claude, 'skills', s, 'SKILL.md'), `# Acme ${s}\n`);
  }
  fs.writeFileSync(path.join(home, '.claude.json'),
    JSON.stringify({ numStartups: 3, mcpServers: { 'llm-bridge': { command: 'node' } } }, null, 2) + '\n');
  return home;
}

function runner({ claude = true } = {}) {
  const installed = new Set();
  const markets = [];
  const table = {
    node: { stdout: 'v22.13.0' },
    git: { stdout: 'git version 2.45.0' },
    python: { stdout: 'Python 3.12.0' },
    ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
  };
  if (claude) {
    table.claude = (args) => {
      const k = args.join(' ');
      if (k === '--version') return { stdout: '2.1.300 (Claude Code)' };
      if (k === 'plugin marketplace list --json') return { stdout: JSON.stringify(markets.map((name) => ({ name }))) };
      if (args[1] === 'marketplace' && args[2] === 'add') markets.push(args[3].includes('codex') ? 'openai-codex' : args[3].includes('claude-plugins-official') ? 'claude-plugins-official' : 'aidevkit');
      if (k === 'plugin list --json') return { stdout: JSON.stringify([...installed].map((id) => ({ id, enabled: true, installPath: path.join(KIT, 'plugins', 'aidevkit-core') }))) };
      if (args[0] === 'plugin' && args[1] === 'install') installed.add(args[2]);
      return {};
    };
  }
  return fakeRunner(table);
}

async function run(fn, args, home, r = runner()) {
  const lines = [];
  const io = { out: (l) => lines.push(l), err: (l) => lines.push(l), runner: r, env: {}, now: () => new Date() };
  const code = await fn([...args, '--home', home], io);
  return { code, all: () => lines.join('\n') };
}

const stateFile = (home) => path.join(home, '.claude', 'aidevkit', 'install-state.json');
const readStateFile = (home) => JSON.parse(fs.readFileSync(stateFile(home), 'utf8'));
const skillFile = (home, s) => path.join(home, '.claude', 'skills', s, 'SKILL.md');

// install + uninstall com claude ausente: restore feito, passos do claude pendentes, state.restored gravado.
async function installThenFailedUninstall(home) {
  assert.equal((await run(install, [], home)).code, 0);
  const bad = await run(uninstall, [], home, runner({ claude: false }));
  assert.equal(bad.code, 1, bad.all());
  const st = readStateFile(home);
  assert.ok(st.restored, 'pré-condição: restore registrado no estado');
  return st;
}

test('uninstall: rerun com state.restored e backups apagados não falha por backup ausente', async () => {
  const home = mkHome();
  await installThenFailedUninstall(home);
  fs.rmSync(path.join(home, '.claude', 'backups'), { recursive: true, force: true });
  const r = runner();
  const ok = await run(uninstall, [], home, r);
  assert.equal(ok.code, 0, ok.all());
  assert.ok(r.calls.includes('claude plugin uninstall aidevkit-core@aidevkit --scope user'), r.calls.join('\n'));
  assert.ok(r.calls.includes('claude plugin marketplace remove aidevkit'));
  assert.ok(!fs.existsSync(stateFile(home)), 'estado removido');
});

test('uninstall: --backup explícito + restore lança preserva state.restored anterior', async () => {
  const home = mkHome();
  const st = await installThenFailedUninstall(home);
  const broken = path.join(home, '.claude', 'backups', 'aidevkit-20260101-000000');
  fs.mkdirSync(broken, { recursive: true });
  fs.writeFileSync(path.join(broken, 'manifest.json'), JSON.stringify({
    createdAt: '2026-01-01T00:00:00.000Z', existed: ['CLAUDE.md'], missing: [], mcpServers: 'no-file', skillsMoved: [],
  }));
  const r = await run(uninstall, ['--backup', broken], home, runner({ claude: false }));
  assert.equal(r.code, 1, r.all());
  assert.match(r.all(), /backup corrompido/);
  assert.deepEqual(readStateFile(home).restored, st.restored);
});

test('uninstall: rerun após falha parcial termina com exit 0', async () => {
  const home = mkHome();
  assert.equal((await run(install, [], home)).code, 0);
  // usuário recria uma skill: o restore não sobrescreve -> 1 item em failed; a outra é movida de volta.
  fs.mkdirSync(path.dirname(skillFile(home, SKILLS[0])), { recursive: true });
  fs.writeFileSync(skillFile(home, SKILLS[0]), 'recriada');
  const first = await run(uninstall, [], home);
  assert.equal(first.code, 1, first.all());
  assert.match(first.all(), new RegExp(`skills/${SKILLS[0]}`));
  assert.equal(fs.readFileSync(skillFile(home, SKILLS[1]), 'utf8'), `# Acme ${SKILLS[1]}\n`);
  assert.ok(fs.existsSync(stateFile(home)));

  fs.rmSync(path.dirname(skillFile(home, SKILLS[0])), { recursive: true });
  const again = await run(uninstall, [], home);
  assert.equal(again.code, 0, again.all());
  assert.equal(fs.readFileSync(skillFile(home, SKILLS[0]), 'utf8'), `# Acme ${SKILLS[0]}\n`);
  assert.equal(fs.readFileSync(skillFile(home, SKILLS[1]), 'utf8'), `# Acme ${SKILLS[1]}\n`);
  assert.ok(!fs.existsSync(stateFile(home)), 'estado removido');
});

test('uninstall: manifest adulterado com "../" -> exit 1, erro cita o manifest e nada fora de ~/.claude muda', async () => {
  const home = mkHome();
  assert.equal((await run(install, [], home)).code, 0);
  const backupDir = readStateFile(home).backupDir;
  const out = path.join(home, 'acme-out.txt');
  fs.writeFileSync(out, 'original');
  fs.writeFileSync(path.join(backupDir, 'acme-out.txt'), 'adulterado');
  const mf = path.join(backupDir, 'manifest.json');
  const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
  man.existed.push('../acme-out.txt');
  fs.writeFileSync(mf, JSON.stringify(man));
  const r = await run(uninstall, [], home);
  assert.equal(r.code, 1, r.all());
  assert.ok(r.all().includes(mf) && r.all().includes('../acme-out.txt'), r.all());
  assert.equal(fs.readFileSync(out, 'utf8'), 'original');
  assert.ok(fs.existsSync(stateFile(home)), 'estado mantido');
});
