import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasTool } from './has-tool.mjs';

test('hasTool: comando inexistente → false (também no Windows com shell)', () => {
  assert.equal(hasTool('aidevkit-comando-que-nao-existe-xyz'), false);
});

test('hasTool: node → true', () => {
  assert.equal(hasTool('node'), true);
});
