// H10 contra a fixture .NET real (T011). Pulado sem `dotnet` no PATH ou com DEVIAKIT_SKIP_DOTNET=1
// (o restore do NuGet precisa de rede).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendChanged } from './lib/session-state.mjs';
import { artifactsDirFor } from './lib/verifiers/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'verify-gate.mjs');
const FIXTURE = path.join(HERE, 'fixtures', 'verify', 'dotnet');

const version = spawnSync('dotnet', ['--version'], { encoding: 'utf8', windowsHide: true });
const hasDotnet = version.status === 0;
const skip = !hasDotnet || process.env.DEVIAKIT_SKIP_DOTNET === '1';
const opts = { skip, timeout: 600000 };

const OK_CALC = 'namespace Acme.Calc;\n\npublic static class Calc\n{\n    public static int Add(int a, int b) => a + b;\n}\n';
const BROKEN_CALC = OK_CALC.replace('a + b', 'a - b');
const NO_SEMICOLON = OK_CALC.replace('a + b;', 'a + b');

let root;
let home;
let calc;

before(() => {
  if (skip) return;
  const tfm = `net${version.stdout.trim().split('.')[0]}.0`;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgd-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgdh-'));
  const walk = (from, to) => {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, e.name);
      const b = path.join(to, e.name.replace(/\.tpl$/, ''));
      if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); walk(a, b); } else fs.writeFileSync(b, fs.readFileSync(a, 'utf8').replaceAll('{{TFM}}', tfm));
    }
  };
  walk(FIXTURE, root);
  calc = path.join(root, 'src', 'Acme.Calc', 'Calc.cs');
  const testProj = path.join(root, 'tests', 'Acme.Calc.Tests', 'Acme.Calc.Tests.csproj');
  const r = spawnSync('dotnet', ['restore', testProj, '--artifacts-path', artifactsDirFor(root)], { encoding: 'utf8', windowsHide: true, timeout: 300000 });
  assert.equal(r.status, 0, `restore NuGet falhou; use DEVIAKIT_SKIP_DOTNET=1 sem rede\n${r.stdout}\n${r.stderr}`);
});

function run({ active = false } = {}) {
  const input = JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', cwd: root, stop_hook_active: active });
  const env = { ...process.env, DEVIAKIT_HOME: home };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env, timeout: 590000 });
  const logFile = path.join(home, '.claude', 'deviakit', 'logs', 'hooks.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...r, log };
}

test('dotnet: teste quebrado bloqueia com nome', opts, () => {
  fs.writeFileSync(calc, BROKEN_CALC);
  appendChanged(home, 's1', calc);
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, 'block');
  assert.ok(out.reason.split('\n').length <= 30, out.reason);
  assert.match(out.reason, /Add_TwoAndTwo_ReturnsFour/);
});

test('dotnet: erro de compilação bloqueia com CS', opts, () => {
  fs.writeFileSync(calc, NO_SEMICOLON);
  const r = run();
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /error CS1002/);
  assert.doesNotMatch(out.reason, /Failed/);
  assert.doesNotMatch(out.reason, /dotnet tests\]/);
});

test('dotnet: corrigido libera', opts, () => {
  fs.writeFileSync(calc, OK_CALC);
  const r = run({ active: true });
  assert.equal(r.stdout, '', r.stdout);
  assert.equal(r.log.at(-1).outcome, 'pass');
});

test('dotnet: artefatos fora do projeto', opts, () => {
  assert.equal(fs.existsSync(path.join(root, 'src', 'Acme.Calc', 'bin')), false);
});
