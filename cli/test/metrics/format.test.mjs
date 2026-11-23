import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatText } from '../../src/metrics/format.mjs';

const mk = (cacheHitRate, largeReadsNoOffset) => ({
  sessions: 2,
  totals: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40, cacheHitRate },
  toolCalls: {},
  largeReadsNoOffset,
  bashBytes: 0,
  guardBlocks: null,
  rework: { corrections: 0, promptsAfterEdit: 0, rate: 0 },
  groups: [],
  skippedLines: 0,
});
const since = new Date('2026-01-01T00:00:00.000Z');
const baseline = { createdAt: '2026-01-01T00:00:00.000Z', since: '2025-12-01T00:00:00.000Z', report: mk(0.5, 6) };

test('Δ de cache hit em pontos percentuais e Read grande com sinal', () => {
  const lines = formatText(mk(0.75, 3), { since, baseline }).split('\n');
  assert.ok(lines.includes('cache hit rate: 75.0%   Δ +25.0 pp (baseline 50.0%)'));
  assert.ok(lines.includes('Read grande sem offset: 3   Δ -3 (baseline 6)'));
});
test('Δ positivo de Read grande e queda de cache hit', () => {
  const lines = formatText(mk(0.25, 8), { since, baseline }).split('\n');
  assert.ok(lines.includes('cache hit rate: 25.0%   Δ -25.0 pp (baseline 50.0%)'));
  assert.ok(lines.includes('Read grande sem offset: 8   Δ +2 (baseline 6)'));
});

test('contexto inicial: valor e Δ com baseline que tem o campo', () => {
  const cur = { ...mk(0.5, 1), initialContextTokens: 12000 };
  const base = { ...baseline, report: { ...mk(0.5, 1), initialContextTokens: 14000 } };
  const lines = formatText(cur, { since, baseline: base }).split('\n');
  assert.ok(lines.includes('contexto inicial (tokens/sessão): 12,000   Δ -2,000 (baseline 14,000)'));
});

test('contexto inicial: sem baseline mostra só o valor', () => {
  const lines = formatText({ ...mk(0.5, 1), initialContextTokens: 12000 }, { since }).split('\n');
  assert.ok(lines.includes('contexto inicial (tokens/sessão): 12,000'));
});

test('contexto inicial: baseline antigo sem o campo → (baseline n/d), sem lançar', () => {
  const lines = formatText({ ...mk(0.5, 1), initialContextTokens: 12000 }, { since, baseline }).split('\n');
  assert.ok(lines.includes('contexto inicial (tokens/sessão): 12,000   (baseline n/d)'));
});

test('format mostra verify-gate', () => {
  const vr = { runs: 10, failures: 4, fixedInTurn: 2, giveUps: 1, timeouts: 1 };
  const lines = formatText({ ...mk(0.5, 1), verifyRounds: vr }, { since }).split('\n');
  const i = lines.findIndex((l) => l.startsWith('bytes de Bash:'));
  assert.equal(lines[i + 1], 'verify-gate: 10 verificações | 4 falhas pegas | 2 corrigidas no turno | 1 liberadas com aviso');
  assert.ok(formatText({ ...mk(0.5, 1), verifyRounds: null }, { since }).split('\n').includes('verify-gate: n/d'));
  const oldBase = { ...baseline, report: { ...mk(0.5, 1), verifyRounds: null } };
  assert.doesNotThrow(() => formatText({ ...mk(0.5, 1), verifyRounds: vr }, { since, baseline: oldBase }));
});
