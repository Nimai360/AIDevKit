// T002: fixture .NET Acme.Receive (roda sempre; build só com dotnet presente).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures');
const PROJ = path.join(FIX, 'Acme.Receive');
const read = (f) => fs.readFileSync(path.join(PROJ, f), 'utf8');
const hasDotnet = spawnSync('dotnet', ['--version'], { encoding: 'utf8', shell: false }).status === 0;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['bin', 'obj'].includes(e.name) ? [] : walk(p);
    return [p];
  });
}

test('fixture tem as 5 peças', () => {
  const all = ['Program.cs', 'Controllers.cs', 'Services.cs', 'Messaging.cs'].map(read).join('\n');
  for (const s of [
    'AddScoped<IFileProcessor, FileProcessor>',
    'AddHostedService<WorkerJob>',
    '[Route("api/[controller]")]',
    '[HttpGet("{id:int}")]',
    'MapGet("/api/health"',
    'class ConvertedHandler : IAcmeHandler<FileConverted>',
  ]) assert.ok(all.includes(s), `falta: ${s}`);
  assert.doesNotMatch(read('Acme.Receive.csproj'), /PackageReference/);
});

test('fixture sem dado pessoal', () => {
  const winUser = new RegExp('C:[\\/]' + 'Users', 'i');
  const unixHome = new RegExp('/' + 'home/');
  const email = /[\w.+-]+@[\w-]+\.[\w.-]+/;
  for (const f of walk(FIX)) {
    const t = fs.readFileSync(f, 'utf8');
    for (const re of [winUser, unixHome, email]) assert.doesNotMatch(t, re, path.relative(FIX, f));
  }
});

test('fixture compila com dotnet build', { timeout: 300000 }, (t) => {
  if (!hasDotnet) return t.skip('dotnet ausente');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-acme-'));
  fs.cpSync(PROJ, path.join(tmp, 'Acme.Receive'), { recursive: true });
  const r = spawnSync('dotnet', ['build', path.join(tmp, 'Acme.Receive'), '-v', 'q'], { encoding: 'utf8' });
  fs.rmSync(tmp, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
