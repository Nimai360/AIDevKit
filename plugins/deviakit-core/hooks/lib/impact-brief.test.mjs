// T022: impact brief (lib compartilhada H8 ↔ CLI; data-model §7, formato §7.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildImpactBrief, formatImpactBrief, impactKey, fmtAge } from './impact-brief.mjs';
import { mergeBoundaries } from '../../../../cli/src/index/merge.mjs';
import { buildMergedGraph } from '../../../../cli/src/index/graph-merge.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIX = path.join(KIT, 'cli', 'test', 'fixtures', 'fronteiras');
const SRC = path.join(KIT, 'adapters', 'dotnet', 'test', 'fixtures', 'Acme.Receive');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const AFFECTED = fs.readFileSync(path.join(FIX, 'graphify', 'affected-processfile.txt'), 'utf8');
const HOUR = 3600 * 1000;

function project({ merged = true, graphifyOut = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ib-'));
  const b = mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]);
  fs.mkdirSync(path.join(root, '.deviakit'));
  fs.mkdirSync(path.join(root, 'Acme.Receive'));
  fs.copyFileSync(path.join(SRC, 'Services.cs'), path.join(root, 'Acme.Receive', 'Services.cs'));
  const old = new Date(Date.now() - 5 * HOUR);
  fs.utimesSync(path.join(root, 'Acme.Receive', 'Services.cs'), old, old);
  const bFile = path.join(root, '.deviakit', 'boundaries.json');
  fs.writeFileSync(bFile, JSON.stringify(b));
  const twoH = new Date(Date.now() - 2 * HOUR);
  fs.utimesSync(bFile, twoH, twoH);
  if (merged) {
    const g = path.join(root, '.deviakit', 'graph.merged.json');
    fs.writeFileSync(g, JSON.stringify(buildMergedGraph({ graph: load('graph.json'), boundaries: b }).merged));
    fs.utimesSync(g, twoH, twoH);
  }
  if (graphifyOut) {
    fs.mkdirSync(path.join(root, 'graphify-out'));
    fs.copyFileSync(path.join(FIX, 'graph.json'), path.join(root, 'graphify-out', 'graph.json'));
  }
  return root;
}

const fakeRun = (stdout = AFFECTED, delayMs = 0) => {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push(args);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    return { code: 0, stdout, stderr: '' };
  };
  return { run, calls };
};

test('brief de Services.cs', async () => {
  const brief = await buildImpactBrief({ root: project(), target: 'Acme.Receive/Services.cs', run: fakeRun().run });
  assert.ok(brief.callers.shown.some((c) => c.startsWith('ReceiveController.Post')), JSON.stringify(brief.callers));
  assert.ok(brief.boundaries.includes('DI IFileProcessor->FileProcessor (Scoped)'), JSON.stringify(brief.boundaries));
  assert.ok(brief.boundaries.includes('publica: FileConverted'));
  assert.ok(brief.symbols.length > 0);
});

test('caller com rota recebe [HTTP ...]', async () => {
  const brief = await buildImpactBrief({ root: project(), target: 'Acme.Receive/Services.cs', run: fakeRun().run });
  assert.ok(brief.callers.shown.includes('ReceiveController.Post [HTTP POST /api/receive]'), JSON.stringify(brief.callers.shown));
});

test('formato', async () => {
  const text = formatImpactBrief(await buildImpactBrief({ root: project(), target: 'Acme.Receive/Services.cs', run: fakeRun().run }));
  const lines = text.split('\n');
  assert.ok(lines[0].startsWith('IMPACT Services.cs'), lines[0]);
  assert.ok(lines.length <= 12);
  assert.ok(lines.every((l) => !l.includes('{')), text);
  assert.match(text, /^chamadores \(\d+\): /m);
  assert.match(text, /^fronteiras: /m);
});

test('fonte ausente some', async () => {
  const text = formatImpactBrief(await buildImpactBrief({ root: project(), target: 'Acme.Receive/Services.cs', run: fakeRun().run }));
  assert.doesNotMatch(text, /^testes:/m);
  assert.doesNotMatch(text, /^invariantes\/lições:/m);
});

test('lições (parser da Fase 3)', async () => {
  const root = project();
  fs.writeFileSync(path.join(root, '.deviakit', 'lessons.md'), [
    '# Lições', '',
    '## 2026-11-12 · premissa-errada · path sempre absoluto',
    '- causa: caminho relativo quebrou o worker',
    '- aplicada em: teste Services.cs', '',
    '## 2026-11-13 · api-errada · outra coisa',
    '- aplicada em: Outro.cs', '',
    '<!--',
    '## 2026-11-14 · premissa-errada · comentada cita Services.cs',
    '-->', '',
  ].join('\n'));
  const brief = await buildImpactBrief({ root, target: 'Acme.Receive/Services.cs', run: fakeRun().run });
  assert.deepEqual(brief.lessons, ['2026-11-12 premissa-errada — path sempre absoluto']);
  assert.match(formatImpactBrief(brief), /^invariantes\/lições: .*2026-11-12 premissa-errada — path sempre absoluto/m);
});

test('idade com fmtAge', async () => {
  assert.equal(fmtAge(0), 'agora');
  assert.equal(fmtAge(59), 'agora');
  assert.equal(fmtAge(60), '1min');
  assert.equal(fmtAge(3599), '59min');
  assert.equal(fmtAge(3600), '1h');
  assert.equal(fmtAge(86399), '23h');
  assert.equal(fmtAge(86400), '1d');
  const brief = await buildImpactBrief({ root: project(), target: 'Acme.Receive/Services.cs', run: fakeRun().run });
  assert.equal(brief.graphAge, '2h');
  assert.equal(brief.boundariesAge, '2h');
  assert.match(formatImpactBrief(brief).split('\n')[0], /\(graph: 2h, boundaries: 2h\)/);
});

const SERVICES = 'Acme.Receive/Services.cs';

// Testmap mínimo: N classes de teste .NET cobrindo Services.cs.
function withTestmap(root, names, raw) {
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');
  const doc = {
    version: 1, generatedAt: new Date().toISOString(), commit: null, tools: {},
    projects: [{ id: 'tests', stack: 'dotnet', root: 'Acme.Receive', manifest: 'Acme.Receive/Acme.Tests.csproj' }],
    tests: names.map((n) => ({ id: `dotnet:Acme.Tests.${n}`, project: 'tests', file: `Acme.Receive/${n}.cs`, filter: `FullyQualifiedName~Acme.Tests.${n}`, source: 'coverage', covers: [{ file: SERVICES }] })),
    sources: { [SERVICES]: { hash: sha(SERVICES) } },
  };
  fs.writeFileSync(path.join(root, '.deviakit', 'testmap.json'), raw ?? JSON.stringify(doc));
}
const brief4 = (root, extra = {}) => buildImpactBrief({ root, target: SERVICES, run: fakeRun().run, ...extra });

test('com testmap: linha testes', async () => {
  const root = project();
  withTestmap(root, ['CalcTests', 'PipelineTests']);
  const brief = await brief4(root);
  assert.deepEqual(brief.tests, ['CalcTests', 'PipelineTests']);
  assert.match(formatImpactBrief(brief), /^testes: CalcTests, PipelineTests$/m);
});

test('sem testmap: sem linha', async () => {
  const brief = await brief4(project());
  assert.equal(brief.tests, null);
  assert.doesNotMatch(formatImpactBrief(brief), /^testes:/m);
});

test('testmap corrompido: sem linha e sem lançar', async () => {
  const root = project();
  withTestmap(root, [], '{');
  const brief = await brief4(root);
  assert.equal(brief.tests, null);
});

test('testmap.enabled=false: sem linha', async () => {
  const root = project();
  withTestmap(root, ['CalcTests']);
  const brief = await brief4(root, { config: { testmap: { enabled: false } } });
  assert.equal(brief.tests, null);
});

test('10 testes afetados: trunca em 3 + (+7) e mantém ≤ 12 linhas', async () => {
  const root = project();
  withTestmap(root, Array.from({ length: 10 }, (_, i) => `T${String(i).padStart(2, '0')}Tests`));
  const brief = await brief4(root);
  assert.equal(brief.tests.length, 4);
  const text = formatImpactBrief(brief);
  assert.match(text, /^testes: T00Tests, T01Tests, T02Tests \(\+7\)$/m);
  assert.ok(text.split(String.fromCharCode(10)).length <= 12);
});

test('desatualizado', async () => {
  const root = project();
  const now = new Date();
  fs.utimesSync(path.join(root, 'Acme.Receive', 'Services.cs'), now, now);
  const brief = await buildImpactBrief({ root, target: 'Acme.Receive/Services.cs', run: fakeRun().run });
  assert.equal(brief.stale, true);
  assert.match(formatImpactBrief(brief).split('\n')[0], /\(desatualizado\)/);
});

test('fallback para graphify-out/graph.json', async () => {
  const root = project({ merged: false, graphifyOut: true });
  const f = fakeRun();
  await buildImpactBrief({ root, target: 'Acme.Receive/Services.cs', run: f.run });
  assert.ok(f.calls.length > 0);
  for (const a of f.calls) assert.deepEqual(a.slice(a.indexOf('--graph'), a.indexOf('--graph') + 2), ['--graph', path.join(root, 'graphify-out', 'graph.json')]);
});

test('orçamento', async () => {
  const t0 = Date.now();
  const brief = await buildImpactBrief({ root: project(), target: 'Acme.Receive/Services.cs', run: fakeRun(AFFECTED, 2000).run, budgetMs: 300 });
  assert.ok(Date.now() - t0 < 800, `${Date.now() - t0} ms`);
  assert.equal(brief.callers, null);
  assert.doesNotMatch(formatImpactBrief(brief), /^chamadores/m);
  assert.ok(brief.boundaries.length > 0, 'fronteiras vêm do boundaries.json, sem graphify');
});

test('até 3 símbolos consultados, com --depth 1', async () => {
  const f = fakeRun();
  await buildImpactBrief({ root: project(), target: 'Acme.Receive/Services.cs', run: f.run });
  assert.ok(f.calls.length >= 1 && f.calls.length <= 3);
  for (const a of f.calls) {
    assert.equal(a[0], 'affected');
    assert.deepEqual(a.slice(-2), ['--depth', '1']);
  }
});

test('impactKey', () => {
  const root = path.join(os.tmpdir(), 'Proj');
  const k = impactKey(root, path.join(root, 'Acme.Receive', 'Services.cs'));
  assert.equal(k, process.platform === 'win32' ? 'acme.receive/services.cs' : 'Acme.Receive/Services.cs');
  assert.equal(impactKey(root, 'Acme.Receive/Services.cs'), k);
});
