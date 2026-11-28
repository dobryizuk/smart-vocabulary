// ============================================================================
// EXERCISE SCREEN: what the exercises share — the card frame, the prompt card,
// the revealed answer, the word's voice and the screen's timers
// ============================================================================

const {
    escapeHtml, createSpeakAction, createSessionProgress, createAnswerLayout, createPrimaryAnswerBlock
} = require('../ui-components.js');

// Lets the card settle before the word is spoken
const AUTO_PLAY_DELAY_MS = 500;

// Longer prompts (a definition, a phrase) get a smaller title so they do not fill the screen
const LONG_TITLE_MIN_LENGTH = 31;

const currentWord = () => window.SV.AppState.currentLearningWord;

// The card of a word whose repeat was queued is that repeat: practice only, answered with Next
const isRepeatCard = () => window.SV.AppState.repeatedWords.has(currentWord());

// Timers of the screen on show: a new card or the end of the session cancels them
const screenTimeouts = [];

function scheduleOnScreen(callback, delay) {
    screenTimeouts.push(setTimeout(callback, delay));
}

function clearScreenTimeouts() {
    while (screenTimeouts.length) clearTimeout(screenTimeouts.pop());
}

// What a prompt or an answer says about the word: its translation, or its definition when that is preferred and exists
function getWordPrompt(word, showDefinition) {
    if (showDefinition && word.definition) {
        return { label: 'Definition', main: word.definition, detail: '' };
    }
    return { label: 'Translation', main: word.translation, detail: word.definition };
}

// What the card calls the answer: a phrase when it has a space
function answerKind(original) {
    return /\s/.test(original.trim()) ? 'phrase' : 'word';
}

function currentWordPrompt() {
    const showDefinition = window.SV?.SessionSettings?.getShowDefinition?.() ?? false;
    return getWordPrompt(currentWord(), showDefinition);
}

// The card's speaker button shows the wait while the word's natural voice clip is made
function speakCurrentWord() {
    const button = document.querySelector('#learningMain [data-action="speak-word"]');
    window.SV?.SpeechManager?.speakWord?.(currentWord().original, button);
}

function scheduleAutoPlay() {
    scheduleOnScreen(speakCurrentWord, AUTO_PLAY_DELAY_MS);
}

// What a checked answer is told, by its verdict: the tone of the writing field and the text
const VERDICT_FEEDBACK = {
    exact: { tone: 'success', text: 'Correct!' },
    close: { tone: 'warn', text: 'Almost — check the spelling' },
    wrong: { tone: 'danger', text: 'Not quite' }
};

// Edits a typo may have: none in answers under 4 characters, one up to 15 characters, two from 16
function allowedTypoEdits(answerLength) {
    if (answerLength < 4) return 0;
    return answerLength < 16 ? 1 : 2;
}

// The strongest rating a checked answer allows: Hard after a miss, Medium after a typo or a hint
function getMaxRating(verdict, hintsUsed = 0) {
    if (verdict === 'wrong') return 'hard';
    if (verdict === 'close' || hintsUsed > 0) return 'medium';
    return 'perfect';
}

function renderSessionProgress() {
    const { learningSession, sessionTotal } = window.SV.AppState;
    return createSessionProgress(sessionTotal - learningSession.length + 1, sessionTotal);
}

function getLearningLayout() {
    if (!document.getElementById('learningMain') || !document.getElementById('sessionProgressContainer')) {
        document.getElementById('learningContent').innerHTML = `
            <div id="sessionProgressContainer"></div>
            <div id="learningMain"></div>
        `;
    }
    return {
        mainEl: document.getElementById('learningMain'),
        progressEl: document.getElementById('sessionProgressContainer')
    };
}

// The frame of every exercise: session progress on top, then the task, the card and the exercise's controls
function showExerciseScreen({ task, cardHtml, controlsHtml }) {
    const { mainEl, progressEl } = getLearningLayout();
    const taskText = isRepeatCard() ? `One more time: ${task}` : task;
    mainEl.innerHTML = `<p class="learning-prompt">${taskText}</p>${cardHtml}${controlsHtml}`;
    progressEl.innerHTML = renderSessionProgress();
}

// Prompt card of the exercises where the word is produced from its translation
function renderExerciseCard({ extraClass = '', chip, title, definition }) {
    const definitionHtml = definition ? `<p class="exercise-card__definition">${escapeHtml(definition)}</p>` : '';
    const titleClass = title.length >= LONG_TITLE_MIN_LENGTH ? 'exercise-card__title exercise-card__title--long' : 'exercise-card__title';
    return `
        <section class="exercise-card ${extraClass}">
            <span class="exercise-card__chip">${escapeHtml(chip)}</span>
            <h2 class="${titleClass}">${escapeHtml(title)}</h2>
            ${definitionHtml}
        </section>
    `;
}

// The revealed answer: its main block (with the translation under it, when given), the word's details
// and the rating buttons up to maxRating (Next on a repeat); the word is spoken and the answer blocks
// kept above the sticky rating bar
function showAnswer(container, { label, value, actions, phonetic, translation, showDefinition, maxRating }) {
    container.insertAdjacentHTML('beforeend', createAnswerLayout({
        specificHtml: createPrimaryAnswerBlock(label, value, actions, phonetic) + createPrimaryAnswerBlock('Translation', translation),
        word: currentWord(),
        showDefinition,
        maxRating,
        isRepeat: isRepeatCard()
    }));
    speakCurrentWord();
    [...document.querySelectorAll('#learningContent .card-translation')].at(-1)?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
}

// After a check: the correct answer with its speaker and transcription. The meaning is already on the
// card, unless the card had none (listening): then the translation and the definition follow the answer
function revealCorrectAnswer(maxRating, { withMeaning = false } = {}) {
    const { original, phonetic, translation } = currentWord();
    showAnswer(getLearningLayout().mainEl, {
        label: 'Correct answer',
        value: original,
        actions: [createSpeakAction(original)],
        phonetic,
        translation: withMeaning ? translation : '',
        showDefinition: withMeaning,
        maxRating
    });
}

module.exports = {
    LONG_TITLE_MIN_LENGTH,
    scheduleOnScreen,
    clearScreenTimeouts,
    getWordPrompt,
    answerKind,
    currentWordPrompt,
    speakCurrentWord,
    scheduleAutoPlay,
    VERDICT_FEEDBACK,
    allowedTypoEdits,
    getMaxRating,
    showExerciseScreen,
    renderExerciseCard,
    showAnswer,
    revealCorrectAnswer
};
