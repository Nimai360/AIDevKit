import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  kitHome, kitDir, normPath, canonPath, resolveConfigDir, sessionConfigDir, claudeJsonPath, claudeEnv, looksLikeConfigDir,
} from './paths.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-paths-'));
const np = normPath;

test('flag vence env e é explícita', () => {
  const home = tmp();
  const r = resolveConfigDir({ flag: path.join(home, '.claude-acme'), env: { CLAUDE_CONFIG_DIR: path.join(home, 'x') }, home });
  assert.equal(np(r.dir), np(path.join(home, '.claude-acme')));
  assert.equal(r.explicit, true);
});

test('só env → dir = env, explícita', () => {
  const home = tmp();
  const r = resolveConfigDir({ env: { CLAUDE_CONFIG_DIR: path.join(home, '.claude-acme') }, home });
  assert.equal(np(r.dir), np(path.join(home, '.claude-acme')));
  assert.equal(r.explicit, true);
});

test('homeExplicit + env → <home>/.claude, não explícita (guarda D3)', () => {
  const home = tmp();
  const r = resolveConfigDir({ env: { CLAUDE_CONFIG_DIR: path.join(home, 'x') }, home, homeExplicit: true });
  assert.equal(np(r.dir), np(path.join(home, '.claude')));
  assert.equal(r.explicit, false);
});

test('nada → <home>/.claude; env vazio = ausente', () => {
  const home = tmp();
  for (const env of [{}, { CLAUDE_CONFIG_DIR: '' }]) {
    const r = resolveConfigDir({ env, home });
    assert.equal(np(r.dir), np(path.join(home, '.claude')));
    assert.equal(r.explicit, false);
  }
});

test('~ expande para home; relativo vira absoluto', () => {
  const home = tmp();
  const a = resolveConfigDir({ flag: '~/.claude-acme', env: {}, home });
  assert.equal(np(a.dir), np(path.join(home, '.claude-acme')));
  const b = resolveConfigDir({ flag: 'rel-acme', env: {}, home });
  assert.equal(np(b.dir), np(path.resolve('rel-acme')));
});

test('flag igual a <home>/.claude (barra final / caixa) → não explícita', () => {
  const home = tmp();
  const std = path.join(home, '.claude');
  assert.equal(resolveConfigDir({ flag: std, env: {}, home }).explicit, false);
  assert.equal(resolveConfigDir({ flag: std + path.sep, env: {}, home }).explicit, false);
  if (process.platform === 'win32') {
    assert.equal(resolveConfigDir({ flag: std.toUpperCase(), env: {}, home }).explicit, false);
  }
});

test('claudeJsonPath: explícita → <dir>/.claude.json; padrão → <home>/.claude.json', () => {
  const home = tmp();
  const ex = resolveConfigDir({ flag: path.join(home, '.claude-acme'), env: {}, home });
  assert.equal(np(claudeJsonPath(ex)), np(path.join(home, '.claude-acme', '.claude.json')));
  const std = resolveConfigDir({ env: {}, home });
  assert.equal(np(claudeJsonPath(std)), np(path.join(home, '.claude.json')));
  // sem fallback: com <home>/.claude.json existindo, a explícita continua apontando para a pasta da conta
  fs.writeFileSync(path.join(home, '.claude.json'), '{}');
  assert.equal(np(claudeJsonPath(ex)), np(path.join(home, '.claude-acme', '.claude.json')));
});

test('kitDir / kitHome', () => {
  assert.equal(np(kitDir('/c/acme')), '/c/acme/aidevkit');
  assert.equal(np(kitHome('/h')), '/h/.claude/aidevkit');
});

test('claudeEnv: explícita define a chave; padrão remove; não muta a base', () => {
  const home = tmp();
  const base = { PATH: 'p', CLAUDE_CONFIG_DIR: 'velho' };
  const ex = resolveConfigDir({ flag: path.join(home, '.claude-acme'), env: {}, home });
  const e1 = claudeEnv(ex, base);
  assert.equal(np(e1.CLAUDE_CONFIG_DIR), np(ex.dir));
  assert.equal(e1.PATH, 'p');
  const std = resolveConfigDir({ env: {}, home });
  const e2 = claudeEnv(std, base);
  assert.equal('CLAUDE_CONFIG_DIR' in e2, false);
  assert.equal(e2.PATH, 'p');
  assert.deepEqual(base, { PATH: 'p', CLAUDE_CONFIG_DIR: 'velho' });
});

test('sessionConfigDir: AIDEVKIT_HOME > CLAUDE_CONFIG_DIR > homedir', () => {
  const t = tmp(); const y = path.join(t, 'y');
  assert.equal(np(sessionConfigDir({ AIDEVKIT_HOME: t, CLAUDE_CONFIG_DIR: y })), np(path.join(t, '.claude')));
  assert.equal(np(sessionConfigDir({ CLAUDE_CONFIG_DIR: y })), np(y));
  assert.equal(np(sessionConfigDir({})), np(path.join(os.homedir(), '.claude')));
});

test('looksLikeConfigDir', () => {
  const a = tmp();
  fs.writeFileSync(path.join(a, '.credentials.json'), '{}');
  assert.equal(looksLikeConfigDir(a), true);
  const b = tmp();
  fs.writeFileSync(path.join(b, '.claude.json'), '{}');
  assert.equal(looksLikeConfigDir(b), true);
  const c = tmp();
  fs.mkdirSync(path.join(c, 'plugins'));
  assert.equal(looksLikeConfigDir(c), true);
  const base = tmp();
  fs.writeFileSync(path.join(base, 'settings.json'), '{}');
  fs.mkdirSync(path.join(base, 'projects'));
  assert.equal(looksLikeConfigDir(base), false);
  assert.equal(looksLikeConfigDir(path.join(base, 'nao-existe')), false);
});

test('canonPath: win32 põe o drive em maiúscula e preserva o resto', () => {
  assert.equal(canonPath('b:\\Dev\\x\\a.ts', { platform: 'win32' }), 'B:\\Dev\\x\\a.ts');
  assert.equal(canonPath('B:\\dev', { platform: 'win32' }), 'B:\\dev');
  assert.equal(canonPath('\\\\srv\\share\\a', { platform: 'win32' }), '\\\\srv\\share\\a');
});

test('canonPath: fora do win32 preserva a caixa (A4)', () => {
  assert.equal(canonPath('b:/Dev/a.ts', { platform: 'linux' }), 'b:/Dev/a.ts');
  assert.equal(canonPath('/srv/Proj/a.ts', { platform: 'darwin' }), '/srv/Proj/a.ts');
});
