import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Sem CI remoto, o pre-commit local é a única barreira contra segredo num repo público.
const KIT = fileURLToPath(new URL('../../', import.meta.url));
const HOOK = path.join(KIT, '.githooks', 'pre-commit');
const hasSh = spawnSync('sh', ['-c', 'true']).status === 0;

test('pre-commit é executável no índice do git (100755)', () => {
  const r = spawnSync('git', ['ls-files', '-s', '--', '.githooks/pre-commit'], { cwd: KIT, encoding: 'utf8' });
  assert.match(r.stdout, /^100755 /);
});

// PATH só com o gitleaks falso (e o sh); exitCode do falso decide o resultado.
function runHook(fakeExit) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'acme hooks '));
  const log = path.join(bin, 'args.txt');
  if (fakeExit !== null) {
    fs.writeFileSync(path.join(bin, 'gitleaks'), `#!/bin/sh\necho "$@" > "${log.replace(/\\/g, '/')}"\nexit ${fakeExit}\n`, { mode: 0o755 });
  }
  const r = spawnSync('sh', [HOOK], { cwd: KIT, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, DEVIAKIT_GITLEAKS: fakeExit === null ? path.join(bin, 'ausente') : '' } });
  const args = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  fs.rmSync(bin, { recursive: true, force: true });
  return { ...r, args };
}

test('pre-commit: gitleaks acha segredo -> commit barrado', { skip: !hasSh }, () => {
  const r = runHook(1);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.args, /git --pre-commit --staged/);
  assert.match(r.args, /--redact/);
});

test('pre-commit: gitleaks limpo -> commit segue', { skip: !hasSh }, () => {
  assert.equal(runHook(0).status, 0);
});

test('pre-commit: sem gitleaks -> barra com instrução de instalação', { skip: !hasSh }, () => {
  const r = runHook(null);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /gitleaks não encontrado/);
  assert.match(r.stderr, /winget install/);
});
