import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseTranscript } from '../../src/metrics/transcripts.mjs';
import { aggregate } from '../../src/metrics/aggregate.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const F = (p) => path.join(FIX, p);
const s = parseTranscript(F('transcripts/c--Acme-App/s2.jsonl'));
const o = { correctionPatterns: ['errado', 'de novo'], groupBy: 'session' };
const r = aggregate([s], o);

test('cacheHitRate = cacheRead/(input+cacheRead+cacheWrite)', () => assert.equal(r.totals.cacheHitRate, 3000 / 3022));
test('cacheHitRate por grupo inclui cacheWrite', () => assert.equal(r.groups[0].cacheHitRate, 3000 / 3022));
test('totais', () => assert.deepEqual({ ...r.totals, cacheHitRate: 0 }, { input: 12, output: 50, cacheRead: 3000, cacheWrite: 10, cacheHitRate: 0 }));
test('toolCalls', () => assert.deepEqual(r.toolCalls, { Read: 3, Bash: 1, Edit: 1 }));
test('Read > 300 linhas sem offset conta 1', () => assert.equal(r.largeReadsNoOffset, 1));
test('bytes de Bash', () => assert.equal(r.bashBytes, 1234));
test('retrabalho só após edição', () => assert.deepEqual(r.rework, { corrections: 1, promptsAfterEdit: 2, rate: 0.5 }));
test('verifyRounds null', () => assert.equal(r.verifyRounds, null));
test('sem hooks.log → guardBlocks null', () => assert.equal(aggregate([s], { ...o, hookLog: undefined }).guardBlocks, null));
test('hooks.log ausente → null', () => assert.equal(aggregate([s], { ...o, hookLog: F('nope.log') }).guardBlocks, null));
test('hooks.log conta decision=deny', () => assert.equal(aggregate([s], { ...o, hookLog: F('hooks.log') }).guardBlocks, 2));
test('groupBy session/project/day', () => {
  assert.deepEqual(r.groups.map((g) => g.key), ['s2']);
  assert.deepEqual(aggregate([s], { ...o, groupBy: 'project' }).groups.map((g) => g.key), ['c--Acme-App']);
  const d = aggregate([s], { ...o, groupBy: 'day' }).groups;
  assert.deepEqual(d.map((g) => g.key), ['2026-01-02']);
  assert.equal(d[0].input, 12);
});
test('since filtra deny do hooks.log por ts', () => {
  const g = (since) => aggregate([s], { ...o, hookLog: F('hooks.log'), since }).guardBlocks;
  assert.equal(g(new Date('2026-01-02T10:00:01.500Z')), 1);
  assert.equal(g(new Date('2026-01-02T10:00:00.000Z')), 2);
  assert.equal(g(new Date('2999-01-01')), 0);
});
test('skippedLines somado', () => assert.equal(aggregate([{ ...s, skippedLines: 2 }, { ...s, skippedLines: 3 }], o).skippedLines, 5));
test('sem dados → taxas 0', () => {
  const e = aggregate([], o);
  assert.equal(e.totals.cacheHitRate, 0);
  assert.equal(e.rework.rate, 0);
});
