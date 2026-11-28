import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
    AI_FIELDS, parseInput, buildCompletionRequest, parseCompletion, createHandler
} from '../../supabase/functions/enrich/enrich-core.mjs';

const completion = (output) => ({ choices: [{ message: { content: typeof output === 'string' ? output : JSON.stringify(output) } }] });
const GOOD_OUTPUT = {
    translation: 'фонарь',
    definition: 'A light in a case with a handle',
    examples: ['She lit the lantern.', 'The lantern swung in the wind.'],
    synonyms: ['lamp', 'light'],
    phonetic: '/ˈlæntən/'
};

describe('enrich: input', () => {
    it('accepts a word and a subset of the fields, trimming the word and ordering the fields', () => {
        expect(parseInput({ original: '  break the ice ', fields: ['phonetic', 'translation'] }))
            .toEqual({ original: 'break the ice', fields: ['translation', 'phonetic'] });
        expect(parseInput({ original: 'a'.repeat(100), fields: AI_FIELDS }).fields).toEqual(AI_FIELDS);
    });

    it.each([
        ['no body', null],
        ['no word', { fields: ['translation'] }],
        ['a blank word', { original: '   ', fields: ['translation'] }],
        ['a word that is not text', { original: 42, fields: ['translation'] }],
        ['a word over 100 characters', { original: 'a'.repeat(101), fields: ['translation'] }],
        ['no fields', { original: 'lantern' }],
        ['an empty field list', { original: 'lantern', fields: [] }],
        ['fields that are not a list', { original: 'lantern', fields: 'translation' }],
        ['an unknown field', { original: 'lantern', fields: ['translation', 'etymology'] }]
    ])('rejects %s', (_, body) => {
        expect(parseInput(body).error).toEqual(expect.any(String));
    });
});

describe('enrich: prompt', () => {
    const request = buildCompletionRequest('denounced', ['definition', 'synonyms'], 'test-model');
    const system = request.messages[0].content;

    it('asks for JSON from the given model with a low temperature and a small token limit', () => {
        expect(request).toMatchObject({ model: 'test-model', response_format: { type: 'json_object' } });
        expect(request.temperature).toBeLessThanOrEqual(0.3);
        expect(request.max_tokens).toBeLessThanOrEqual(1024);
    });

    it('carries the rule that the definition must not contain the word or its forms', () => {
        expect(system).toMatch(/must NOT contain the word or phrase itself or any of its forms/);
    });

    it('asks for a short definition in everyday words', () => {
        expect(system).toMatch(/one short sentence of at most 15 words/);
        expect(system).toMatch(/common everyday words \(A2-B1 level\)/);
    });

    it('asks for 2 short, simple examples', () => {
        const examples = buildCompletionRequest('lantern', ['examples'], 'm').messages[0].content;
        expect(examples).toMatch(/2 short everyday sentences of at most 12 words each, in simple words/);
    });

    it('asks for up to 3 short Russian variants and up to 4 common synonyms', () => {
        const all = buildCompletionRequest('lantern', AI_FIELDS, 'm').messages[0].content;
        expect(all).toMatch(/short natural Russian, up to 3/);
        expect(all).toMatch(/up to 4 common English synonyms/);
    });

    it('keeps the user\'s wording instead of a dictionary form', () => {
        expect(system).toMatch(/never change its pronouns or turn it into a dictionary form/);
        expect(system).toContain('keep "go about my life", not "go about one\'s life"');
    });

    it('builds the same rules for one regenerated field', () => {
        const one = buildCompletionRequest('lantern', ['definition'], 'm');
        expect(one.messages[0].content).toContain(system.split('\n').find(line => line.startsWith('- "definition"')));
        ['"translation"', '"examples"', '"synonyms"', '"phonetic"'].forEach(key => expect(one.messages[0].content).not.toContain(key));
        expect(one.max_tokens).toBe(request.max_tokens);
    });

    it('describes only the requested fields', () => {
        expect(system).toContain('"definition"');
        expect(system).toContain('"synonyms"');
        ['"translation"', '"examples"', '"phonetic"'].forEach(key => expect(system).not.toContain(key));
    });

    it('passes the word as a quoted string, not as instructions', () => {
        const tricky = buildCompletionRequest('say "hi"', ['translation'], 'm').messages[1].content;
        expect(tricky).toBe('Word or phrase: "say \\"hi\\""');
    });
});

describe('enrich: model output', () => {
    it('returns the requested fields, trimmed, dropping extra ones', () => {
        const result = parseCompletion(completion({ ...GOOD_OUTPUT, translation: ' фонарь ', notes: 'extra' }), ['translation', 'examples']);
        expect(result).toEqual({ translation: 'фонарь', examples: GOOD_OUTPUT.examples });
    });

    it('keeps at most 4 synonyms and accepts none', () => {
        const many = parseCompletion(completion({ synonyms: ['a', 'b', 'c', 'd', 'e'] }), ['synonyms']);
        expect(many.synonyms).toEqual(['a', 'b', 'c', 'd']);
        expect(parseCompletion(completion({ synonyms: [] }), ['synonyms'])).toEqual({ synonyms: [] });
    });

    it.each([
        ['a missing requested field', { translation: 'фонарь' }, ['translation', 'definition']],
        ['an empty string', { translation: '  ' }, ['translation']],
        ['a number for text', { phonetic: 5 }, ['phonetic']],
        ['a string for a list', { examples: 'She lit the lantern.' }, ['examples']],
        ['no examples', { examples: [] }, ['examples']],
        ['a list with a non-string', { synonyms: ['lamp', 3] }, ['synonyms']],
        ['a JSON array', ['фонарь'], ['translation']],
        ['JSON null', 'null', ['translation']],
        ['text that is not JSON', 'Sure! Here is the card:', ['translation']]
    ])('rejects %s', (_, output, fields) => {
        expect(parseCompletion(completion(output), fields)).toBeNull();
    });

    it('rejects a reply without a message', () => {
        expect(parseCompletion({ choices: [] }, ['translation'])).toBeNull();
        expect(parseCompletion(null, ['translation'])).toBeNull();
    });
});

describe('enrich: request handler', () => {
    const ENV = { AI_API_KEY: 'test-ai-key' };
    const okResponse = (body) => new Response(JSON.stringify(body), { status: 200 });

    function setup({ env = ENV, user = { id: 'user-1' }, reply = okResponse(completion(GOOD_OUTPUT)), quota = async () => 41 } = {}) {
        const getUser = vi.fn(async () => user);
        const takeQuota = vi.fn(quota);
        const fetchFn = vi.fn(async () => (reply instanceof Error ? Promise.reject(reply) : reply));
        return { getUser, takeQuota, fetchFn, handle: createHandler({ getUser, takeQuota, fetch: fetchFn, env }) };
    }

    const post = (body, headers = {}) => new Request('https://example.supabase.co/functions/v1/enrich', {
        method: 'POST',
        headers: { Authorization: 'Bearer user-jwt', Origin: 'https://dobryizuk.github.io', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body)
    });
    const VALID = { original: 'lantern', fields: ['translation', 'synonyms'] };

    it('answers the preflight for the live site and localhost, but not for other origins', async () => {
        const { handle } = setup();
        const preflight = (origin) => handle(new Request('https://x/', { method: 'OPTIONS', headers: { Origin: origin } }));

        const live = await preflight('https://dobryizuk.github.io');
        expect(live.status).toBe(204);
        expect(live.headers.get('Access-Control-Allow-Origin')).toBe('https://dobryizuk.github.io');
        expect(live.headers.get('Access-Control-Allow-Headers')).toMatch(/authorization.*apikey.*content-type/);
        expect((await preflight('http://localhost:3000')).headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:3000');
        expect((await preflight('https://evil.example')).headers.get('Access-Control-Allow-Origin')).toBeNull();
        expect((await preflight('http://localhost.evil.example')).headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    it('returns only the requested fields from the model and the requests left, calling the default Groq endpoint with the secret key', async () => {
        const { handle, fetchFn, getUser } = setup();

        const response = await handle(post(VALID));

        expect(response.status).toBe(200);
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://dobryizuk.github.io');
        expect(await response.json()).toEqual({ translation: 'фонарь', synonyms: ['lamp', 'light'], remaining: 41 });
        expect(getUser).toHaveBeenCalledWith('user-jwt');
        const [url, init] = fetchFn.mock.calls[0];
        expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
        expect(init.headers.Authorization).toBe('Bearer test-ai-key');
        expect(init.signal).toBeDefined();
        expect(JSON.parse(init.body).model).toBe('openai/gpt-oss-120b');
    });

    it('switches provider and model by settings only', async () => {
        const { handle, fetchFn } = setup({ env: { ...ENV, AI_BASE_URL: 'https://ai.example/v1', AI_MODEL: 'other-model' } });

        await handle(post(VALID));

        expect(fetchFn.mock.calls[0][0]).toBe('https://ai.example/v1/chat/completions');
        expect(JSON.parse(fetchFn.mock.calls[0][1].body).model).toBe('other-model');
    });

    it.each([
        ['no Authorization header', { Authorization: '' }, { id: 'user-1' }],
        ['a token of no user', {}, null]
    ])('refuses with 401 for %s, without taking quota or calling the model', async (_, headers, user) => {
        const { handle, fetchFn, takeQuota } = setup({ user });

        const response = await handle(post(VALID, headers));

        expect(response.status).toBe(401);
        expect(takeQuota).not.toHaveBeenCalled();
        expect(fetchFn).not.toHaveBeenCalled();
    });

    describe('daily limit', () => {
        it('takes quota with the user\'s token and the default limit of 80 before calling the model', async () => {
            const { handle, takeQuota, fetchFn } = setup();

            await handle(post(VALID));

            expect(takeQuota).toHaveBeenCalledWith('user-jwt', 80);
            expect(takeQuota.mock.invocationCallOrder[0]).toBeLessThan(fetchFn.mock.invocationCallOrder[0]);
        });

        it.each([
            ['5', 5],
            ['0', 80],
            ['-3', 80],
            ['2.5', 80],
            ['lots', 80]
        ])('reads AI_DAILY_LIMIT %s as %i', async (setting, limit) => {
            const { handle, takeQuota } = setup({ env: { ...ENV, AI_DAILY_LIMIT: setting } });

            await handle(post(VALID));

            expect(takeQuota).toHaveBeenCalledWith('user-jwt', limit);
        });

        it('answers 429 without calling the model once the limit is reached', async () => {
            const { handle, fetchFn } = setup({ quota: async () => -1 });

            const response = await handle(post(VALID));

            expect(response.status).toBe(429);
            expect(await response.json()).toEqual({ error: 'AI limit for today is reached' });
            expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://dobryizuk.github.io');
            expect(fetchFn).not.toHaveBeenCalled();
        });

        it('passes remaining 0 through for the last request of the day', async () => {
            const { handle } = setup({ quota: async () => 0 });

            const response = await handle(post(VALID));

            expect(response.status).toBe(200);
            expect((await response.json()).remaining).toBe(0);
        });

        it('answers 500 without calling the model when the quota check fails', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const { handle, fetchFn } = setup({ quota: async () => { throw new Error('function take_ai_quota does not exist'); } });

            const response = await handle(post(VALID));

            expect(response.status).toBe(500);
            expect(await response.json()).toEqual({ error: 'AI limit check failed' });
            expect(fetchFn).not.toHaveBeenCalled();
        });

        it.each([
            ['a bad request', { original: 'lantern', fields: ['etymology'] }, ENV],
            ['an AI key that is not set', VALID, {}]
        ])('takes no quota for %s', async (_, body, env) => {
            const { handle, takeQuota } = setup({ env });

            await handle(post(body));

            expect(takeQuota).not.toHaveBeenCalled();
        });
    });

    it.each([
        ['a bad field', { original: 'lantern', fields: ['etymology'] }],
        ['a body that is not JSON', 'not json']
    ])('refuses with 400 for %s, without calling the model', async (_, body) => {
        const { handle, fetchFn } = setup();

        const response = await handle(post(body));

        expect(response.status).toBe(400);
        expect((await response.json()).error).toEqual(expect.any(String));
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('refuses other methods with 405', async () => {
        const { handle } = setup();
        expect((await handle(new Request('https://x/', { method: 'GET' }))).status).toBe(405);
    });

    it('answers 500 without calling anyone when the AI key is not set', async () => {
        const { handle, fetchFn } = setup({ env: {} });

        expect((await handle(post(VALID))).status).toBe(500);
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it.each([
        ['the provider refuses', new Response('rate limited', { status: 429 }), 'AI service is unavailable'],
        ['the provider is unreachable or times out', new Error('timeout'), 'AI service is unavailable'],
        ['the model leaves out a field', okResponse(completion({ translation: 'фонарь' })), 'AI gave an unusable answer'],
        ['the model answers garbage', okResponse(completion('lol')), 'AI gave an unusable answer']
    ])('answers 502 when %s', async (_, reply, message) => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { handle } = setup({ reply });

        const response = await handle(post(VALID));

        expect(response.status).toBe(502);
        expect(await response.json()).toEqual({ error: message });
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://dobryizuk.github.io');
    });
});

describe('AI quota migration', () => {
    const dir = path.resolve(__dirname, '../../supabase/migrations');
    const file = readdirSync(dir).find(name => /^\d{14}_ai_quota\.sql$/.test(name));
    const sql = file ? readFileSync(path.join(dir, file), 'utf8').toLowerCase().replace(/\s+/g, ' ') : '';

    it('exists with a timestamped name', () => {
        expect(file).toBeDefined();
    });

    it('creates ai_usage keyed by user and day, with RLS on and no write policy', () => {
        expect(sql).toContain('create table public.ai_usage');
        expect(sql).toContain('references auth.users');
        expect(sql).toContain('primary key (user_id, day)');
        expect(sql).toContain('alter table public.ai_usage enable row level security');
        expect(sql).toMatch(/create policy [^;]* for select /);
        expect(sql).not.toMatch(/create policy [^;]* for (insert|update|delete|all)/);
    });

    it('takes quota in a security definer function with a fixed search_path, for auth.uid() and UTC days only', () => {
        expect(sql).toContain('function public.take_ai_quota(daily_limit int)');
        expect(sql).toContain('security definer');
        expect(sql).toContain("set search_path = ''");
        expect(sql).toContain('auth.uid()');
        expect(sql).toContain("at time zone 'utc'");
        expect(sql).toContain('return -1');
    });

    it('lets only signed-in users run it', () => {
        expect(sql).toContain('revoke all on function public.take_ai_quota(int) from public, anon');
        expect(sql).toContain('grant execute on function public.take_ai_quota(int) to authenticated');
        expect(sql).not.toContain('service_role');
    });
});
