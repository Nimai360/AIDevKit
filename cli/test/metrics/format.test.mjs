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
