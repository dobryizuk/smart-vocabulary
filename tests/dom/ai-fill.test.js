import { describe, it, expect, vi } from 'vitest';

const { fieldsToFill, requestFill, toFormValues } = require('../../js/ai-fill.js');
const { SUPABASE_URL, SUPABASE_KEY } = require('../../js/supabase-config.js');

const jsonResponse = (status, body) => ({ ok: status < 400, status, json: async () => body });

describe('AI fill: fields to fill', () => {
    const FILLED = { translation: 'фонарь', definition: 'A light in a case', examples: 'She lit it.', synonyms: 'lamp', phonetic: '/ˈlæntən/' };

    it('lists the empty fields and none once all are filled and clean', () => {
        expect(fieldsToFill({ ...FILLED, definition: '', phonetic: '   ', examples: undefined }, []))
            .toEqual(['definition', 'examples', 'phonetic']);
        expect(fieldsToFill(FILLED, [])).toEqual([]);
    });

    it('lists a filled field the hint validator flags', () => {
        expect(fieldsToFill(FILLED, ['definition'])).toEqual(['definition']);
    });
});

describe('AI fill: request', () => {
    const fetchReplying = (status, body) => vi.fn(async () => jsonResponse(status, body));

    it('posts the word and the fields to the enrich function with the project key and the user token', async () => {
        const fetchFn = fetchReplying(200, { translation: 'фонарь' });

        const answer = await requestFill({ original: 'lantern', fields: ['translation'], getAccessToken: async () => 'user-jwt', fetch: fetchFn });

        expect(answer).toEqual({ translation: 'фонарь' });
        expect(fetchFn).toHaveBeenCalledTimes(1);
        const [url, init] = fetchFn.mock.calls[0];
        expect(url).toBe(`${SUPABASE_URL}/functions/v1/enrich`);
        expect(init.method).toBe('POST');
        expect(init.headers).toEqual({ apikey: SUPABASE_KEY, Authorization: 'Bearer user-jwt', 'Content-Type': 'application/json' });
        expect(JSON.parse(init.body)).toEqual({ original: 'lantern', fields: ['translation'] });
    });

    it('makes no call without a session', async () => {
        const fetchFn = fetchReplying(200, {});

        await expect(requestFill({ original: 'lantern', fields: ['translation'], getAccessToken: async () => null, fetch: fetchFn }))
            .rejects.toThrow('AI needs Cloud backup sign-in');
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('throws the function\'s error message, or the status when the body has none', async () => {
        const call = (fetchFn) => requestFill({ original: 'lantern', fields: ['translation'], getAccessToken: async () => 'jwt', fetch: fetchFn });

        await expect(call(fetchReplying(502, { error: 'AI gave an unusable answer' }))).rejects.toThrow('AI gave an unusable answer');
        await expect(call(vi.fn(async () => ({ ok: false, status: 503, json: async () => { throw new SyntaxError('html'); } }))))
            .rejects.toThrow('AI request failed (503)');
        await expect(call(vi.fn(async () => { throw new TypeError('Load failed'); }))).rejects.toThrow('Load failed');
    });

    it('marks a 429 as the daily limit reached, and no other failure', async () => {
        const call = (fetchFn) => requestFill({ original: 'lantern', fields: ['translation'], getAccessToken: async () => 'jwt', fetch: fetchFn })
            .catch(error => error);

        const limit = await call(fetchReplying(429, { error: 'AI limit for today is reached' }));
        expect(limit.message).toBe('AI limit for today is reached');
        expect(limit.limitReached).toBe(true);
        expect((await call(fetchReplying(502, { error: 'AI service is unavailable' }))).limitReached).toBe(false);
    });

    it('passes the requests left today through with the answer', async () => {
        const answer = await requestFill({
            original: 'lantern', fields: ['translation'], getAccessToken: async () => 'jwt', fetch: fetchReplying(200, { translation: 'фонарь', remaining: 0 })
        });
        expect(answer).toEqual({ translation: 'фонарь', remaining: 0 });
    });
});

describe('AI fill: form values', () => {
    const ANSWER = { translation: 'фонарь', definition: 'A light', examples: ['One.', 'Two.'], synonyms: ['lamp', 'light'], phonetic: '/x/' };

    it('writes lists the way the dictionary does: examples one per line, synonyms comma-separated', () => {
        expect(toFormValues(ANSWER, ['translation', 'definition', 'examples', 'synonyms', 'phonetic'])).toEqual({
            translation: 'фонарь', wordDefinition: 'A light', wordExamples: 'One.\nTwo.', wordSynonyms: 'lamp, light', wordPhonetic: '/x/'
        });
    });

    it('keeps to the requested fields, whatever else the answer holds', () => {
        expect(toFormValues(ANSWER, ['synonyms'])).toEqual({ wordSynonyms: 'lamp, light' });
        expect(toFormValues({ synonyms: ['lamp'] }, ['synonyms', 'definition'])).toEqual({ wordSynonyms: 'lamp' });
        expect(toFormValues({ synonyms: ['lamp'], remaining: 3 }, ['synonyms'])).toEqual({ wordSynonyms: 'lamp' });
    });
});
