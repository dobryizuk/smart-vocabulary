const { test, expect } = require('./fixtures');

const word = (id, original, translation, reviewHistory) => ({
  id, original, translation, definition: 'A greeting.', examples: [], synonyms: [],
  easeFactor: 2.5, repetition: 1, nextReview: null, reviewHistory,
  createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z'
});

test.describe('Build exercise', () => {
  test.beforeEach(async ({ page }) => {
    const words = [
      word('b1', 'hello', 'привет', [{ date: '2026-11-20T10:00:00.000Z', difficulty: 'easy', exerciseType: 'regular' }])
    ];
    await page.addInitScript((seed) => {
      if (!localStorage.getItem('vocabulary')) {
        localStorage.setItem('vocabulary', JSON.stringify({ schemaVersion: 1, words: seed }));
      }
    }, words);
    await page.goto('/');
  });

  test('builds a word from tiles, checks it, rates it and moves on', async ({ page }) => {
    await page.getByTestId('start-session-btn').click();

    await expect(page.getByText('Build the word')).toBeVisible();
    await expect(page.locator('#buildArea')).toHaveAttribute('data-unit', 'letter');
    await expect(page.locator('.build-card')).toContainText('привет');
    await expect(page.locator('.build-card')).toContainText('5 letters');
    const check = page.getByTestId('build-check');
    await expect(check).toBeDisabled();

    await expect(page.locator('.build-tile')).toHaveCount(4);
    const lTile = page.locator('.build-tile[data-arg="l"]');
    await expect(lTile.locator('.build-tile__count')).toHaveText('2');

    for (const letter of 'hel') {
      await page.locator(`.build-tile[data-arg="${letter}"]`).click();
    }
    await expect(lTile.locator('.build-tile__count')).toHaveCount(0);
    await expect(lTile).toBeEnabled();
    await lTile.click();
    await expect(lTile).toBeDisabled();
    await expect(lTile.locator('.build-tile__count')).toHaveCount(0);
    await page.locator('.build-tile[data-arg="o"]').click();
    await expect(page.getByTestId('build-slots')).toHaveAttribute('aria-label', 'Your answer: hello');
    await expect(page.locator('.build-slot--right')).toHaveCount(5);
    await expect(check).toBeEnabled();
    await check.click();

    await expect(page.locator('.build-feedback--correct')).toBeVisible();
    await expect(page.locator('.card-translation')).toContainText('hello');
    await expect(page.locator('.difficulty-btn')).toHaveCount(4);
    await expect(page.locator('.difficulty-btn:disabled')).toHaveCount(0);

    await page.locator('.difficulty-btn[data-difficulty="easy"]').click();
    await expect(page.getByText('Session Complete!')).toBeVisible();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary')).words[0].reviewHistory);
    expect(stored.at(-1)).toMatchObject({ difficulty: 'easy', exerciseType: 'build' });
  });

  test('undo takes the last letter back and a wrong word is flagged', async ({ page }) => {
    await page.getByTestId('start-session-btn').click();

    await page.locator('.build-tile[data-arg="o"]').click();
    await expect(page.locator('.build-slot--wrong')).toHaveText('o');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.build-slot--wrong')).toHaveCount(0);
    await expect(page.locator('.build-tile[data-arg="o"]')).toBeEnabled();

    for (const letter of 'olleh') {
      await page.locator(`.build-tile[data-arg="${letter}"]`).click();
    }
    await page.getByTestId('build-check').click();

    await expect(page.locator('.build-slot--wrong')).toHaveCount(4);
    await expect(page.locator('.build-feedback--wrong')).toBeVisible();
    await expect(page.locator('.difficulty-btn')).toHaveCount(4);
    await expect(page.locator('.difficulty-btn:enabled')).toHaveCount(1);
    await expect(page.locator('.difficulty-btn[data-difficulty="hard"]')).toBeEnabled();
  });

  test('a wrong tile counts as a mistake after it is undone: OK and Easy are not offered', async ({ page }) => {
    await page.getByTestId('start-session-btn').click();

    await page.locator('.build-tile[data-arg="o"]').click();
    await expect(page.locator('.build-slot--wrong')).toHaveText('o');
    await page.getByRole('button', { name: 'Undo' }).click();
    for (const letter of 'hello') {
      await page.locator(`.build-tile[data-arg="${letter}"]`).click();
    }
    await page.getByTestId('build-check').click();

    await expect(page.locator('.build-feedback--correct')).toBeVisible();
    await expect(page.locator('.difficulty-btn:enabled')).toHaveCount(2);
    await expect(page.locator('.difficulty-btn[data-difficulty="hard"]')).toBeEnabled();
    await expect(page.locator('.difficulty-btn[data-difficulty="medium"]')).toBeEnabled();
    await expect(page.locator('.difficulty-btn[data-difficulty="easy"]')).toBeDisabled();
    await expect(page.locator('.difficulty-btn[data-difficulty="perfect"]')).toBeDisabled();
  });
});

test.describe('Build exercise with a phrase', () => {
  test.beforeEach(async ({ page }) => {
    const words = [
      word('p1', "let me out", 'выпусти меня', [{ date: '2026-11-20T10:00:00.000Z', difficulty: 'easy', exerciseType: 'regular' }])
    ];
    await page.addInitScript((seed) => {
      if (!localStorage.getItem('vocabulary')) {
        localStorage.setItem('vocabulary', JSON.stringify({ schemaVersion: 1, words: seed }));
      }
    }, words);
    await page.goto('/');
  });

  test('groups the slots by word, marks each letter and checks the phrase', async ({ page }) => {
    await page.getByTestId('start-session-btn').click();

    await expect(page.getByText('Build the phrase')).toBeVisible();
    await expect(page.locator('.build-card')).toContainText('8 letters');
    await expect(page.locator('.build-word')).toHaveCount(3);
    await expect(page.locator('.build-word').nth(0).locator('.build-slot')).toHaveCount(3);
    await expect(page.locator('.build-word').nth(1).locator('.build-slot')).toHaveCount(2);

    const words = await page.locator('.build-word').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()));
    expect(words[1].left - words[0].right).toBeGreaterThan(15);

    await page.locator('.build-tile[data-arg="l"]').click();
    await page.locator('.build-tile[data-arg="t"]').click();
    await expect(page.locator('.build-slot--right')).toHaveText('l');
    await expect(page.locator('.build-slot--wrong')).toHaveText('t');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.build-slot--wrong')).toHaveCount(0);

    for (const letter of 'etmeout') {
      await page.locator(`.build-tile[data-arg="${letter}"]`).click();
    }
    await expect(page.getByTestId('build-slots')).toHaveAttribute('aria-label', 'Your answer: let me out');
    await page.getByTestId('build-check').click();

    await expect(page.locator('.build-feedback--correct')).toBeVisible();
    await expect(page.locator('.build-slot--right')).toHaveCount(8);
  });
});

test.describe('Build exercise with a long phrase: word tiles (C36)', () => {
  const PHRASE = "I couldn't care less about it, honestly";
  const WORDS = ['I', "couldn't", 'care', 'less', 'about', 'it', 'honestly'];

  test.beforeEach(async ({ page }) => {
    const words = [word('p2', PHRASE, 'мне совершенно всё равно', [{ date: '2026-11-20T10:00:00.000Z', difficulty: 'easy', exerciseType: 'regular' }])];
    await page.addInitScript((seed) => {
      if (!localStorage.getItem('vocabulary')) {
        localStorage.setItem('vocabulary', JSON.stringify({ schemaVersion: 1, words: seed }));
      }
    }, words);
    await page.goto('/');
    await page.getByTestId('start-session-btn').click();
    await expect(page.getByText('Build the phrase')).toBeVisible();
  });

  const tile = (page, text) => page.locator(`.build-tile[data-arg="${text}"]`);

  const boxes = (locator) => locator.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));

  test('lays the word slots and tiles out in rows that fit the screen, all in reach above Undo and Check', async ({ page }) => {
    await expect(page.locator('.build-card')).toContainText('7 words');
    await expect(page.locator('#buildArea')).toHaveAttribute('data-unit', 'word');
    await expect(page.locator('.build-tile')).toHaveCount(WORDS.length);
    await expect(page.locator('.build-slot--fixed')).toHaveText([',']);

    const width = await page.evaluate(() => document.documentElement.clientWidth);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    for (const box of await boxes(page.locator('.build-tile, .build-slot'))) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
    }
    const tiles = await boxes(page.locator('.build-tile'));
    expect(new Set(tiles.map((box) => Math.round(box.top))).size).toBeLessThanOrEqual(2);

    // Less than a row of tiles is below the fold; scrolled to the end, every tile is above the sticky controls
    const tab = page.locator('#today-tab');
    expect(await tab.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThan(60);
    await tab.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const controls = await page.locator('.build-controls').boundingBox();
    for (const box of await boxes(page.locator('.build-tile'))) {
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(controls.y);
    }
  });

  test('a wrong word undone and the phrase built right allow only Hard and Medium', async ({ page }) => {
    await tile(page, 'care').click();
    await expect(page.locator('.build-slot--wrong')).toHaveText('care');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.build-slot--wrong')).toHaveCount(0);
    await expect(tile(page, 'care')).toBeEnabled();

    // Rows of slots, as offsets from the first one: the right words fill their slots without moving the tiles
    const rows = async () => (await boxes(page.locator('.build-slot'))).map((box, _, all) => Math.round(box.top - all[0].top));
    const emptyRows = await rows();
    for (const text of WORDS) {
      await tile(page, text).click();
    }
    await expect(page.getByTestId('build-slots')).toHaveAttribute('aria-label', `Your answer: ${PHRASE}`);
    await expect(page.locator('.build-slot--right')).toHaveCount(WORDS.length);
    await expect(page.locator('.build-slot--right').first()).toHaveText('I');
    expect(await rows()).toEqual(emptyRows);

    await page.getByTestId('build-check').click();

    await expect(page.locator('.build-feedback--correct')).toBeVisible();
    await expect(page.locator('.difficulty-btn:enabled')).toHaveCount(2);
    await expect(page.locator('.difficulty-btn[data-difficulty="hard"]')).toBeEnabled();
    await expect(page.locator('.difficulty-btn[data-difficulty="medium"]')).toBeEnabled();
  });
});
