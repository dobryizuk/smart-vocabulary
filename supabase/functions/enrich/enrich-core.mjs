// ============================================================================
// ENRICH: fills fields of a word card with an OpenAI-compatible chat model. Plain JS with its
// dependencies injected, so the Edge Function (index.ts, Deno) runs it and Vitest tests it.
// ============================================================================

export const AI_FIELDS = ['translation', 'definition', 'examples', 'synonyms', 'phonetic'];

const MAX_ORIGINAL_LENGTH = 100;
const MAX_SYNONYMS = 4;
const TIMEOUT_MS = 15000;
const DEFAULT_DAILY_LIMIT = 80;
const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_MODEL = 'openai/gpt-oss-120b';
const LIVE_ORIGIN = 'https://dobryizuk.github.io';
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const FIELD_RULES = {
    translation: '"translation": short natural Russian, up to 3 comma-separated variants for distinct common meanings',
    definition: '"definition": one short sentence of at most 15 words, using only common everyday words (A2-B1 level), so a learner never needs to look up a word in it. It must NOT contain the word or phrase itself or any of its forms (e.g. no "denounce" when defining "denounced")',
    examples: '"examples": an array of 2 short everyday sentences of at most 12 words each, in simple words, that use the word or phrase',
    synonyms: `"synonyms": an array of up to ${MAX_SYNONYMS} common English synonyms`,
    phonetic: '"phonetic": the IPA transcription in slashes, e.g. /ˈlæntən/; for a phrase, transcribe the whole phrase'
};

// { original, fields } with the fields in canonical order, or { error } for a bad request
export function parseInput(body) {
    const original = typeof body?.original === 'string' ? body.original.trim() : '';
    if (!original || original.length > MAX_ORIGINAL_LENGTH) {
        return { error: `original must be a word or phrase of 1-${MAX_ORIGINAL_LENGTH} characters` };
    }
    const fields = body.fields;
    if (!Array.isArray(fields) || fields.length === 0 || !fields.every(field => AI_FIELDS.includes(field))) {
        return { error: `fields must be a non-empty list of: ${AI_FIELDS.join(', ')}` };
    }
    return { original, fields: AI_FIELDS.filter(field => fields.includes(field)) };
}

export function buildCompletionRequest(original, fields, model) {
    const rules = fields.map(field => `- ${FIELD_RULES[field]}`).join('\n');
    return {
        model,
        messages: [
            {
                role: 'system',
                content: 'You fill in a vocabulary card for a Russian speaker learning English. '
                    + 'Keep the user\'s wording: never change its pronouns or turn it into a dictionary form '
                    + '(keep "go about my life", not "go about one\'s life"); examples may use other pronouns naturally. '
                    + `Reply with one JSON object that has exactly these keys:\n${rules}`
            },
            { role: 'user', content: `Word or phrase: ${JSON.stringify(original)}` }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        // Reasoning models spend part of it before answering
        max_tokens: 1024
    };
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const text = (value) => (isText(value) ? value.trim() : undefined);
const textList = (value) => (Array.isArray(value) && value.every(isText) ? value.map(item => item.trim()) : undefined);

// A field's value from the model, or undefined when it has the wrong shape
const FIELD_PARSERS = {
    translation: text,
    definition: text,
    phonetic: text,
    examples: (value) => (textList(value)?.length ? textList(value) : undefined),
    // A word may have no synonyms at all
    synonyms: (value) => textList(value)?.slice(0, MAX_SYNONYMS)
};

// The requested fields only, or null when the reply is not JSON or a requested field is missing or malformed
export function parseCompletion(completion, fields) {
    let output;
    try {
        output = JSON.parse(completion?.choices?.[0]?.message?.content);
    } catch {
        return null;
    }
    if (!output || typeof output !== 'object' || Array.isArray(output)) return null;
    const result = {};
    for (const field of fields) {
        const value = FIELD_PARSERS[field](output[field]);
        if (value === undefined) return null;
        result[field] = value;
    }
    return result;
}

function corsHeaders(origin) {
    const allowed = origin === LIVE_ORIGIN || LOCAL_ORIGIN.test(origin ?? '');
    return {
        ...(allowed && { 'Access-Control-Allow-Origin': origin }),
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        Vary: 'Origin'
    };
}

const json = (status, body, headers) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' }
});

async function complete({ original, fields }, env, fetchFn) {
    const response = await fetchFn(`${env.AI_BASE_URL || DEFAULT_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.AI_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCompletionRequest(original, fields, env.AI_MODEL || DEFAULT_MODEL)),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) throw new Error(`AI provider answered ${response.status}`);
    return response.json();
}

// A positive whole number of AI requests a user may make a day
function dailyLimit(env) {
    const limit = Number(env.AI_DAILY_LIMIT);
    return Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_DAILY_LIMIT;
}

// getUser(token) resolves to the user the token belongs to, or null;
// takeQuota(token, dailyLimit) takes one request from the user's quota for today and resolves to the requests left, or -1;
// env holds AI_API_KEY and optionally AI_MODEL, AI_BASE_URL and AI_DAILY_LIMIT
export function createHandler({ getUser, takeQuota, fetch: fetchFn, env }) {
    return async function handle(request) {
        const cors = corsHeaders(request.headers.get('Origin'));
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        if (request.method !== 'POST') return json(405, { error: 'Method not allowed' }, cors);

        const token = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
        if (!token || !(await getUser(token))) return json(401, { error: 'Sign in to Cloud backup to use AI' }, cors);

        const input = parseInput(await request.json().catch(() => null));
        if (input.error) return json(400, { error: input.error }, cors);
        if (!env.AI_API_KEY) return json(500, { error: 'AI is not configured' }, cors);

        let remaining;
        try {
            remaining = await takeQuota(token, dailyLimit(env));
        } catch (error) {
            console.error('enrich quota:', error.message);
            return json(500, { error: 'AI limit check failed' }, cors);
        }
        if (remaining < 0) return json(429, { error: 'AI limit for today is reached' }, cors);

        let completion;
        try {
            completion = await complete(input, env, fetchFn);
        } catch (error) {
            console.error('enrich:', error.message);
            return json(502, { error: 'AI service is unavailable' }, cors);
        }
        const result = parseCompletion(completion, input.fields);
        return result ? json(200, { ...result, remaining }, cors) : json(502, { error: 'AI gave an unusable answer' }, cors);
    };
}
