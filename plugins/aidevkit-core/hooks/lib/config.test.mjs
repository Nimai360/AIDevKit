import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, loadConfig } from './config.mjs';
import { normPath, kitHome } from './paths.mjs';

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dk-cfg-')); }
function write(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj));
}

test('sem arquivos → defaults', () => {
  const { config, errors } = loadConfig({ cwd: tmp(), home: tmp() });
  assert.deepEqual(config, DEFAULTS);
  assert.deepEqual(errors, []);
});

test('projeto sobrescreve global; global sobrescreve default', () => {
  const home = tmp(); const cwd = tmp();
  write(path.join(kitHome(home), 'config.json'), { guards: { readLargeCodeLines: 100, maxReadBytes: 5 }, sessionBrief: { maxLines: 10 } });
  write(path.join(cwd, '.aidevkit', 'config.json'), { guards: { readLargeCodeLines: 50 } });
  const { config, errors } = loadConfig({ cwd, home });
  assert.equal(config.guards.readLargeCodeLines, 50);
  assert.equal(config.guards.maxReadBytes, 5);
  assert.equal(config.sessionBrief.maxLines, 10);
  assert.equal(config.verifyGate.timeoutSec, 180);
  assert.deepEqual(errors, []);
});

test('arrays substituem', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { guards: { binaryExtensions: ['.x'] } });
  assert.deepEqual(loadConfig({ cwd, home: tmp() }).config.guards.binaryExtensions, ['.x']);
});

test('readLargeCodeLines:"x" → default 300 + 1 erro', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { guards: { readLargeCodeLines: 'x' } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.guards.readLargeCodeLines, 300);
  assert.equal(errors.length, 1);
});

test('JSON inválido → defaults + erro', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), '{nope');
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.deepEqual(config, DEFAULTS);
  assert.equal(errors.length, 1);
});

test('defaults obrigatórios', () => {
  assert.equal(DEFAULTS.guards.maxReadBytes, 262144);
  assert.deepEqual(DEFAULTS.guards.syncedPaths, []);
  assert.equal(DEFAULTS.impactBrief.mode, 'denyOnce'); // Fase 5 research D1
  assert.deepEqual(DEFAULTS.lessonNudge.correctionPatterns, ['não é isso', 'errado', 'de novo', 'não funcionou', 'wrong', 'broke']);
});

test('chaves do schema == chaves de DEFAULTS', () => {
  const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../../cli/schema/config.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#');
  assert.deepEqual(Object.keys(schema.properties).sort(), Object.keys(DEFAULTS).sort());
  for (const k of Object.keys(DEFAULTS)) {
    assert.deepEqual(Object.keys(schema.properties[k].properties).sort(), Object.keys(DEFAULTS[k]).sort(), k);
  }
});

test('normPath("C:\\Users\\Acme User\\x\\") === "c:/Users/Acme User/x"', () => {
  assert.equal(normPath('C:\\Users\\Acme User\\x\\'), 'c:/Users/Acme User/x');
});

test('kitHome', () => {
  assert.equal(normPath(kitHome('/h')), '/h/.claude/aidevkit');
});

test('default verifyGate.commands = {}', () => {
  assert.deepEqual(loadConfig({ home: tmp() }).config.verifyGate, { enabled: true, timeoutSec: 180, maxRounds: 2, commands: {} });
});

test('verifyGate.commands: override por projeto', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { verifyGate: { commands: { node: { tests: ['npm', 'test'] } } } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.deepEqual(config.verifyGate.commands.node.tests, ['npm', 'test']);
  assert.deepEqual(errors, []);
});

test('verifyGate.commands: tipo errado cai no default', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { verifyGate: { commands: [] } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.deepEqual(config.verifyGate.commands, {});
  assert.equal(errors.length, 1);
});

test('schema aceita verifyGate.commands', () => {
  const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../../cli/schema/config.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  assert.equal(schema.properties.verifyGate.properties.commands.type, 'object');
});

test('defaults da fase 4', () => {
  assert.deepEqual(DEFAULTS.dossier, { versioned: false });
  assert.deepEqual(DEFAULTS.sessionBrief, { enabled: true, maxLines: 40, compactDossierMaxLines: 120 });
});

test('dossier.versioned:"sim" → default false + 1 erro', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { dossier: { versioned: 'sim' } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.dossier.versioned, false);
  assert.equal(errors.length, 1);
});

test('sessionBrief.compactDossierMaxLines sobrescreve', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { sessionBrief: { compactDossierMaxLines: 7 } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.sessionBrief.compactDossierMaxLines, 7);
  assert.equal(config.sessionBrief.maxLines, 40);
  assert.deepEqual(errors, []);
});

test('schema da fase 4: tipos e defaults', () => {
  const schema = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../../cli/schema/config.schema.json', import.meta.url)), 'utf8'));
  assert.deepEqual(schema.properties.dossier.properties.versioned, { type: 'boolean', default: false });
  assert.deepEqual(schema.properties.sessionBrief.properties.enabled, { type: 'boolean', default: true });
  assert.deepEqual(schema.properties.sessionBrief.properties.compactDossierMaxLines, { type: 'integer', minimum: 1, default: 120 });
});

// --- Fase 5 (T006) ---
const SCHEMA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'cli', 'schema', 'config.schema.json');

test('impactBrief default denyOnce', () => {
  const { config } = loadConfig({ cwd: tmp(), home: tmp() });
  assert.deepEqual(config.impactBrief, { enabled: true, mode: 'denyOnce', minCallers: 1 });
});

test('messagePatterns default vazio', () => {
  const { config } = loadConfig({ cwd: tmp(), home: tmp() });
  assert.deepEqual(config.boundaries.dotnet.messagePatterns, []);
});

test('index default', () => {
  const { config } = loadConfig({ cwd: tmp(), home: tmp() });
  assert.equal(config.index.adapterTimeoutSec, 300);
});

test('projeto sobrescreve modo do impactBrief', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { impactBrief: { mode: 'additionalContext' } });
  const { config } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.impactBrief.mode, 'additionalContext');
  assert.equal(config.impactBrief.minCallers, 1);
});

test('schema: mode default denyOnce, topicFrom enum, index.adapterTimeoutSec', () => {
  const s = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  assert.equal(s.properties.impactBrief.properties.mode.default, 'denyOnce');
  const item = s.properties.boundaries.properties.dotnet.properties.messagePatterns.items;
  assert.deepEqual(item.properties.topicFrom.enum, ['typeName', 'typeArg', 'firstArgLiteral']);
  assert.equal(item.properties.consume.type, 'string');
  assert.equal(item.properties.publish.type, 'string');
  const idx = s.properties.index.properties.adapterTimeoutSec;
  assert.equal(idx.type, 'integer');
  assert.equal(idx.minimum, 1);
});

test('docsIngest defaults e mcpHygiene', () => {
  const { config } = loadConfig({ cwd: tmp(), home: tmp() });
  assert.deepEqual(config.docsIngest, { outDir: 'docs/_ingested', maxLines: 400, extensions: ['.docx', '.pdf', '.pptx', '.xlsx'] });
  assert.deepEqual(config.mcpHygiene, { deny: [] });
});

test('docsIngest override parcial', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { docsIngest: { maxLines: 120 } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.docsIngest.maxLines, 120);
  assert.equal(config.docsIngest.outDir, 'docs/_ingested');
  assert.deepEqual(errors, []);
});

test('docsIngest tipo errado', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { docsIngest: { maxLines: 'muito' } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.docsIngest.maxLines, 400);
  assert.ok(errors.some((e) => e.includes('docsIngest.maxLines')));
});

test('mcpHygiene override', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { mcpHygiene: { deny: ['claude.ai Claude Docs'] } });
  assert.deepEqual(loadConfig({ cwd, home: tmp() }).config.mcpHygiene.deny, ['claude.ai Claude Docs']);
});

test('schema fase 6', () => {
  const schema = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../../cli/schema/config.schema.json', import.meta.url)), 'utf8'));
  assert.equal(schema.properties.docsIngest.properties.maxLines.minimum, 20);
  assert.equal(schema.properties.mcpHygiene.properties.deny.items.type, 'string');
});

test('testmap defaults', () => {
  assert.deepEqual(loadConfig({ cwd: tmp(), home: tmp() }).config.testmap, {
    enabled: true, staleAfterDays: 14, heuristicFallback: true,
    dotnet: { coverageTool: 'dotnet-coverage', maxFilterClasses: 50, coverageTimeoutSec: 900 },
    ts: { runner: 'auto', coverageTimeoutSec: 900 },
    python: { coverageTimeoutSec: 900 },
    go: { coverageTimeoutSec: 900 },
  });
});

test('testmap python/go: timeout de cobertura sobrescrevível pelo projeto', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { testmap: { python: { coverageTimeoutSec: 60 } } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.deepEqual(errors, []);
  assert.equal(config.testmap.python.coverageTimeoutSec, 60);
  assert.equal(config.testmap.go.coverageTimeoutSec, 900);
});

test('testmap override parcial', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { testmap: { dotnet: { maxFilterClasses: 10 } } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.testmap.dotnet.maxFilterClasses, 10);
  assert.equal(config.testmap.staleAfterDays, 14);
  assert.deepEqual(errors, []);
});

test('testmap tipo errado', () => {
  const cwd = tmp();
  write(path.join(cwd, '.aidevkit', 'config.json'), { testmap: { enabled: 'sim' } });
  const { config, errors } = loadConfig({ cwd, home: tmp() });
  assert.equal(config.testmap.enabled, true);
  assert.ok(errors.some((e) => e.includes('testmap.enabled')));
});

test('schema testmap', () => {
  const schema = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../../cli/schema/config.schema.json', import.meta.url)), 'utf8'));
  assert.equal(schema.properties.testmap.properties.dotnet.properties.maxFilterClasses.minimum, 1);
});

test('loadConfig({ configDir }) lê <configDir>/aidevkit/config.json e vence home', () => {
  const dir = tmp(); const home = tmp();
  write(path.join(dir, 'aidevkit', 'config.json'), { guards: { readLargeCodeLines: 77 } });
  write(path.join(kitHome(home), 'config.json'), { guards: { readLargeCodeLines: 11 } });
  const { config, errors } = loadConfig({ cwd: tmp(), home, configDir: dir });
  assert.deepEqual(errors, []);
  assert.equal(config.guards.readLargeCodeLines, 77);
});
