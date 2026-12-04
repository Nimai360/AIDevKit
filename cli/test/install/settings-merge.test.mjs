import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeSettings, normalizeCommand } from '../../src/install/settings-merge.mjs';
import { readJsonPreserving, writeJsonPreserving, writeAtomic, InvalidJsonError } from '../../src/lib/fsx.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, '..', 'fixtures', 'settings');
const manifest = JSON.parse(fs.readFileSync(path.join(here, '..', '..', '..', 'aidevkit.manifest.json'), 'utf8'));
const legacyHooks = manifest.legacyHooks;
const opts = { fragment: {}, legacyHooks, kitVersion: '0.1.0' };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-settings-'));
const copyFix = (name) => {
  const f = path.join(tmp(), 'settings.json');
  fs.copyFileSync(path.join(FIX, name), f);
  return f;
};
const apply = (file, o = opts) => {
  const { data, ...fmt } = readJsonPreserving(file);
  const r = mergeSettings(data, o);
  writeJsonPreserving(file, r.next, fmt);
  return r;
};

test('remove os 5 legados e mantém curl/_launch intactos', () => {
  const f = copyFix('settings.crlf.json');
  const before = readJsonPreserving(f).data;
  const r = apply(f);
  assert.deepEqual(r.removedHooks.map((h) => h.id).sort(), ['H1', 'H2', 'H3', 'H4', 'H5']);
  const { data } = readJsonPreserving(f);
  const pre = data.hooks.PreToolUse;
  assert.equal(pre.length, 2);
  assert.deepEqual(pre, [before.hooks.PreToolUse[5], before.hooks.PreToolUse[6]]);
  assert.equal(pre[0].matcher, 'Bash|PowerShell');
  assert.match(pre[0].hooks[0].command, /127\.0\.0\.1:49999\/hook/);
  for (const ev of ['SessionStart', 'Notification', 'Stop', 'SubagentStop', 'UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest']) {
    assert.deepEqual(data.hooks[ev], before.hooks[ev]);
  }
  assert.deepEqual(Object.keys(data), [...Object.keys(before), '_aidevkit']);
});

test('2ª aplicação: changed=false e bytes idênticos', () => {
  for (const name of ['settings.crlf.json', 'settings.bom-lf.json']) {
    const f = copyFix(name);
    const r1 = apply(f);
    assert.equal(r1.changed, true);
    const bytes1 = fs.readFileSync(f);
    const r2 = apply(f);
    assert.equal(r2.changed, false);
    assert.equal(r2.removedHooks.length, 0);
    assert.ok(bytes1.equals(fs.readFileSync(f)));
  }
});

test('round-trip sem merge é byte-idêntico (CRLF e BOM+LF)', () => {
  for (const name of ['settings.crlf.json', 'settings.bom-lf.json']) {
    const f = copyFix(name);
    const orig = fs.readFileSync(f);
    const { data, ...fmt } = readJsonPreserving(f);
    writeJsonPreserving(f, data, fmt);
    assert.ok(orig.equals(fs.readFileSync(f)), name);
  }
});

test('comando legado com %USERPROFILE% e barras invertidas também casa', () => {
  const cur = { hooks: { PreToolUse: [
    { matcher: 'Grep', hooks: [{ type: 'command', command: 'node "%USERPROFILE%\\.claude\\hooks\\guard-grep-serena.js"' }] },
    { matcher: 'Read', hooks: [{ type: 'command', command: 'node   ${HOME}/.claude/hooks/guard-read-large-code.js' }] },
    { matcher: 'Write', hooks: [{ type: 'command', command: 'bash ~/.claude/hooks/guard-throwaway-script.sh' }] },
  ] } };
  const r = mergeSettings(cur, opts);
  assert.deepEqual(r.removedHooks.map((h) => h.id).sort(), ['H2', 'H4', 'H5']);
  assert.equal('PreToolUse' in r.next.hooks, false);
});

test('normalizeCommand', () => {
  assert.equal(normalizeCommand('node  "$HOME/a\\b.js"'), 'node ~/a/b.js');
  assert.equal(normalizeCommand("x '%userprofile%\\y'"), 'x ~/y');
  assert.notEqual(normalizeCommand('$HOMEDIR/a'), '~/a');
});

test('comando parecido mas diferente (outro arquivo) NÃO é removido', () => {
  const cur = { hooks: { PreToolUse: [
    { matcher: 'Grep', hooks: [{ type: 'command', command: 'node "$HOME/.claude/hooks/guard-grep-serena2.js"' }] },
    { matcher: 'Read', hooks: [{ type: 'command', command: 'node "$HOME/.claude/hooks/guard-grep-serena.js"' }] },
  ] } };
  const r = mergeSettings(cur, opts);
  assert.equal(r.removedHooks.length, 0);
  assert.deepEqual(r.next.hooks, cur.hooks);
});

test('grupo com legado + hook alheio mantém o alheio', () => {
  const foreign = { type: 'command', command: 'echo acme' };
  const cur = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }, foreign] }] } };
  const r = mergeSettings(cur, opts);
  assert.deepEqual(r.next.hooks.PreToolUse, [{ matcher: 'Bash', hooks: [foreign] }]);
});

test('BOM e CRLF preservados após merge real', () => {
  const f = copyFix('settings.bom-lf.json');
  apply(f);
  const buf = fs.readFileSync(f);
  assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(buf.includes('\r'), false);
  const g = copyFix('settings.crlf.json');
  apply(g);
  const txt = fs.readFileSync(g, 'utf8');
  assert.equal(txt.charCodeAt(0) === 0xfeff, false);
  assert.equal(/(^|[^\r])\n/.test(txt), false);
  assert.ok(txt.endsWith('\r\n'));
});

test('sem newline final e indent de 4 espaços preservados', () => {
  const f = path.join(tmp(), 's.json');
  const orig = '{\n    "a": 1\n}';
  fs.writeFileSync(f, orig);
  const { data, ...fmt } = readJsonPreserving(f);
  assert.equal(fmt.indent, '    ');
  writeJsonPreserving(f, data, fmt);
  assert.equal(fs.readFileSync(f, 'utf8'), orig);
});

test('JSON inválido → InvalidJsonError, arquivo não muda', () => {
  const f = path.join(tmp(), 's.json');
  fs.writeFileSync(f, '{ "a": ');
  const before = fs.readFileSync(f);
  assert.throws(() => readJsonPreserving(f), (e) => e instanceof InvalidJsonError && e instanceof Error && e.file === f);
  assert.ok(before.equals(fs.readFileSync(f)));
});

test('_aidevkit.owned lista só chaves do fragment', () => {
  const o = { fragment: { statusLine: { type: 'command', command: 'node statusline/statusline.mjs' }, outputStyle: 'terse' }, legacyHooks: [], kitVersion: '9.9.9' };
  const r = mergeSettings({ theme: 'dark' }, o);
  assert.deepEqual(r.next._aidevkit, { version: '9.9.9', owned: ['statusLine', 'outputStyle'] });
  assert.deepEqual(Object.keys(r.next), ['theme', 'statusLine', 'outputStyle', '_aidevkit']);
  assert.equal(mergeSettings(r.next, o).changed, false);
});

test('writeAtomic: sem tmp residual; falha no rename remove tmp e relança', () => {
  const d = tmp();
  const f = path.join(d, 'a.json');
  writeAtomic(f, Buffer.from('x'));
  assert.deepEqual(fs.readdirSync(d), ['a.json']);
  const dirTarget = path.join(d, 'dir');
  fs.mkdirSync(dirTarget);
  fs.writeFileSync(path.join(dirTarget, 'keep'), '1');
  assert.throws(() => writeAtomic(dirTarget, Buffer.from('y')));
  assert.deepEqual(fs.readdirSync(d).sort(), ['a.json', 'dir']);
});

test('$home minúsculo NÃO é normalizado; %USERPROFILE% é case-insensitive', () => {
  assert.notEqual(normalizeCommand('node $home/a'), 'node ~/a');
  assert.equal(normalizeCommand('node %UserProfile%/a'), 'node ~/a');
});

test('mergeSettings rejeita fragment com hooks/_aidevkit e kitVersion inválida', () => {
  const base = { legacyHooks: [], kitVersion: '1.0.0' };
  assert.throws(() => mergeSettings({}, { ...base, fragment: { hooks: {} } }));
  assert.throws(() => mergeSettings({}, { ...base, fragment: { _aidevkit: {} } }));
  assert.throws(() => mergeSettings({}, { ...base, fragment: {}, kitVersion: '' }));
  assert.throws(() => mergeSettings({}, { ...base, fragment: {}, kitVersion: undefined }));
  assert.throws(() => mergeSettings({}, { ...base, fragment: {}, kitVersion: 1 }));
});

test('writeAtomic escreve através de symlink e mantém o link', (t) => {
  const d = tmp();
  const real = path.join(d, 'real.json');
  const link = path.join(d, 'link.json');
  fs.writeFileSync(real, 'old');
  try { fs.symlinkSync(real, link); } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return t.skip('symlink não permitido');
    throw e;
  }
  writeAtomic(link, Buffer.from('new'));
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(fs.readFileSync(real, 'utf8'), 'new');
});

// --- SOFT_KEYS: statusLine e outputStyle ---
const realFragment = JSON.parse(fs.readFileSync(path.join(here, '..', '..', '..', 'home', 'settings.fragment.json'), 'utf8'));
const softOpts = { fragment: realFragment, legacyHooks: [], kitVersion: '0.1.0' };

test('soft: statusLine ausente → aplicado', () => {
  const r = mergeSettings({ theme: 'dark' }, softOpts);
  assert.deepEqual(r.next.statusLine, realFragment.statusLine);
  assert.deepEqual(r.skipped, []);
});

test('soft: statusLine do usuário → preservado, skipped e fora de owned', () => {
  const mine = { type: 'command', command: 'my.sh' };
  const r = mergeSettings({ statusLine: mine }, softOpts);
  assert.deepEqual(r.next.statusLine, mine);
  assert.deepEqual(r.skipped, ['statusLine']);
  assert.ok(!r.next._aidevkit.owned.includes('statusLine'));
  assert.equal(r.next.outputStyle, 'terse');
  assert.equal(r.changed, true);
});

test('soft: statusLine já do kit → atualizado para o do fragment', () => {
  const old = { type: 'command', command: 'node "$HOME/.claude/statusline/statusline.mjs" --old' };
  const r = mergeSettings({ statusLine: old }, softOpts);
  assert.deepEqual(r.next.statusLine, realFragment.statusLine);
  assert.deepEqual(r.skipped, []);
});

test('soft: outputStyle "Explanatory" → preservado + skipped', () => {
  const r = mergeSettings({ outputStyle: 'Explanatory' }, softOpts);
  assert.equal(r.next.outputStyle, 'Explanatory');
  assert.deepEqual(r.skipped, ['outputStyle']);
  assert.ok(!r.next._aidevkit.owned.includes('outputStyle'));
});

test('soft: outputStyle "terse" mantido; ausente → "terse"', () => {
  const kept = mergeSettings({ outputStyle: 'terse' }, softOpts);
  assert.equal(kept.next.outputStyle, 'terse');
  assert.deepEqual(kept.skipped, []);
  assert.equal(mergeSettings({}, softOpts).next.outputStyle, 'terse');
});

test('soft: idempotência merge(merge(x)) === merge(x), skipped vazio na 2a', () => {
  const first = mergeSettings({ theme: 'dark' }, softOpts);
  const second = mergeSettings(first.next, softOpts);
  assert.deepEqual(second.next, first.next);
  assert.equal(second.changed, false);
  assert.deepEqual(second.skipped, []);
});

test('chave não-soft (model) continua sobrescrevendo', () => {
  const r = mergeSettings({ model: 'a' }, { fragment: { model: 'b' }, legacyHooks: [], kitVersion: '0.1.0' });
  assert.equal(r.next.model, 'b');
  assert.deepEqual(r.skipped, []);
});

// --- Fase 9 (D8): statusLine pela pasta da sessão ---
const REAL_FRAGMENT = JSON.parse(fs.readFileSync(path.join(here, '..', '..', '..', 'home', 'settings.fragment.json'), 'utf8'));
const NEW_STATUSLINE = 'node "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/statusline/statusline.mjs"';
const OLD_STATUSLINE = 'node "$HOME/.claude/statusline/statusline.mjs"';

test('fragmento usa ${CLAUDE_CONFIG_DIR:-$HOME/.claude}', () => {
  assert.equal(REAL_FRAGMENT.statusLine.command, NEW_STATUSLINE);
});

test('valor antigo exato do kit é atualizado para o novo', () => {
  const cur = { statusLine: { type: 'command', command: OLD_STATUSLINE } };
  const r = mergeSettings(cur, { fragment: REAL_FRAGMENT, legacyHooks: [], kitVersion: '0.1.0' });
  assert.equal(r.next.statusLine.command, NEW_STATUSLINE);
  assert.equal(r.changed, true);
  assert.deepEqual(r.skipped, []);
});

test('statusLine de outro comando do usuário é preservado (skipped)', () => {
  const cur = { statusLine: { type: 'command', command: 'echo acme' } };
  const r = mergeSettings(cur, { fragment: REAL_FRAGMENT, legacyHooks: [], kitVersion: '0.1.0' });
  assert.equal(r.next.statusLine.command, 'echo acme');
  assert.ok(r.skipped.includes('statusLine'));
});
