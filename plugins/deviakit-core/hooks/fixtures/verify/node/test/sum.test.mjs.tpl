import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sum } from '../src/sum.mjs';

test('soma 2+2', () => {
  assert.equal(sum(2, 2), 4);
});

test('soma 0', () => {
  assert.equal(sum(0, 0), 0);
});
