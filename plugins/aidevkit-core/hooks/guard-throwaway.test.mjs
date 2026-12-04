import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard-throwaway.mjs');
const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gt-'));

function run(filePath, raw) {
  const input = raw ?? JSON.stringify({ tool_name: 'Write', tool_input: { file_path: filePath } });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, AIDEVKIT_HOME: TMP_HOME } });
  assert.equal(r.status, 0, r.stderr);
  return { decision: r.stdout.includes('"permissionDecision":"ask"') ? 'ask' : 'allow', out: r.stdout };
}

const ALLOW = [
  'C:/Acme/proj/README.md',
  'C:/Acme/proj/scripts/x.py',
  'C:/Acme/proj/tests/check.py',
  'C:/Acme/proj/test/check.py',
  'C:/Acme/proj/__tests__/check.js',
  'C:/Acme/proj/src/foo.test.ts',
  'C:/Acme/proj/src/foo.spec.js',
  'C:/Acme/proj/src/test_foo.py',
  'C:/Acme/proj/scratchpad/x.mjs',
  'C:/Users/Acme/AppData/Local/Temp/claude/abc/x.py',
  'C:/Acme/proj/tmp/x.sh',
  'C:/Acme/proj/.claude/x.js',
  'C:/Acme/proj/node_modules/x/y.js',
  'C:/Acme/proj/tools/x.ps1',
  'C:/Acme/proj/bin/x.sh',
  'C:/Acme/proj/src/Foo.cs',
];
for (const p of ALLOW) test(`allow: ${p}`, () => assert.equal(run(p).decision, 'allow'));

for (const p of ['C:/Acme/proj/src/check.py', 'C:/Acme/proj/run.mjs', 'C:/Acme/proj/a.cjs', 'C:/Acme/proj/a.js', 'C:/Acme/proj/a.sh', 'C:/Acme/proj/a.ps1']) {
  test(`ask: ${p}`, () => assert.equal(run(p).decision, 'ask'));
}

test('ask traz a mensagem original', () => {
  const { out } = run('C:/Acme/proj/src/check.py');
  assert.match(out, /Script fora de tests\/\. A diretriz do CLAUDE\.md pede TESTE no projeto em vez de script descartavel/);
  assert.match(out, /converta o achado em teste antes de fechar\./);
});

test('caminho com "\\" é normalizado', () => {
  assert.equal(run('C:\\Acme User\\proj\\tests\\check.py').decision, 'allow');
  assert.equal(run('C:\\Acme User\\proj\\src\\check.py').decision, 'ask');
});

test('sem file_path / JSON inválido → allow', () => {
  assert.equal(run(undefined, JSON.stringify({ tool_name: 'Write', tool_input: {} })).decision, 'allow');
  assert.equal(run(undefined, 'lixo').decision, 'allow');
});
