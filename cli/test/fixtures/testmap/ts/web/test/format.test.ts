import { expect, test } from 'vitest';
import { money } from '../src/format';

test('money', () => {
  expect(money(1)).toBe('1');
});
