// ============================================================================
// AI FILL: asks the enrich Edge Function (supabase/functions/enrich) for fields of the Add form;
// only users signed in to Cloud backup may call it, a limited number of times a day
// ============================================================================

const { SUPABASE_URL, SUPABASE_KEY } = require('./supabase-config.js');

const ENRICH_URL = `${SUPABASE_URL}/functions/v1/enrich`;
const LIMIT_REACHED_STATUS = 429;
// The Add form field each AI field fills
const FORM_FIELD_IDS = {
    translation: 'translation',
    definition: 'wordDefinition',
    examples: 'wordExamples',
    synonyms: 'wordSynonyms',
    phonetic: 'wordPhonetic'
};
const AI_FIELDS = Object.keys(FORM_FIELD_IDS);

// Fields Fill still has work for: empty ones and ones whose text gives the answer away
function fieldsToFill(values, flagged) {
    return AI_FIELDS.filter(field => !String(values[field] ?? '').trim() || flagged.includes(field));
}

// Resolves to the function's { field: value, remaining } answer; throws when signed out or when the call fails,
// with limitReached set when today's AI limit is used up
async function requestFill({ original, fields, getAccessToken, fetch: fetchFn }) {
    const token = await getAccessToken();
    if (!token) throw new Error('AI needs Cloud backup sign-in');
    const response = await fetchFn(ENRICH_URL, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ original, fields })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(body.error || `AI request failed (${response.status})`);
        error.limitReached = response.status === LIMIT_REACHED_STATUS;
        throw error;
    }
    return body;
}

// Form values for the requested fields the answer holds, written the way the dictionary writes them
function toFormValues(answer, fields) {
    const format = (field, value) => {
        if (field === 'examples') return value.join('\n');
        if (field === 'synonyms') return value.join(', ');
        return value;
    };
    return Object.fromEntries(fields
        .filter(field => answer[field] !== undefined)
        .map(field => [FORM_FIELD_IDS[field], format(field, answer[field])]));
}

module.exports = { AI_FIELDS, FORM_FIELD_IDS, fieldsToFill, requestFill, toFormValues };
