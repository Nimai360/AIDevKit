import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildBrief, defaultGit, fmtAge, parseLessons } from './session-brief.mjs';
import { formatLesson, parseLessonEntries } from './lessons.mjs';
import { dossierTemplate } from './dossier.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'acme-brief-'));
const write = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
const NOW = Date.parse('2026-11-23T12:00:00Z');
const now = () => NOW;
const epoch = (msAgo) => Math.floor((NOW - msAgo) / 1000);
const HOUR = 3600 * 1000;

// git injetado: tabela "args.join(' ')" → saída (ausente = null, como git que falhou).
const gitTable = (table) => (args) => table[args.join(' ')] ?? null;
const baseGit = (root, extra = {}) => gitTable({
  'rev-parse --show-toplevel': root,
  'branch --show-current': 'feat/x',
  'log -1 --format=%h %ct': `abc1234 ${epoch(2 * HOUR)}`,
  'status --short': ' M src/a.ts\n?? b.ts',
  'diff --stat': ' src/a.ts | 4 +++-\n 1 file changed, 3 insertions(+), 1 deletion(-)',
  ...extra,
});

const LESSONS = [1, 2, 3].map((i) => `## 2026-11-0${i} · premissa-errada · lição ${i}\n- causa: x\n`).join('\n');
const DOSSIER = [
  '# Dossiê: fase-4-sessao', '',
  '## Spec', 'specs/004-fase-4-contexto-sessao/spec.md', '',
  '## Tarefa atual', 'T005 brief', '',
  '## Próximo passo', '- ligar H6', '',
  '## Pendências', '- a', '- b', '- c', '- d', '',
  '## Decisões', '- d1',
].join('\n');

function project({ dossier = DOSSIER, lessons = LESSONS, graph = true, graphMtime = NOW - HOUR, dotdir = true } = {}) {
  const root = tmp();
  if (dotdir) {
    fs.mkdirSync(path.join(root, '.aidevkit', 'dossiers'), { recursive: true });
    if (dossier !== null) {
      write(path.join(root, '.aidevkit', 'dossiers', 'fase-4-sessao.md'), dossier);
      write(path.join(root, '.aidevkit', 'active-dossier'), 'fase-4-sessao\n');
    }
    if (lessons !== null) write(path.join(root, '.aidevkit', 'lessons.md'), lessons);
  }
  if (graph) {
    const g = path.join(root, 'graphify-out', 'graph.json');
    write(g, '{}');
    fs.utimesSync(g, new Date(graphMtime), new Date(graphMtime));
  }
  return root;
}
const brief = (root, o = {}) => buildBrief({ cwd: root, source: 'startup', git: baseGit(root), now, ...o });

test('fmtAge', () => {
  const cases = [[0, 'agora'], [59, 'agora'], [60, '1min'], [3599, '59min'], [3600, '1h'], [86399, '23h'], [86400, '1d']];
  for (const [s, want] of cases) assert.equal(fmtAge(s), want, String(s));
});

const LESSON_FILE = [
  '# Lições do projeto', '',
  ...[1, 2, 3, 4, 5].map((i) => `## 2026-11-0${i} · api-errada · título ${i}\n- causa: c${i}\n- escopo: projeto\n`),
  '<!--', '## 2026-11-09 · api-errada · dentro do comentário', '-->',
  '## fora do padrão', '- causa: z',
].join('\n');

test('parseLessons usa o parser da Fase 3', () => {
  assert.deepEqual(parseLessons(LESSON_FILE), parseLessonEntries(LESSON_FILE).slice(-3).map((e) => formatLesson(e)));
});

test('parseLessons: 3 últimas válidas, truncamento em 160, vazio', () => {
  assert.deepEqual(parseLessons(LESSON_FILE), [
    '2026-11-03 api-errada — título 3', '2026-11-04 api-errada — título 4', '2026-11-05 api-errada — título 5',
  ]);
  const long = `## 2026-11-01 · api-errada · ${'t'.repeat(300)}`;
  assert.equal(parseLessons(long)[0].length, 160);
  assert.deepEqual(parseLessons(''), []);
});

test('brief startup completo', () => {
  const root = project();
  const { text, lines } = brief(root);
  const rows = text.split('\n');
  assert.equal(rows[0], 'AIDEVKIT brief (startup)');
  assert.equal(lines, rows.length);
  assert.ok(lines <= 40);
  const at = (needle) => rows.findIndex((l) => l.includes(needle));
  const order = ['branch: feat/x*', 'dossiê ativo: fase-4-sessao', '  próximo passo: ligar H6', 'grafo: ', 'lições recentes:', 'status: 2 alterado(s)', 'diff: 1 arquivo(s), +3 -1'];
  const idx = order.map(at);
  assert.ok(idx.every((i) => i > 0), JSON.stringify(idx));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx, 'ordem dos blocos');
  assert.ok(rows.some((l) => l.startsWith('  spec: specs/004')));
  assert.equal(rows.filter((l) => l.startsWith('  pendências:')).length, 3, 'até 3 linhas por seção');
  assert.ok(!text.includes('Decisões'), 'seção fora do brief normal');
});

test('corte por maxLines', () => {
  const root = project();
  const { text, lines } = brief(root, { config: { sessionBrief: { maxLines: 8 } } });
  const rows = text.split('\n');
  assert.ok(rows.length <= 8 && lines === rows.length, `${rows.length}`);
  assert.match(rows.at(-1), /^… \(\+\d+ linhas omitidas\)$/);
  assert.equal(rows[0], 'AIDEVKIT brief (startup)');
  assert.ok(rows.some((l) => l.startsWith('branch: feat/x')));
  assert.ok(rows.some((l) => l.startsWith('dossiê ativo: fase-4-sessao')));
  assert.ok(!text.includes('diff:') && !text.includes('status:'));
});

test('corte por caracteres', () => {
  const big = 'x'.repeat(50000);
  const dossier = ['# Dossiê: fase-4-sessao', ...['Spec', 'Tarefa atual', 'Próximo passo', 'Pendências', 'Decisões'].flatMap((s) => [`## ${s}`, big])].join('\n');
  const root = project({ dossier });
  assert.ok(brief(root).text.length <= 9000);
  assert.ok(brief(root, { source: 'compact' }).text.length <= 9000);
});

test('compact: dossiê inteiro, sem status/diff, teto próprio', () => {
  const items = Array.from({ length: 30 }, (_, i) => `- decisão ${i}`);
  const dossier = ['# Dossiê: fase-4-sessao', '## Próximo passo', '- ligar H6', '## Decisões', ...items].join('\n');
  const root = project({ dossier });
  const { text } = brief(root, { source: 'compact' });
  assert.ok(text.startsWith('AIDEVKIT brief (compact)'));
  for (const it of items) assert.ok(text.includes(it), it);
  assert.ok(text.includes('## Decisões'));
  assert.ok(!text.includes('status:') && !text.includes('diff:'));
  const capped = brief(root, { source: 'compact', config: { sessionBrief: { compactDossierMaxLines: 10 } } }).text.split('\n');
  const dossierRows = capped.filter((l) => l.startsWith('dossiê ativo') || l.startsWith('## ') || l.startsWith('- ') || /^… \(\+\d+ linhas/.test(l));
  assert.ok(dossierRows.length <= 10, `${dossierRows.length}`);
});

test('fail-open: git sempre null', () => {
  const root = project();
  const { text } = buildBrief({ cwd: root, source: 'startup', git: () => null, now });
  assert.ok(text.startsWith('AIDEVKIT brief (startup)'));
  assert.ok(text.includes('dossiê ativo: fase-4-sessao'));
  assert.ok(!text.includes('status:') && !text.includes('diff:') && !text.includes('branch:'));
});

test('sem .aidevkit: aviso só no startup', () => {
  const root = project({ dotdir: false, graph: false });
  const msg = 'projeto sem .aidevkit/ — `aidevkit init` prepara o contexto';
  assert.ok(brief(root, { source: 'startup' }).text.includes(msg));
  assert.ok(!brief(root, { source: 'resume' }).text.includes(msg));
});

test('grafo: desatualizado, atual e ausente', () => {
  const stale = brief(project({ graphMtime: NOW - 5 * HOUR })).text;
  assert.match(stale, /grafo: 5h \(HEAD: 2h\) \(desatualizado\)/);
  const fresh = brief(project({ graphMtime: NOW - HOUR })).text;
  assert.match(fresh, /grafo: 1h \(HEAD: 2h\)/);
  assert.ok(!fresh.includes('(desatualizado)'));
  assert.ok(brief(project({ graph: false })).text.includes('grafo: ausente'));
});

test('dossiê ativo órfão → sem bloco de dossiê', () => {
  const root = project({ dossier: null });
  write(path.join(root, '.aidevkit', 'active-dossier'), 'fantasma\n');
  const { text } = brief(root);
  assert.ok(!text.includes('dossiê ativo'));
});

test('sem imperativos: linhas não começam com verbo de comando', () => {
  const root = project();
  for (const source of ['startup', 'resume', 'compact']) {
    for (const l of brief(root, { source }).text.split('\n')) assert.doesNotMatch(l, /^(Execute|Rode|Use|Leia)\b/, l);
  }
  assert.doesNotMatch(brief(project({ dotdir: false, graph: false })).text, /^(Execute|Rode|Use|Leia)\b/m);
});

test('source desconhecido vira startup', () => {
  assert.ok(brief(project(), { source: 'bogus' }).text.startsWith('AIDEVKIT brief (startup)'));
});

test('git real: branch e arquivo modificado', () => {
  const root = tmp();
  const g = (...a) => {
    const r = spawnSync('git', ['-c', `user.email=${'dev'}@${'acme.test'}`, '-c', 'user.name=Acme', '-C', root, ...a], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  g('init', '-q', '-b', 'feat/real');
  write(path.join(root, 'a.txt'), 'um\n');
  g('add', '.');
  g('commit', '-q', '-m', 'init');
  write(path.join(root, 'a.txt'), 'dois\n');
  // Sob carga (suíte inteira no Windows) um git passa de 700 ms e o resumo sai sem branch/diff: folga só no teste.
  const { text } = buildBrief({ cwd: root, source: 'startup', git: defaultGit(root, { timeoutMs: 15000 }) });
  assert.match(text, /branch: feat\/real\*/);
  assert.ok(text.includes(' M a.txt'), text);
  assert.match(text, /diff: 1 arquivo\(s\), \+1 -1/);
});

test('dossiê vazio do template não gera linhas de seção', () => {
  const root = project({ dossier: dossierTemplate('fase-4-sessao') });
  const { text } = brief(root);
  assert.ok(text.includes('dossiê ativo: fase-4-sessao'));
  assert.ok(!/^ {2}(spec|tarefa atual|próximo passo|pendências):/m.test(text));
});
