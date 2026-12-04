import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync, readFileSync, realpathSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { createRunner, resolveWindows } from '../src/lib/exec.mjs';
import { fakeRunner } from './helpers/fake-runner.mjs';

const WIN = { skip: process.platform !== 'win32' };

function tmp() { return mkdtempSync(join(tmpdir(), 'acme exec ')); }

test('resolveWindows: ordem do PATHEXT', WIN, () => {
  const d = tmp();
  try {
    writeFileSync(join(d, 'acme.cmd'), '');
    writeFileSync(join(d, 'acme.exe'), '');
    assert.equal(resolveWindows('acme', { PATH: d, PATHEXT: '.CMD;.EXE' }), join(d, 'acme.cmd'));
    assert.equal(resolveWindows('acme', { PATH: d, PATHEXT: '.EXE;.CMD' }), join(d, 'acme.exe'));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('resolveWindows: extensão explícita, absoluto, outras extensões ignoradas, ausente', WIN, () => {
  const d = tmp();
  try {
    writeFileSync(join(d, 'acme.cmd'), '');
    writeFileSync(join(d, 'tool.ps1'), '');
    writeFileSync(join(d, 'tool.js'), '');
    const env = { PATH: d, PATHEXT: '.EXE;.CMD;.JS;.PS1' };
    assert.equal(resolveWindows('acme.cmd', env), join(d, 'acme.cmd'));
    assert.equal(resolveWindows(join(d, 'acme'), { PATH: '', PATHEXT: '.CMD' }), join(d, 'acme.cmd'));
    assert.equal(resolveWindows('tool', env), null);
    assert.equal(resolveWindows('tool.js', env), null);
    assert.equal(resolveWindows('acme-nao-existe', env), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('.cmd: argv round-trip com caminho com espaço', WIN, async () => {
  const d = tmp();
  try {
    mkdirSync(join(d, 'bin dir'));
    const bin = join(d, 'bin dir');
    const echo = join(bin, 'echo.mjs');
    writeFileSync(echo, `import { appendFileSync } from 'node:fs';
appendFileSync(new URL('./calls.log', import.meta.url), 'x');
console.log(JSON.stringify(process.argv.slice(2)));
`);
    writeFileSync(join(bin, 'acme-echo.cmd'), `@echo off\r\nnode "${echo}" %*\r\n`);
    const env = { ...process.env, PATH: bin + delimiter + process.env.PATH };
    const runner = createRunner();
    for (const arg of ['a b', 'a&echo x', 'q"uote', 'x^y', 'a|b', 'a=b,c;d']) {
      const r = await runner.run('acme-echo', [arg, 'z'], { env });
      assert.equal(r.code, 0, `${arg}: ${r.stderr}`);
      assert.deepEqual(JSON.parse(r.stdout), [arg, 'z'], arg);
    }
    const log = join(bin, 'calls.log');
    const before = readFileSync(log, 'utf8').length;
    const bad = await runner.run('acme-echo', ['%X%'], { env });
    assert.equal(bad.code, null);
    assert.equal(bad.notFound, false);
    assert.match(bad.stderr, /arg inválido/);
    const nl = await runner.run('acme-echo', ['a\nb'], { env });
    assert.match(nl.stderr, /arg inválido/);
    assert.equal(readFileSync(log, 'utf8').length, before, 'não deve ter spawnado');
    assert.ok(existsSync(log));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('runner: cwd muda o diretório do filho', async () => {
  const d = tmp();
  try {
    const r = await createRunner().run(process.execPath, ['-p', 'process.cwd()'], { cwd: d });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(realpathSync(r.stdout.trim()), realpathSync(d));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('runner: sem cwd mantém o do processo', async () => {
  const r = await createRunner().run(process.execPath, ['-p', 'process.cwd()']);
  assert.equal(r.stdout.trim(), process.cwd());
});

test('runner: cwd vale para .cmd', WIN, async () => {
  const d = tmp();
  try {
    const bin = join(d, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'acme-cwd.cmd'), '@echo off\r\necho %CD%\r\n');
    const work = join(d, 'work dir');
    mkdirSync(work);
    const env = { ...process.env, PATH: bin + delimiter + process.env.PATH };
    const r = await createRunner().run('acme-cwd', [], { env, cwd: work });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(realpathSync(r.stdout.trim()), realpathSync(work));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('fakeRunner: callOpts registra as opções', async () => {
  const r = fakeRunner({ x: { code: 0 } });
  await r.run('x', ['a'], { cwd: '/p' });
  assert.equal(r.callOpts[0].cwd, '/p');
  assert.equal(r.calls[0], 'x a');
});

// winget, python e afins são "app execution aliases" de 0 byte em WindowsApps: stat dá EACCES, lstat vê reparse point.
// Sem tratar isso o install acusa `winget` notFound num Windows limpo (achado no Windows Sandbox).
const ALIAS_DIR = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps') : '';
const hasWingetAlias = process.platform === 'win32' && ALIAS_DIR && (() => { try { return lstatSync(join(ALIAS_DIR, 'winget.exe')).isSymbolicLink(); } catch { return false; } })();

test('resolveWindows: acha alias de execução do WindowsApps (winget)', { skip: !hasWingetAlias }, async () => {
  const env = { PATH: ALIAS_DIR, PATHEXT: '.EXE' };
  assert.equal(resolveWindows('winget', env), join(ALIAS_DIR, 'winget.exe'));
  const r = await createRunner().run('winget', ['--version'], { env: { ...process.env, PATH: ALIAS_DIR } });
  assert.equal(r.notFound, false, r.stderr);
  assert.equal(r.code, 0, r.stderr);
});
