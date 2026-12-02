import { test } from 'vitest';

test('lento', async () => {
  await new Promise((resolve) => setTimeout(resolve, 1500));
});
