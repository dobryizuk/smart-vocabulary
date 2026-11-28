const { test, expect } = require('./fixtures');

// A service worker would let requests bypass page.route, so none is registered here
test.use({ serviceWorkers: 'block' });

const AUTH_STORAGE_KEY = 'sb-jubhtxkygbxkdafiabps-auth-token';
const ACCESS_TOKEN = 'fake-access-token';
const ENRICH_ANSWER = {
  definition: 'A light inside a case with a handle',
  synonyms: ['lamp', 'light'],
  examples: ['She lit the lantern.', 'The lantern swung in the wind.'],
  translation: 'should not be written',
  phonetic: '/should not be written/'
};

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

// No real server is reached: the words table answers empty, the enrich function with the stub,
// everything else on Supabase is aborted
async function stubSupabase(page) {
  const enrichRequests = [];
  await page.route(/supabase\.co/, route => route.abort());
  await page.route(/supabase\.co\/rest\/v1\//, route => route.fulfill({ json: [] }));
  await page.route('**/functions/v1/enrich', route => {
    enrichRequests.push(route.request());
    return route.fulfill({ json: ENRICH_ANSWER });
  });
  return enrichRequests;
}

const textbox = (page, name) => page.getByRole('textbox', { name });
const aiPick = (page, field) => page.getByTestId(`ai-pick-${field}`);

test.describe('Fill with AI', () => {
  test('signed out: the button is disabled with a sign-in note', async ({ page }) => {
    const enrichRequests = await stubSupabase(page);
    await page.goto('/');
    await page.getByTestId('add-tab-btn').click();
    await page.getByTestId('original-word-input').fill('lantern');

    await expect(page.getByTestId('ai-fill-btn')).toBeDisabled();
    await expect(page.getByTestId('ai-fill-note')).toHaveText('AI needs Cloud backup sign-in');
    expect(enrichRequests).toEqual([]);
  });

  test('signed in: pre-checks empty and flagged fields, fills only the checked ones, and the word saves', async ({ page }) => {
    await stubSession(page);
    const enrichRequests = await stubSupabase(page);
    await page.goto('/');
    await page.getByTestId('add-tab-btn').click();

    await page.getByTestId('original-word-input').fill('lantern');
    await textbox(page, /translation/i).fill('фонарь');
    await textbox(page, /definition/i).fill('A lantern lamp');

    const aiButton = page.getByTestId('ai-fill-btn');
    await expect(aiButton).toBeEnabled();
    await expect(page.getByTestId('ai-fill-note')).toBeHidden();
    await expect(aiPick(page, 'translation')).not.toBeChecked();
    await expect(aiPick(page, 'definition')).toBeChecked();
    for (const field of ['phonetic', 'synonyms', 'examples']) await expect(aiPick(page, field)).toBeChecked();

    await aiPick(page, 'phonetic').uncheck();
    await aiButton.click();

    await expect(textbox(page, /definition/i)).toHaveValue(ENRICH_ANSWER.definition);
    await expect(textbox(page, /synonyms/i)).toHaveValue('lamp, light');
    await expect(textbox(page, /examples/i)).toHaveValue('She lit the lantern.\nThe lantern swung in the wind.');
    await expect(textbox(page, /translation/i)).toHaveValue('фонарь');
    await expect(textbox(page, /phonetic/i)).toHaveValue('');
    await expect(page.getByTestId('wordDefinition-hint')).toBeHidden();

    expect(enrichRequests).toHaveLength(1);
    expect(enrichRequests[0].postDataJSON()).toEqual({ original: 'lantern', fields: ['definition', 'synonyms', 'examples'] });
    const headers = await enrichRequests[0].allHeaders();
    expect(headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(headers.apikey).toMatch(/^sb_publishable_/);

    await page.getByTestId('save-word-btn').click();
    await expect(page.locator('text=Word added successfully')).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vocabulary')).words);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      original: 'lantern', translation: 'фонарь', definition: ENRICH_ANSWER.definition, phonetic: '',
      synonyms: ['lamp', 'light'], examples: ENRICH_ANSWER.examples
    });
  });
});
