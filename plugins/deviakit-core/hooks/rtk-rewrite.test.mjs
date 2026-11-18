import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(DIR, 'rtk-rewrite.mjs');
const FAKE = path.join(DIR, 'fixtures', 'rtk-fake.mjs');
const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rtk-'));

function run(payload, env = {}) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, DEVIAKIT_HOME: TMP_HOME, ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const bash = (command, extra = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, ...extra });
const logText = () => {
  try { return fs.readFileSync(path.join(TMP_HOME, '.claude', 'deviakit', 'logs', 'hooks.log'), 'utf8'); } catch { return ''; }
};

test('relaya stdout do rtk verbatim', () => {
  const out = run(bash('git status'), { DEVIAKIT_RTK_BIN: FAKE });
  assert.equal(JSON.parse(out).hookSpecificOutput.updatedInput.command, 'rtk git status');
});

test('rtk inexistente → stdout vazio, exit 0, log de erro', () => {
  const out = run(bash('ls'), { DEVIAKIT_RTK_BIN: path.join(TMP_HOME, 'nao-existe') });
  assert.equal(out, '');
  assert.match(logText(), /"hook":"rtk-rewrite".*"decision":"error"/);
});

test('rtk com exit != 0 → stdout vazio', () => {
  assert.equal(run(bash('ls'), { DEVIAKIT_RTK_BIN: FAKE, RTK_FAKE_MODE: 'fail' }), '');
});

test('rtk travado → timeout, stdout vazio', { timeout: 15000 }, () => {
  assert.equal(run(bash('ls'), { DEVIAKIT_RTK_BIN: FAKE, RTK_FAKE_MODE: 'hang' }), '');
});

test('payload com caminho com espaço e barra invertida não quebra', () => {
  const cmd = 'dir "C:\\Users\\Acme User\\proj"';
  const out = run(bash(cmd, { cwd: 'C:\\Users\\Acme User\\proj' }), { DEVIAKIT_RTK_BIN: FAKE });
  assert.equal(JSON.parse(out).hookSpecificOutput.updatedInput.command, 'rtk ' + cmd);
});

test('hooks.json: arquivos existem e matchers são os esperados', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(DIR, 'hooks.json'), 'utf8'));
  const allowed = new Set(['Bash', 'Bash|PowerShell', 'Grep', 'Read', 'Write']);
  const pre = cfg.hooks.PreToolUse;
  assert.equal(pre.length, 5);
  for (const entry of pre) {
    assert.ok(allowed.has(entry.matcher), entry.matcher);
    for (const h of entry.hooks) {
      assert.equal(h.timeout, 10);
      const m = h.command.match(/^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([\w-]+\.mjs)"$/);
      assert.ok(m, h.command);
      assert.ok(fs.existsSync(path.join(DIR, m[1])), m[1]);
    }
  }
});
