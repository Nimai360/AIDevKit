import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/metrics.mjs';
import { listTranscripts, parseTranscript } from '../../src/metrics/transcripts.mjs';
import { aggregate } from '../../src/metrics/aggregate.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
let home;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'deviakit-cli-'));
  fs.cpSync(path.join(FIX, 'transcripts'), path.join(home, '.claude', 'projects'), { recursive: true });
});

async function exec(args) {
  let stdout = '';
  let stderr = '';
  const code = await main([...args, '--home', home], { out: (s) => { stdout += s; }, err: (s) => { stderr += s; } });
  return { code, stdout, stderr };
}
const run = async (args) => (await exec(args)).stdout;
const code = async (args) => (await exec(args)).code;

test('--json bate com aggregate', async () => {
  const sessions = listTranscripts(path.join(home, '.claude', 'projects')).map(parseTranscript);
  const expected = aggregate(sessions, { groupBy: 'day' }).totals;
  assert.deepEqual(JSON.parse(await run(['--json', '--since', '3650d'])).totals, expected);
});
test('--baseline grava arquivo', async () => {
  await run(['--baseline', '--since', '3650d']);
  const b = JSON.parse(fs.readFileSync(path.join(home, '.claude/deviakit/baseline.json'), 'utf8'));
  assert.ok(b.createdAt && b.since && b.report.totals);
});
test('com baseline: texto ≤ 40 linhas e mostra Δ', async () => {
  await run(['--baseline', '--since', '3650d']);
  const out = await run(['--since', '3650d']);
  assert.ok(out.split('\n').length <= 40);
  assert.match(out, /Δ/);
});
test('sem baseline: sem Δ e explica --baseline', async () => {
  const out = await run(['--since', '3650d']);
  assert.doesNotMatch(out, /Δ/);
  assert.match(out, /--baseline/);
});
test('--since inválido → exit 2', async () => assert.equal(await code(['--since', 'x']), 2));
test('--group inválido → exit 2', async () => assert.equal(await code(['--group', 'x']), 2));
test('--group e --project', async () => {
  const r = JSON.parse(await run(['--json', '--since', '3650d', '--group', 'project', '--project', 'acme-app']));
  assert.deepEqual(r.groups.map((g) => g.key), ['c--Acme-App']);
  assert.equal(JSON.parse(await run(['--json', '--since', '3650d', '--project', 'zzz'])).sessions, 0);
});
test('since ISO e hooks.log filtrado por since', async () => {
  fs.mkdirSync(path.join(home, '.claude/deviakit/logs'), { recursive: true });
  fs.copyFileSync(path.join(FIX, 'hooks.log'), path.join(home, '.claude/deviakit/logs/hooks.log'));
  assert.equal(JSON.parse(await run(['--json', '--since', '2020-01-01'])).guardBlocks, 2);
  assert.equal(JSON.parse(await run(['--json', '--since', '2999-01-01'])).guardBlocks, 0);
});

test('--config-dir lê <dir>/projects e <dir>/deviakit/logs/hooks.log', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acme-acct-'));
  fs.cpSync(path.join(FIX, 'transcripts'), path.join(dir, 'projects'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'deviakit/logs'), { recursive: true });
  fs.copyFileSync(path.join(FIX, 'hooks.log'), path.join(dir, 'deviakit/logs/hooks.log'));
  let stdout = '';
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'acme-empty-'));
  const code = await main(['--json', '--since', '2020-01-01', '--config-dir', dir, '--home', empty], { out: (s) => { stdout += s; }, err: () => {} });
  assert.equal(code, 0);
  const r = JSON.parse(stdout);
  assert.ok(r.sessions > 0);
  assert.equal(r.guardBlocks, 2);
});
test('CLAUDE_CONFIG_DIR do env vale sem --home', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acme-acct-'));
  fs.cpSync(path.join(FIX, 'transcripts'), path.join(dir, 'projects'), { recursive: true });
  let stdout = '';
  const code = await main(['--json', '--since', '3650d'], { out: (s) => { stdout += s; }, err: () => {}, env: { CLAUDE_CONFIG_DIR: dir } });
  assert.equal(code, 0);
  assert.ok(JSON.parse(stdout).sessions > 0);
});
test('--config-dir 2x → exit 2', async () => {
  assert.equal(await code(['--config-dir', home, '--config-dir', home]), 2);
});
