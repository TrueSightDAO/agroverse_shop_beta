import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';

// Gary 2026-12-25: a sponsored tree is not necessarily a cacao tree (cumaru, coffee,
// sumaúma, jackfruit are planted too), so the promise is "a tree". Pages that describe
// real cacao trees on the farms are out of scope and keep their wording.
const ROOT = join(__dirname, '..');
const PROMISE_FILES = ['js/my-trees.js', 'my-trees/index.html', 'white-label/index.html'];

for (const file of PROMISE_FILES) {
  test(`${file} promises a tree, not specifically a cacao tree`, () => {
    const text = readFileSync(join(ROOT, file), 'utf8');
    expect(text).not.toMatch(/cacao trees?/i);
  });
}

test('the custom-bar page promises one tree per bar, planted in the Amazon', () => {
  const text = readFileSync(join(ROOT, 'white-label/index.html'), 'utf8');
  // Gary 2026-12-25: plantings are Amazon-only for now.
  expect(text).toContain('Every bar you give plants a tree in the Amazon rainforest.');
  expect(text).toContain('Each bar plants one tree in the Amazon rainforest.');
  expect(text).not.toMatch(/Atlantic rainforests?/);
});
