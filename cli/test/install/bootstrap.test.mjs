import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('../../../', import.meta.url));
const echo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dk boot ')), 'echo-cli.mjs');
fs.writeFileSync(echo, 'console.log(JSON.stringify(process.argv.slice(2)));\n');

const has = (cmd) => spawnSync(cmd, ['-NoProfile', '-Command', '1'], { encoding: 'utf8' }).status === 0;
const hasPwsh = has('pwsh');
const hasSh = spawnSync('sh', ['-c', 'true']).status === 0;
const env = { ...process.env, DEVIAKIT_CLI: echo };

test('install.sh traduz flags para o CLI', { skip: !hasSh }, () => {
  const r = spawnSync('sh', [path.join(KIT, 'install.sh'), '--dry-run', '--profile', 'minimal', '--skip-deps', '--yes'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim()), ['install', '--dry-run', '--profile', 'minimal', '--skip-deps', '--yes']);
});

test('install.sh rejeita flag desconhecida com exit 2', { skip: !hasSh }, () => {
  const r = spawnSync('sh', [path.join(KIT, 'install.sh'), '--nope'], { env, encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('install.ps1 traduz flags para o CLI', { skip: !hasPwsh }, () => {
  const r = spawnSync('pwsh', ['-NoProfile', '-File', path.join(KIT, 'install.ps1'), '-DryRun', '-Profile', 'minimal', '-SkipDeps', '-Yes'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(JSON.parse(r.stdout.trim()), ['install', '--dry-run', '--profile', 'minimal', '--skip-deps', '--yes']);
});

test('install.ps1 default: profile full', { skip: !hasPwsh }, () => {
  const r = spawnSync('pwsh', ['-NoProfile', '-File', path.join(KIT, 'install.ps1')], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(JSON.parse(r.stdout.trim()), ['install', '--profile', 'full']);
});

// O README manda rodar `./install.sh`: sem o bit no índice do git, o clone em Linux/macOS dá "Permission denied".
test('install.sh é executável no índice do git (100755)', () => {
  const r = spawnSync('git', ['ls-files', '-s', '--', 'install.sh'], { cwd: KIT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^100755 /);
});
