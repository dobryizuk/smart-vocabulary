// ============================================================================
// SPACED REPETITION ALGORITHM with DI
// ============================================================================

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MIN_EASE = 1.3;
const MAX_EASE = 3.5;
const MAX_INTERVAL_DAYS = 180;
const STATUS_WINDOW = 5;
// Exercises in the order a word moves through them, by their name in the review history; writing is the top one
const EXERCISE_STAGES = ['regular', 'build', 'listen', 'reverse'];
// What each exercise stage is called on screen
const STAGE_LABELS = { regular: 'Recognize', build: 'Build', listen: 'Listen', reverse: 'Write' };
// Ratings of the "OK" and "Easy" buttons
const PASSED_RATINGS = ['easy', 'perfect'];
// In the order a word moves through them, as the vocabulary bars show them left to right
const STATUS_LABELS = { new: 'New', difficult: 'Difficult', learning: 'Learning', mastered: 'Mastered' };
const ANSWER_SCORE = { perfect: 1, easy: 1, medium: 0.5, hard: 0 };
const EASE_DELTA = { hard: -0.15, medium: 0.05, easy: 0.15, perfect: 0.25 };
const INTERVAL_MULTIPLIER = { medium: 0.9, easy: 1, perfect: 1.2 };

// A word is due when it was never reviewed or its review date has come
function isDue(word, now = new Date()) {
    return !word.nextReview || new Date(word.nextReview) <= now;
}

const status = (key) => ({ key, label: STATUS_LABELS[key] });

// Mean score of the last answers (1 = all right), or null while the word has none
function getRecentScore(word) {
    const answers = (word.reviewHistory || []).slice(-STATUS_WINDOW);
    if (answers.length === 0) return null;
    return answers.reduce((sum, answer) => sum + (ANSWER_SCORE[answer.difficulty] ?? 0), 0) / answers.length;
}

// Mastered while the last answer is OK or Easy in the top exercise stage (writing), so a later Hard there
// takes it back to Learning; otherwise struggling words show as Difficult. Answers saved without an
// exercise type count as recognition
function getWordStatus(word) {
    const last = word.reviewHistory?.at(-1);
    if (!last) return status('new');
    if (last.exerciseType === EXERCISE_STAGES.at(-1) && PASSED_RATINGS.includes(last.difficulty)) return status('mastered');
    return status(getRecentScore(word) < 0.5 ? 'difficult' : 'learning');
}

function stageShift(difficulty) {
    if (PASSED_RATINGS.includes(difficulty)) return 1;
    return difficulty === 'hard' ? -1 : 0;
}

// The stage of a word's next exercise follows its last rating: OK/Easy moves it one stage forward,
// Hard one stage back. Answers saved without an exercise type count as recognition
function stageOf(word) {
    const last = word.reviewHistory?.at(-1);
    if (!last) return EXERCISE_STAGES[0];

    const stage = Math.max(0, EXERCISE_STAGES.indexOf(last.exerciseType ?? 'regular'));
    return EXERCISE_STAGES[Math.min(EXERCISE_STAGES.length - 1, Math.max(0, stage + stageShift(last.difficulty)))];
}

function createSpacedRepetition(context) {
    const ctx = context || {};
    const getVocabulary = ctx.getVocabulary || (() => []);
    const debugLog = ctx.debugLog || (() => undefined);

    function getPreviousInterval(word) {
        const lastReview = word.reviewHistory?.at(-1);
        if (!word.nextReview || !lastReview) return 0;
        const elapsed = new Date(word.nextReview) - new Date(lastReview.date);
        return Math.max(0, Math.round(elapsed / MS_PER_DAY));
    }

    function calculateNextReview(difficulty, word) {
        const previousInterval = getPreviousInterval(word);
        const currentEase = word.easeFactor ?? MIN_EASE;
        const easeFactor = Math.min(MAX_EASE, Math.max(MIN_EASE, currentEase + EASE_DELTA[difficulty]));

        let interval = 1;
        if (difficulty !== 'hard' && previousInterval > 0) {
            const scaled = Math.round(previousInterval * easeFactor * INTERVAL_MULTIPLIER[difficulty]);
            interval = Math.min(MAX_INTERVAL_DAYS, Math.max(previousInterval + 1, scaled));
        }

        const nextReview = new Date();
        nextReview.setDate(nextReview.getDate() + interval);

        debugLog(`📊 Spaced Repetition: ${difficulty}, previous ${previousInterval}d -> ${interval}d, ease ${currentEase} -> ${easeFactor}, next ${nextReview.toISOString()}`);

        return {
            nextReview: nextReview.toISOString(),
            easeFactor,
            repetition: (word.repetition || 0) + 1
        };
    }

    function getWordsForReview() {
        const vocabulary = getVocabulary() || [];
        const now = new Date();
        debugLog('🔍 Checking words for review at:', now.toISOString());
        
        const wordsForReview = vocabulary.filter(word => isDue(word, now));
        debugLog(`📚 Found ${wordsForReview.length} words ready for review out of ${vocabulary.length} total`);
        return wordsForReview;
    }

    return { getPreviousInterval, calculateNextReview, getWordsForReview, isDue, getRecentScore, getWordStatus };
}

function createDefaultSpacedRepetition() {
    const g = (typeof window !== 'undefined') ? window : globalThis;
    return createSpacedRepetition({
        getVocabulary: () => g.SV?.DataManager?.vocabulary || [],
        debugLog: (...args) => g.SV?.debugLog?.(...args)
    });
}

const defaultSR = createDefaultSpacedRepetition();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = defaultSR;
    module.exports.createSpacedRepetition = createSpacedRepetition;
    module.exports.STATUS_LABELS = STATUS_LABELS;
    module.exports.EXERCISE_STAGES = EXERCISE_STAGES;
    module.exports.STAGE_LABELS = STAGE_LABELS;
    module.exports.stageOf = stageOf;
    module.exports.PASSED_RATINGS = PASSED_RATINGS;
}
