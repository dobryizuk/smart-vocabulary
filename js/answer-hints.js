// ============================================================================
// ANSWER HINTS: words of a prompt text (translation, definition) that give the answer away,
// e.g. "denounce" in the definition of "denounced"
// ============================================================================

const MIN_STEM_LENGTH = 4;
const STEM_ENDING_LENGTH = 2;
// Placeholders of a phrase like "take something for granted" that any definition may repeat
const IGNORED_WORDS = new Set(['something', 'someone', 'somebody', "one's", 'oneself']);

// Lowercase words; an inner apostrophe stays ("one's"), quotes around a word go ("'denounce'")
function tokenize(text) {
    return String(text ?? '').toLowerCase().replace(/’/g, "'").match(/\p{L}+(?:'\p{L}+)*/gu) ?? [];
}

// The stem a text word must start with: the answer word less up to two ending letters, at least four
function answerStems(answer) {
    return tokenize(answer)
        .filter(word => word.length >= MIN_STEM_LENGTH && !IGNORED_WORDS.has(word))
        .map(word => word.slice(0, Math.max(MIN_STEM_LENGTH, word.length - STEM_ENDING_LENGTH)));
}

function findAnswerHints(answer, text) {
    const stems = answerStems(answer);
    if (stems.length === 0) return [];
    const hints = tokenize(text).filter(word => stems.some(stem => word.startsWith(stem)));
    return [...new Set(hints)];
}

module.exports = { findAnswerHints };
