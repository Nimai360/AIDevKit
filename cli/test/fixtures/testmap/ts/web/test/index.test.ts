import { expect, test } from 'vitest';
import { sum } from '../src/index';

test('index reexporta sum', () => {
  expect(sum(1, 2)).toBe(3);
});
