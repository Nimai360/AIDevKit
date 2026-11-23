import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesCorrection } from './correction.mjs';

test('pt e en', () => {
  assert.equal(matchesCorrection('Não é isso, volta', ['não é isso']), true);
  assert.equal(matchesCorrection('You BROKE it', ['broke']), true);
});

test('sem match', () => {
  assert.equal(matchesCorrection('ok, segue', ['errado']), false);
});

test('entradas vazias', () => {
  assert.equal(matchesCorrection(undefined, ['x']), false);
  assert.equal(matchesCorrection('x', []), false);
  assert.equal(matchesCorrection('x', undefined), false);
});
