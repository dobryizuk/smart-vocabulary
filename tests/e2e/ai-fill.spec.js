const { test, expect } = require('./fixtures');

// A service worker would let requests bypass page.route, so none is registered here
test.use({ serviceWorkers: 'block' });

const AUTH_STORAGE_KEY = 'sb-jubhtxkygbxkdafiabps-auth-token';
const ACCESS_TOKEN = 'fake-access-token';
const ENRICH_ANSWER = {
  translation: 'фонарь, светильник',
  definition: 'A light you can carry by its handle',
  examples: ['She lit the lantern.', 'The lantern swung in the wind.'],
  synonyms: ['lamp', 'light'],
  phonetic: '/ˈlæntərn/'
};
const LIMIT_REACHED = { status: 429, json: { error: 'AI limit for today is reached' } };
const answerWith = (remaining) => ({ fields }) => ({
  json: { ...Object.fromEntries(fields.map(field => [field, ENRICH_ANSWER[field]])), remaining }
});

// A Cloud backup session as supabase-js keeps it, valid for a day, so it never asks to refresh
async function stubSession(page) {
  await page.addInitScript(({ key, token }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 86400;
    localStorage.setItem(key, JSON.stringify({
      access_token: token, refresh_token: 'fake-refresh-token', token_type: 'bearer', expires_in: 86400, expires_at: expiresAt,
      user: { id: 'user-1', email: 'learner@example.com', aud: 'authenticated', role: 'authenticated' }
    }));
  }, { key: AUTH_STORAGE_KEY, token: ACCESS_TOKEN });
}

// No real server is reached: the dictionary APIs answer with a stub whose definition gives the word away,
// the words table answers empty, the enrich function with replyTo(request body), everything else is aborted
async function stubServices(page, replyTo) {
  const enrichRequests = [];
  await page.route(/supabase\.co/, route => route.abort());
  await page.route(/supabase\.co\/rest\/v1\//, route => route.fulfill({ json: [] }));
  await page.route('**/functions/v1/enrich', route => {
    enrichRequests.push(route.request());
    return route.fulfill(replyTo(route.request().postDataJSON()));
  });
  await page.route(/wiktionary|mymemory/, route => route.abort());
  await page.route(/api\.dictionaryapi\.dev/, route => route.fulfill({ json: [{
    word: 'lantern', phonetic: '/ˈlæntən/',
    meanings: [{ partOfSpeech: 'noun', synonyms: [], definitions: [{ definition: 'A lantern lamp.' }] }]
  }] }));
  await page.route(/api\.datamuse\.com/, route => route.fulfill({ json: [] }));
  await page.route(/translate\.googleapis\.com/, route => route.fulfill({ json: [[['фонарь']]] }));
  return enrichRequests;
}

const textbox = (page, name) => page.getByRole('textbox', { name });
const regenerate = (page, field) => page.getByRole('button', { name: `Regenerate ${field} with AI` });
const AI_FIELDS = ['phonetic', 'definition', 'translation', 'synonyms', 'examples'];

async function openAdd(page) {
  await page.goto('/');
  await page.getByTestId('add-tab-btn').click();
}

async function fillCleanWord(page) {
  await page.getByTestId('original-word-input').fill('lantern');
  await textbox(page, /phonetic/i).fill('/ˈlæntən/');
  await textbox(page, /definition/i).fill('A light in a case');
  await textbox(page, /translation/i).fill('фонарь');
  await textbox(page, /synonyms/i).fill('lamp');
  await textbox(page, /examples/i).fill('She lit it.');
}

test.describe('Fill with the dictionary and AI', () => {
  test('signed out: Fill uses the dictionary only, and the AI buttons are off with a sign-in note', async ({ page }) => {
    const enrichRequests = await stubServices(page, answerWith(10));
    await openAdd(page);
    await page.getByTestId('original-word-input').fill('lantern');

    await expect(page.getByTestId('ai-fill-note')).toHaveText('AI needs Cloud backup sign-in');
    for (const field of AI_FIELDS) await expect(regenerate(page, field)).toBeDisabled();

    await page.getByTestId('fill-btn').click();

    await expect(textbox(page, /translation/i)).toHaveValue('фонарь');
    await expect(textbox(page, /definition/i)).toHaveValue('A lantern lamp.');
    await expect(page.getByTestId('wordDefinition-hint')).toBeVisible();
    await expect(page.getByTestId('fill-btn')).toHaveText('Fill');
    expect(enrichRequests).toEqual([]);
  });

  test('Fill on a new word: the dictionary first, then one AI request for the fields still empty or flagged', async ({ page }) => {
    await stubSession(page);
    const enrichRequests = await stubServices(page, answerWith(10));
    await openAdd(page);
    await page.getByTestId('original-word-input').fill('lantern');
    const fill = page.getByTestId('fill-btn');
    await expect(fill).toHaveText('Fill');
    await expect(page.getByTestId('ai-fill-note')).toBeHidden();

    await fill.click();

    await expect(textbox(page, /definition/i)).toHaveValue(ENRICH_ANSWER.definition);
    await expect(textbox(page, /synonyms/i)).toHaveValue('lamp, light');
    await expect(textbox(page, /examples/i)).toHaveValue('She lit the lantern.\nThe lantern swung in the wind.');
    await expect(textbox(page, /translation/i)).toHaveValue('фонарь');
    await expect(textbox(page, /phonetic/i)).toHaveValue('/ˈlæntən/');
    await expect(page.getByTestId('wordDefinition-hint')).toBeHidden();
    await expect(fill).toHaveText('Improve');

    expect(enrichRequests).toHaveLength(1);
    expect(enrichRequests[0].postDataJSON()).toEqual({ original: 'lantern', fields: ['definition', 'examples', 'synonyms'] });
    const headers = await enrichRequests[0].allHeaders();
    expect(headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(headers.apikey).toMatch(/^sb_publishable_/);

    await page.getByTestId('save-word-btn').click();
    await expect(page.locator('text=Word added successfully')).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary')).words);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      original: 'lantern', translation: 'фонарь', definition: ENRICH_ANSWER.definition, phonetic: '/ˈlæntən/',
      synonyms: ['lamp', 'light'], examples: ENRICH_ANSWER.examples
    });
  });

  test('a field\'s ✦ button regenerates just that field', async ({ page }) => {
    await stubSession(page);
    const enrichRequests = await stubServices(page, answerWith(10));
    await openAdd(page);
    await fillCleanWord(page);

    await regenerate(page, 'definition').click();

    await expect(textbox(page, /definition/i)).toHaveValue(ENRICH_ANSWER.definition);
    await expect(regenerate(page, 'definition')).toBeEnabled();
    await expect(textbox(page, /translation/i)).toHaveValue('фонарь');
    await expect(textbox(page, /synonyms/i)).toHaveValue('lamp');
    await expect(textbox(page, /examples/i)).toHaveValue('She lit it.');
    await expect(textbox(page, /phonetic/i)).toHaveValue('/ˈlæntən/');
    expect(enrichRequests.map(request => request.postDataJSON())).toEqual([{ original: 'lantern', fields: ['definition'] }]);
  });

  test('the limit reached shows a note and turns AI off, and Fill still uses the dictionary', async ({ page }) => {
    await stubSession(page);
    const enrichRequests = await stubServices(page, () => LIMIT_REACHED);
    await openAdd(page);
    await page.getByTestId('original-word-input').fill('lantern');

    await regenerate(page, 'translation').click();

    await expect(page.locator('.app-message')).toHaveText('AI fill failed: AI limit for today is reached');
    await expect(page.getByTestId('ai-fill-note')).toHaveText('AI limit for today is reached');
    for (const field of AI_FIELDS) await expect(regenerate(page, field)).toBeDisabled();
    await expect(textbox(page, /translation/i)).toHaveValue('');

    await page.getByTestId('fill-btn').click();

    await expect(textbox(page, /translation/i)).toHaveValue('фонарь');
    await expect(textbox(page, /phonetic/i)).toHaveValue('/ˈlæntən/');
    expect(enrichRequests).toHaveLength(1);
  });

  test('edit an existing word and Improve: AI replaces all 5 fields, saved only on Save', async ({ page }) => {
    await stubSession(page);
    const enrichRequests = await stubServices(page, answerWith(3));
    await openAdd(page);
    await fillCleanWord(page);
    await page.getByTestId('save-word-btn').click();
    await expect(page.locator('text=Word added successfully')).toBeVisible();

    const card = page.locator('[id^="word-card-"]').first();
    await card.locator('.word-card__toggle').click();
    await card.locator('.action-btn--warning').click();
    await expect(textbox(page, /word or phrase/i)).toHaveValue('lantern');
    const improve = page.getByTestId('fill-btn');
    await expect(improve).toHaveText('Improve');

    await improve.click();

    await expect(textbox(page, /translation/i)).toHaveValue(ENRICH_ANSWER.translation);
    await expect(textbox(page, /definition/i)).toHaveValue(ENRICH_ANSWER.definition);
    await expect(textbox(page, /synonyms/i)).toHaveValue('lamp, light');
    await expect(textbox(page, /examples/i)).toHaveValue('She lit the lantern.\nThe lantern swung in the wind.');
    await expect(textbox(page, /phonetic/i)).toHaveValue(ENRICH_ANSWER.phonetic);
    expect(enrichRequests.map(request => request.postDataJSON().fields)).toEqual([['translation', 'definition', 'examples', 'synonyms', 'phonetic']]);
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary')).words[0]);
    expect((await stored()).definition).toBe('A light in a case');

    await page.getByTestId('save-word-btn').click();

    await expect(page.locator('text=Word updated successfully')).toBeVisible();
    expect(await stored()).toMatchObject({
      original: 'lantern', translation: ENRICH_ANSWER.translation, definition: ENRICH_ANSWER.definition,
      synonyms: ENRICH_ANSWER.synonyms, examples: ENRICH_ANSWER.examples, phonetic: ENRICH_ANSWER.phonetic
    });
  });
});
