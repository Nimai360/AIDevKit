import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kitHome } from './paths.mjs';
import { validSessionId, appendChanged, readChanged, readVerifyState, writeVerifyState } from './session-state.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ss-'));
const stateDir = (home) => path.join(kitHome(home), 'state');

test('sid válido/inválido', () => {
  assert.equal(validSessionId('abc-123_X'), true);
  for (const bad of ['../x', '', 'a/b', 'a'.repeat(129), undefined]) assert.equal(validSessionId(bad), false, String(bad));
});

test('append + read', () => {
  const home = tmp();
  appendChanged(home, 's1', 'C:\\Acme\\a.cs');
  appendChanged(home, 's1', '/acme/b.ts');
  appendChanged(home, 's1', 'C:\\Acme\\a.cs');
  assert.deepEqual(readChanged(home, 's1'), ['C:\\Acme\\a.cs', '/acme/b.ts', 'C:\\Acme\\a.cs']);
});

test('read ausente → []', () => {
  assert.deepEqual(readChanged(tmp(), 's1'), []);
});

test('read tolera CRLF e BOM', () => {
  const home = tmp();
  fs.mkdirSync(stateDir(home), { recursive: true });
  fs.writeFileSync(path.join(stateDir(home), 's1.changed'), '\uFEFFa\r\nb');
  assert.deepEqual(readChanged(home, 's1'), ['a', 'b']);
});

test('verify state ausente → zeros', () => {
  assert.deepEqual(readVerifyState(tmp(), 's1'), { verifiedLines: 0, round: 0 });
});

test('verify state ilegível → zeros + corrupt', () => {
  const home = tmp();
  fs.mkdirSync(stateDir(home), { recursive: true });
  fs.writeFileSync(path.join(stateDir(home), 's1.verify.json'), '{');
  assert.deepEqual(readVerifyState(home, 's1'), { verifiedLines: 0, round: 0, corrupt: true });
});

test('write é atômico', () => {
  const home = tmp();
  writeVerifyState(home, 's1', { verifiedLines: 3, round: 1 });
  assert.deepEqual(fs.readdirSync(stateDir(home)).filter((f) => f.endsWith('.tmp')), []);
  assert.deepEqual(readVerifyState(home, 's1'), { verifiedLines: 3, round: 1 });
  const raw = JSON.parse(fs.readFileSync(path.join(stateDir(home), 's1.verify.json'), 'utf8'));
  assert.ok(!Number.isNaN(Date.parse(raw.updatedAt)));
});

test('sid inválido lança e não cria arquivo', () => {
  const home = tmp();
  assert.throws(() => appendChanged(home, '../x', 'f'), /session_id inválido/);
  assert.throws(() => writeVerifyState(home, '../x', { verifiedLines: 0, round: 0 }), /session_id inválido/);
  const files = fs.existsSync(stateDir(home)) ? fs.readdirSync(stateDir(home)) : [];
  assert.deepEqual(files, []);
});

test('funções aceitam { configDir } e gravam em <configDir>/aidevkit/state', () => {
  const dir = path.join(tmp(), '.claude-acme');
  appendChanged({ configDir: dir }, 's1', 'C:\Acme\a.cs');
  assert.deepEqual(readChanged({ configDir: dir }, 's1'), ['C:\Acme\a.cs']);
  writeVerifyState({ configDir: dir }, 's1', { verifiedLines: 2, round: 1 });
  assert.deepEqual(readVerifyState({ configDir: dir }, 's1'), { verifiedLines: 2, round: 1 });
  assert.ok(fs.existsSync(path.join(dir, 'aidevkit', 'state', 's1.changed')));
  assert.ok(fs.existsSync(path.join(dir, 'aidevkit', 'state', 's1.verify.json')));
});
