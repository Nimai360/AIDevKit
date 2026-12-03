import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { main as install } from '../../src/install.mjs';

const TOOLS = { rtk: '0.42.3', uv: '0.11.21', serena: '1.6.2.dev0', graphify: '0.9.63', codex: '0.149.1' };

function mkHome(settings) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk soft '));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify(settings, null, 2) + '\n');
  return home;
}

test('install avisa que outputStyle do usuário foi mantido e não o sobrescreve', async () => {
  const home = mkHome({ outputStyle: 'Explanatory' });
  const out = [];
  const runner = fakeRunner({
    node: { stdout: 'v22.13.0' },
    git: { stdout: 'git version 2.45.0' },
    python: { stdout: 'Python 3.12.0' },
    ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, { stdout: `${k} ${v}` }])),
  });
  const io = { out: (l) => out.push(l), err: (l) => out.push(l), runner, env: {}, now: () => new Date() };
  await install(['--home', home], io);
  const line = out.join('\n').split('\n').find((l) => l.includes('outputStyle'));
  assert.ok(line && line.includes('mantido'), out.join('\n'));
  const settings = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
  assert.equal(settings.outputStyle, 'Explanatory');
});
