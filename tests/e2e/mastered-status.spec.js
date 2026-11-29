const { test, expect } = require('./fixtures');

const word = (id, original, translation, nextReview, reviewHistory) => ({
  id, original, translation, definition: '', examples: [], synonyms: [],
  easeFactor: 2.5, repetition: 1, nextReview, reviewHistory,
  createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z'
});

// Last rated OK in build: without a natural voice clip (e2e never has one) the word is written next
const afterBuild = [{ date: '2026-11-20T10:00:00.000Z', difficulty: 'easy', exerciseType: 'build' }];
// Easy in recognition only, and not due: Learning, not Mastered
const easyInRecognition = [{ date: '2026-11-20T10:00:00.000Z', difficulty: 'perfect', exerciseType: 'regular' }];

test.describe('Mastered status (C41)', () => {
  test.beforeEach(async ({ page }) => {
    const words = [
      word('m1', 'hello', 'привет', null, afterBuild),
      word('m2', 'world', 'мир', '2999-01-01T00:00:00.000Z', easyInRecognition)
    ];
    await page.addInitScript((seed) => {
      if (!localStorage.getItem('vocabulary')) {
        localStorage.setItem('vocabulary', JSON.stringify({ schemaVersion: 1, words: seed }));
      }
    }, words);
    await page.goto('/');
  });

  test('OK in writing makes the word Mastered; Easy in recognition does not', async ({ page }) => {
    await page.getByTestId('list-tab-btn').click();
    await page.getByTestId('word-filter-mastered').click();
    await expect(page.getByTestId('word-list').locator('.word-card')).toHaveCount(0);

    await page.getByTestId('today-tab-btn').click();
    await page.getByTestId('start-session-btn').click();
    await expect(page.getByText('Write it in English')).toBeVisible();
    await page.locator('#reverseTranslationInput').fill('hello');
    await page.getByTestId('reverse-check').click();
    await page.locator('.difficulty-btn[data-difficulty="easy"]').click();
    await expect(page.getByText('Session Complete!')).toBeVisible();
    await expect(page.getByTestId('word-group-session').locator('.status-badge')).toHaveText('Mastered');

    await page.getByTestId('list-tab-btn').click();
    await page.getByTestId('word-filter-mastered').click();
    const cards = page.getByTestId('word-list').locator('.word-card');
    await expect(cards).toHaveCount(1);
    await expect(cards.first().locator('.word-card__original')).toContainText('hello');
    await expect(cards.first().locator('.status-badge')).toHaveText('Mastered');
  });
});
