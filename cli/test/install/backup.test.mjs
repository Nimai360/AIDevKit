import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createBackup, restoreLatest, restoreBackup } from '../../src/install/backup.mjs';
import { InvalidJsonError } from '../../src/lib/fsx.mjs';

const mkHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-backup-'));
const put = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function seed(home) {
  const c = path.join(home, '.claude');
  put(path.join(c, 'CLAUDE.md'), '# Acme\r\nlinha\r\n');
  put(path.join(c, 'settings.json'), '{\n  "a": 1\n}\n');
  put(path.join(c, 'output-styles', 'x.md'), 'style');
  put(path.join(c, 'statusline', 'sl.sh'), Buffer.from([0, 1, 2, 255, 254]));
  put(path.join(c, 'skills', 'acme-skill', 'SKILL.md'), 'skill body');
  put(path.join(c, 'skills', 'acme-skill', 'sub', 'b.bin'), Buffer.from([9, 8, 7]));
  put(path.join(c, 'skills', 'other', 'SKILL.md'), 'stays');
  put(path.join(home, '.claude.json'),
    '{\r\n    "first": 1,\r\n    "mcpServers": {"acme": {"command": "x"}},\r\n    "last": 2\r\n}\r\n');
}

function hashTree(home) {
  const out = {};
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (rel === '' && (e.name === 'backups' || e.name === 'aidevkit')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, r);
      else out[r] = sha(p);
    }
  };
  walk(path.join(home, '.claude'), '');
  const cj = path.join(home, '.claude.json');
  if (fs.existsSync(cj)) out['<home>/.claude.json'] = sha(cj);
  return out;
}

test('backup -> mutação -> restore = bytes idênticos (menos outras chaves do .claude.json)', () => {
  const home = mkHome();
  seed(home);
  const before = hashTree(home);
  const dir = createBackup(home, { skills: ['acme-skill'], now: new Date(2026, 0, 2, 3, 4, 5) });
  assert.equal(path.basename(dir), 'aidevkit-20260102-030405');
  assert.equal(fs.existsSync(path.join(home, '.claude', 'skills', 'acme-skill')), false);

  const c = path.join(home, '.claude');
  fs.appendFileSync(path.join(c, 'CLAUDE.md'), 'mutado');
  put(path.join(c, 'RTK.md'), 'novo');
  put(path.join(c, 'settings.json'), '{"b":2}');
  put(path.join(c, 'output-styles', 'extra.md'), 'extra');
  fs.writeFileSync(path.join(home, '.claude.json'),
    '{\r\n    "first": 99,\r\n    "mcpServers": {"mudou": {}},\r\n    "last": 2\r\n}\r\n');

  const res = restoreLatest(home);
  assert.equal(res.dir, dir);
  assert.ok(res.restored.includes('skills/acme-skill'));
  assert.ok(fs.existsSync(dir), 'backup preservado');
  const after = hashTree(home);
  const expected = { ...before };
  delete expected['<home>/.claude.json'];
  delete after['<home>/.claude.json'];
  assert.deepEqual(after, expected);
  const txt = fs.readFileSync(path.join(home, '.claude.json'), 'utf8');
  assert.equal(txt, '{\r\n    "first": 99,\r\n    "mcpServers": {\r\n        "acme": {\r\n            "command": "x"\r\n        }\r\n    },\r\n    "last": 2\r\n}\r\n');
});

test('.claude.json byte-idêntico quando só mcpServers mudou', () => {
  const home = mkHome();
  seed(home);
  const cj = path.join(home, '.claude.json');
  fs.writeFileSync(cj, JSON.stringify({ first: 1, mcpServers: { acme: { command: 'x' } }, last: 2 }, null, 2) + '\n');
  const before = hashTree(home);
  createBackup(home, { skills: [] });
  fs.writeFileSync(cj, JSON.stringify({ first: 1, last: 2, mcpServers: { z: 1 } }, null, 2) + '\n');
  restoreLatest(home);
  assert.deepEqual(hashTree(home), before);
});

test('arquivo inexistente antes é removido; mcpServers ausente é removido', () => {
  const home = mkHome();
  put(path.join(home, '.claude', 'settings.json'), '{}');
  put(path.join(home, '.claude.json'), '{"x":1}\n');
  createBackup(home, { skills: [] });
  put(path.join(home, '.claude', 'RTK.md'), 'novo');
  put(path.join(home, '.claude', 'statusline', 'n.sh'), 'n');
  put(path.join(home, '.claude.json'), '{"x":1,"mcpServers":{"a":1}}\n');
  restoreLatest(home);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'RTK.md')), false);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'statusline')), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')), { x: 1 });
});

test('.claude.json inexistente no backup não é criado no restore', () => {
  const home = mkHome();
  put(path.join(home, '.claude', 'CLAUDE.md'), 'a');
  createBackup(home, { skills: [] });
  restoreLatest(home);
  assert.equal(fs.existsSync(path.join(home, '.claude.json')), false);
});

test('sem backup -> null e nada muda', () => {
  const home = mkHome();
  seed(home);
  const before = hashTree(home);
  assert.equal(restoreLatest(home), null);
  assert.deepEqual(hashTree(home), before);
});

test('dois backups -> restaura o mais recente; mesmo segundo não colide', () => {
  const home = mkHome();
  put(path.join(home, '.claude', 'CLAUDE.md'), 'v1');
  const t = new Date(2026, 5, 1, 10, 0, 0);
  const d1 = createBackup(home, { skills: [], now: t });
  put(path.join(home, '.claude', 'CLAUDE.md'), 'v2');
  const d2 = createBackup(home, { skills: [], now: t });
  assert.notEqual(d1, d2);
  assert.match(path.basename(d2), /-2$/);
  put(path.join(home, '.claude', 'CLAUDE.md'), 'v3');
  const r = restoreLatest(home);
  assert.equal(r.dir, d2);
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8'), 'v2');
  const later = createBackup(home, { skills: [], now: new Date(2026, 5, 1, 10, 0, 1) });
  put(path.join(home, '.claude', 'CLAUDE.md'), 'v4');
  assert.equal(restoreLatest(home).dir, later);
});

test('sufixo numérico: -10 é mais recente que -9', () => {
  const home = mkHome();
  put(path.join(home, '.claude', 'CLAUDE.md'), 'x');
  const t = new Date(2026, 5, 1, 10, 0, 0);
  let last;
  for (let i = 0; i < 10; i++) last = createBackup(home, { skills: [], now: t });
  assert.match(path.basename(last), /-10$/);
  assert.equal(restoreLatest(home).dir, last);
});

test('.claude.json inválido no restore -> InvalidJsonError e nada é restaurado', () => {
  const home = mkHome();
  seed(home);
  createBackup(home, { skills: ['acme-skill'] });
  put(path.join(home, '.claude', 'CLAUDE.md'), 'mutado');
  put(path.join(home, '.claude.json'), '{ quebrado');
  assert.throws(() => restoreLatest(home), InvalidJsonError);
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8'), 'mutado');
  assert.equal(fs.existsSync(path.join(home, '.claude', 'skills', 'acme-skill')), false);
});

test('skill inexistente é ignorada; skill recriada não é sobrescrita', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home, { skills: ['acme-skill', 'nao-existe'] });
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.deepEqual(man.skillsMoved, ['acme-skill']);
  assert.equal(man.mcpServers, 'present');
  assert.ok(man.createdAt && Array.isArray(man.existed) && Array.isArray(man.missing));
  put(path.join(home, '.claude', 'skills', 'acme-skill', 'SKILL.md'), 'recriada');
  const r = restoreLatest(home);
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'skills', 'acme-skill', 'SKILL.md'), 'utf8'), 'recriada');
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0].reason, /já existe e não foi sobrescrito/);
  assert.ok(fs.existsSync(path.join(dir, 'skills', 'acme-skill', 'SKILL.md')), 'cópia do backup mantida');
});

test('nome de skill com separador é rejeitado', () => {
  const home = mkHome();
  assert.throws(() => createBackup(home, { skills: ['../x'] }), /inválido/);
});

test('sequência de instalação: backup, kit, backup de novo, restoreBackup(primeiro) = original', () => {
  const home = mkHome();
  seed(home);
  const original = hashTree(home);
  const c = path.join(home, '.claude');
  const t = new Date(2026, 0, 1, 1, 0, 0);
  const first = createBackup(home, { skills: ['acme-skill'], now: t });
  // kit instala
  put(path.join(c, 'settings.json'), '{"kit":true}');
  put(path.join(c, 'RTK.md'), 'kit');
  put(path.join(home, '.claude.json'), '{"first":1,"mcpServers":{"kit":{}},"last":2}\n');
  // usuário edita depois
  fs.writeFileSync(path.join(c, 'CLAUDE.md'), 'edição pós-install');
  // reinstala: segundo backup move outra skill
  createBackup(home, { skills: ['other'], now: new Date(2026, 0, 1, 2, 0, 0) });
  const res = restoreBackup(home, first);
  assert.deepEqual(res.failed, []);
  assert.ok(res.restored.includes('skills/other') && res.restored.includes('skills/acme-skill'));
  const after = hashTree(home);
  delete after['<home>/.claude.json'];
  const exp = { ...original };
  delete exp['<home>/.claude.json'];
  assert.deepEqual(after, exp);
  assert.equal(fs.readFileSync(path.join(res.preRestoreDir, 'files', 'CLAUDE.md'), 'utf8'), 'edição pós-install');
  assert.match(path.basename(res.preRestoreDir), /^pre-restore-/);
});

test('pre-restore nunca é candidato a latest', () => {
  const home = mkHome();
  put(path.join(home, '.claude', 'CLAUDE.md'), 'v1');
  const d1 = createBackup(home, { skills: [], now: new Date(2026, 0, 1) });
  put(path.join(home, '.claude', 'CLAUDE.md'), 'v2');
  const r1 = restoreLatest(home);
  assert.ok(fs.existsSync(r1.preRestoreDir));
  put(path.join(home, '.claude', 'CLAUDE.md'), 'v3');
  assert.equal(restoreLatest(home).dir, d1);
});

test('backup corrompido (arquivo faltando) -> lança e árvore intacta', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home, { skills: ['acme-skill'] });
  put(path.join(home, '.claude', 'CLAUDE.md'), 'mutado');
  fs.rmSync(path.join(dir, 'files', 'settings.json'));
  const before = hashTree(home);
  assert.throws(() => restoreLatest(home), /corrompido/);
  assert.deepEqual(hashTree(home), before);
  assert.deepEqual(fs.readdirSync(path.join(home, '.claude', 'backups')), [path.basename(dir)]);
});

test('skill com origem ausente vira failed sem abortar as demais', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home, { skills: ['acme-skill', 'other'] });
  fs.rmSync(path.join(dir, 'skills', 'acme-skill'), { recursive: true });
  const r = restoreLatest(home);
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0].reason, /não existe/);
  assert.ok(r.restored.includes('skills/other'));
});

test('output-styles como symlink de diretório: backup guarda conteúdo, restore mantém o link e o conteúdo', (t) => {
  const home = mkHome();
  seed(home);
  const c = path.join(home, '.claude');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-backup-styles-'));
  put(path.join(outside, 'x.md'), 'style original');
  const link = path.join(c, 'output-styles');
  fs.rmSync(link, { recursive: true, force: true });
  try { fs.symlinkSync(outside, link, 'junction'); } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return t.skip('symlink não permitido');
    throw e;
  }
  const dir = createBackup(home, { skills: [] });
  assert.ok(!fs.lstatSync(path.join(dir, 'files', 'output-styles')).isSymbolicLink(), 'backup guarda conteúdo, não o link');
  put(path.join(link, 'x.md'), 'mutado');
  put(path.join(link, 'extra.md'), 'extra');
  restoreLatest(home);
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'link preservado');
  assert.deepEqual(fs.readdirSync(outside), ['x.md']);
  assert.equal(fs.readFileSync(path.join(outside, 'x.md'), 'utf8'), 'style original');
});

test('manifest corrompido em outro backup é ignorado e reportado com o caminho', () => {
  const home = mkHome();
  seed(home);
  const first = createBackup(home, { skills: [], now: new Date(2026, 0, 2, 3, 4, 5) });
  const later = createBackup(home, { skills: [], now: new Date(2026, 0, 3, 3, 4, 5) });
  const bad = path.join(later, 'manifest.json');
  fs.writeFileSync(bad, '{ corrompido');
  const res = restoreBackup(home, first);
  assert.equal(res.dir, first);
  assert.deepEqual(res.corrupt.map((c) => c.file), [bad]);
});

test('manifest corrompido no backup restaurado -> erro cita o arquivo', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home, { skills: [] });
  const bad = path.join(dir, 'manifest.json');
  fs.writeFileSync(bad, '{ corrompido');
  assert.throws(() => restoreBackup(home, dir), (e) => e.message.includes(bad));
});

// Cria symlink; sem privilégio (EPERM/EACCES) o teste é pulado.
function symlinkOrSkip(t, target, link, type) {
  try { fs.symlinkSync(target, link, type); return true; } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') { t.skip('symlink não permitido'); return false; }
    throw e;
  }
}

test('backup: link aninhado em output-styles/ vira link no backup e volta como link', (t) => {
  const home = mkHome();
  seed(home);
  const styles = path.join(home, '.claude', 'output-styles');
  const link = path.join(styles, 'link.md');
  if (!symlinkOrSkip(t, 'x.md', link, 'file')) return;
  const dir = createBackup(home, { skills: [] });
  const inBackup = path.join(dir, 'files', 'output-styles', 'link.md');
  assert.ok(fs.lstatSync(inBackup).isSymbolicLink(), 'link aninhado guardado como link');
  assert.equal(fs.readlinkSync(inBackup), 'x.md', 'alvo do link guardado sem resolver');
  fs.rmSync(link);
  put(link, 'virou arquivo');
  restoreLatest(home);
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'volta como link');
  assert.equal(fs.readlinkSync(link), 'x.md');
  assert.equal(fs.readFileSync(link, 'utf8'), 'style');
});

test('backup: link cíclico aninhado não lança ELOOP', (t) => {
  const home = mkHome();
  seed(home);
  const styles = path.join(home, '.claude', 'output-styles');
  const loop = path.join(styles, 'loop');
  if (!symlinkOrSkip(t, '.', loop, 'dir')) return;
  const dir = createBackup(home, { skills: [] });
  assert.ok(fs.lstatSync(path.join(dir, 'files', 'output-styles', 'loop')).isSymbolicLink());
  fs.rmSync(loop);
  const r = restoreLatest(home);
  assert.ok(r.restored.includes('output-styles'));
  assert.ok(fs.lstatSync(loop).isSymbolicLink(), 'link cíclico restaurado como link');
  assert.equal(fs.readlinkSync(loop), '.');
});

test('backup: item de topo symlink continua copiado pelo conteúdo', (t) => {
  const home = mkHome();
  seed(home);
  const c = path.join(home, '.claude');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-backup-top-'));
  put(path.join(outside, 'CLAUDE.md'), '# Acme real\n');
  fs.rmSync(path.join(c, 'CLAUDE.md'));
  if (!symlinkOrSkip(t, path.join(outside, 'CLAUDE.md'), path.join(c, 'CLAUDE.md'), 'file')) return;
  const dir = createBackup(home, { skills: [] });
  const f = path.join(dir, 'files', 'CLAUDE.md');
  assert.ok(!fs.lstatSync(f).isSymbolicLink(), 'topo guardado pelo conteúdo');
  assert.equal(fs.readFileSync(f, 'utf8'), '# Acme real\n');
});

test('restore: skill já restaurada (dst existe, src ausente) conta como restaurada', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home, { skills: ['acme-skill'] });
  const first = restoreBackup(home, dir);
  assert.ok(first.restored.includes('skills/acme-skill'));
  const again = restoreBackup(home, dir);
  assert.deepEqual(again.failed, []);
  assert.ok(again.restored.includes('skills/acme-skill'));
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'skills', 'acme-skill', 'SKILL.md'), 'utf8'), 'skill body');
});

test('restore: dst existe e src presente continua em failed', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home, { skills: ['acme-skill'] });
  put(path.join(home, '.claude', 'skills', 'acme-skill', 'SKILL.md'), 'recriada');
  const r = restoreBackup(home, dir);
  assert.deepEqual(r.failed.map((f) => f.item), ['skills/acme-skill']);
  assert.match(r.failed[0].reason, /já existe/);
  assert.ok(fs.existsSync(path.join(dir, 'skills', 'acme-skill', 'SKILL.md')), 'backup da skill preservado');
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'skills', 'acme-skill', 'SKILL.md'), 'utf8'), 'recriada');
});

// Windows sem Developer Mode: criar symlink lança EPERM. Injetado pelo parâmetro de produção `symlink`.
const noSymlink = () => { throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' }); };

test('backup: sem permissão para symlink, link aninhado é copiado pelo conteúdo com aviso', (t) => {
  const home = mkHome();
  seed(home);
  const link = path.join(home, '.claude', 'output-styles', 'link.md');
  if (!symlinkOrSkip(t, 'x.md', link, 'file')) return;
  const warns = [];
  const dir = createBackup(home, { skills: [], symlink: noSymlink, onWarn: (w) => warns.push(w) });
  const inBackup = path.join(dir, 'files', 'output-styles', 'link.md');
  assert.ok(!fs.lstatSync(inBackup).isSymbolicLink());
  assert.equal(fs.readFileSync(inBackup, 'utf8'), 'style');
  assert.deepEqual(warns, [{ file: link, reason: 'link copiado como conteúdo: sem permissão para criar symlink' }]);
});

test('restore: sem permissão para symlink, link aninhado volta como conteúdo com aviso', (t) => {
  const home = mkHome();
  seed(home);
  const link = path.join(home, '.claude', 'output-styles', 'link.md');
  if (!symlinkOrSkip(t, 'x.md', link, 'file')) return;
  const dir = createBackup(home, { skills: [] });
  fs.rmSync(link);
  const warns = [];
  const r = restoreBackup(home, dir, { symlink: noSymlink, onWarn: (w) => warns.push(w) });
  assert.ok(r.restored.includes('output-styles'));
  assert.ok(!fs.lstatSync(link).isSymbolicLink());
  assert.equal(fs.readFileSync(link, 'utf8'), 'style');
  const backupLink = path.join(dir, 'files', 'output-styles', 'link.md');
  assert.ok(warns.some((w) => w.file === backupLink && w.reason === 'link copiado como conteúdo: sem permissão para criar symlink'),
    JSON.stringify(warns));
});

// Manifest adulterado: rel/skill fora de ~/.claude é rejeitado antes de qualquer escrita.
for (const [field, value] of [['existed', '../acme-out.txt'], ['missing', '../acme-out.txt'], ['skillsMoved', '../../acme-out.txt']]) {
  test(`restore: manifest com ${field} "${value}" é rejeitado sem escrever nada`, () => {
    const home = mkHome();
    seed(home);
    const dir = createBackup(home, { skills: [] });
    const out = path.join(home, 'acme-out.txt');
    put(out, 'original');
    put(path.join(dir, 'acme-out.txt'), 'adulterado'); // files/../acme-out.txt
    put(path.join(dir, 'skills', '..', '..', 'acme-out.txt'), 'adulterado');
    const mf = path.join(dir, 'manifest.json');
    const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
    man[field].push(value);
    fs.writeFileSync(mf, JSON.stringify(man));
    const before = hashTree(home);
    assert.throws(() => restoreBackup(home, dir), (e) => e.message.includes(mf) && e.message.includes(value));
    assert.equal(fs.readFileSync(out, 'utf8'), 'original');
    assert.deepEqual(hashTree(home), before);
    assert.ok(!fs.readdirSync(path.join(home, '.claude', 'backups')).some((n) => n.startsWith('pre-restore-')), 'sem pre-restore');
  });
}

// Hipótese: "src ausente + dst presente" só prova restore anterior se este restore deixou a marca.
// Contra-exemplo: backup da skill perdido e o usuário criou outra skill com o mesmo nome -> não é restauração.
test('restore: src ausente sem marca de restore anterior + dst do usuário continua em failed', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home, { skills: ['acme-skill'] });
  fs.rmSync(path.join(dir, 'skills', 'acme-skill'), { recursive: true });
  put(path.join(home, '.claude', 'skills', 'acme-skill', 'SKILL.md'), 'outra skill do usuário');
  const r = restoreBackup(home, dir);
  assert.deepEqual(r.failed.map((f) => f.item), ['skills/acme-skill']);
  assert.ok(!r.restored.includes('skills/acme-skill'));
});

test('backup: rules/aidevkit ausente', () => {
  const home = mkHome();
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  const dir = createBackup(home);
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.ok(man.missing.includes('rules/aidevkit'));
  assert.equal(man.rulesDirCreated, true);
  put(path.join(home, '.claude', 'rules', 'aidevkit', 'x.md'), 'x');
  restoreBackup(home, dir);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'rules')), false);
});

test('backup: rules existia sem aidevkit', () => {
  const home = mkHome();
  put(path.join(home, '.claude', 'rules', 'user.md'), 'u');
  const dir = createBackup(home);
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(man.rulesDirCreated, false);
  put(path.join(home, '.claude', 'rules', 'aidevkit', 'x.md'), 'x');
  restoreBackup(home, dir);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'rules', 'aidevkit')), false);
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'rules', 'user.md'), 'utf8'), 'u');
});

test('backup: rules/aidevkit existia', () => {
  const home = mkHome();
  put(path.join(home, '.claude', 'rules', 'aidevkit', 'x.md'), 'orig');
  const dir = createBackup(home);
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.ok(man.existed.includes('rules/aidevkit'));
  put(path.join(home, '.claude', 'rules', 'aidevkit', 'x.md'), 'novo');
  restoreBackup(home, dir);
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'rules', 'aidevkit', 'x.md'), 'utf8'), 'orig');
});

test('backup: rules como link', (t) => {
  const home = mkHome();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-backup-out-'));
  put(path.join(outside, 'user.md'), 'u');
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  const link = path.join(home, '.claude', 'rules');
  if (!symlinkOrSkip(t, outside, link, 'junction')) return;
  const dir = createBackup(home);
  put(path.join(outside, 'aidevkit', 'x.md'), 'x');
  restoreBackup(home, dir);
  assert.equal(fs.existsSync(path.join(outside, 'aidevkit')), false);
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(outside, 'user.md'), 'utf8'), 'u');
});

test('backup: manifest legado', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home);
  const mf = path.join(dir, 'manifest.json');
  const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
  man.existed = man.existed.filter((r) => r !== 'rules/aidevkit');
  man.missing = man.missing.filter((r) => r !== 'rules/aidevkit');
  delete man.rulesDirCreated;
  fs.writeFileSync(mf, JSON.stringify(man));
  put(path.join(home, '.claude', 'rules', 'aidevkit', 'x.md'), 'x');
  assert.doesNotThrow(() => restoreBackup(home, dir));
  assert.equal(fs.existsSync(path.join(home, '.claude', 'rules', 'aidevkit')), false);
});

test('backup: manifest adulterado com existed rules', () => {
  const home = mkHome();
  seed(home);
  const dir = createBackup(home);
  const mf = path.join(dir, 'manifest.json');
  const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
  man.existed.push('rules');
  fs.writeFileSync(mf, JSON.stringify(man));
  assert.throws(() => restoreBackup(home, dir), /manifest inválido/);
});

test('plainPath: remove o namespace \\\\?\\ e \\\\?\\UNC\\ do Windows; caminho comum passa igual', async () => {
  const { plainPath } = await import('../../src/install/backup.mjs');
  assert.equal(plainPath(String.raw`\\?\D:\acme\.claude\x.md`), String.raw`D:\acme\.claude\x.md`);
  assert.equal(plainPath(String.raw`\\?\UNC\srv\share\x.md`), String.raw`\\srv\share\x.md`);
  assert.equal(plainPath(String.raw`D:\a\b.md`), String.raw`D:\a\b.md`);
  assert.equal(plainPath('/srv/acme/x.md'), '/srv/acme/x.md');
});
