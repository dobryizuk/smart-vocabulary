// ============================================================================
// WORD BUILDER: the model behind the "build the answer from tiles" exercise.
// An answer is built from units: its letters, or its words when it is a phrase with more
// than 15 letters to build. A tile holds one unit with how many times the answer has it
// ============================================================================

// Spaces, hyphens and apostrophes are shown in the answer row but never built by the user
const FIXED_CHARACTER = /[\s'’-]/;

// Built from words, an answer keeps its spaces and punctuation fixed; apostrophes and hyphens stay inside a word
const FIXED_IN_WORDS = /[\s.,!?;:]/;
const WORD_UNITS = /[\s.,!?;:]|[^\s.,!?;:]+/g;

const MAX_LETTERS_TO_BUILD = 15;

const keepOrder = (items) => items;
const toBuild = (slots) => slots.filter(({ fixed }) => !fixed);

function letterSlots(answer) {
    return [...answer].map((text) => ({ text, fixed: FIXED_CHARACTER.test(text) }));
}

function wordSlots(answer) {
    return answer.match(WORD_UNITS).map((text) => ({ text, fixed: FIXED_IN_WORDS.test(text) }));
}

// One tile per unit, compared ignoring case: a letter shows in lower case, a word as the answer has it first
function createTiles(slots, unit) {
    const tiles = new Map();
    toBuild(slots).forEach(({ text }) => {
        const key = text.toLowerCase();
        const tile = tiles.get(key) || { text: unit === 'letter' ? key : text, total: 0 };
        tiles.set(key, { ...tile, total: tile.total + 1 });
    });
    return [...tiles.values()];
}

// A phrase with more than 15 letters to build is built from its words; a single word always from its letters
function createSlots(answer) {
    const letters = letterSlots(answer);
    if (toBuild(letters).length <= MAX_LETTERS_TO_BUILD) return { unit: 'letter', slots: letters };
    const words = wordSlots(answer);
    return toBuild(words).length > 1 ? { unit: 'word', slots: words } : { unit: 'letter', slots: letters };
}

function createBuildState(original, shuffle = keepOrder) {
    const { unit, slots } = createSlots(original.trim());
    return { unit, slots, tiles: shuffle(createTiles(slots, unit)), entered: [], mistakes: 0 };
}

function countUnitsToBuild(state) {
    return toBuild(state.slots).length;
}

function remainingCount(state, text) {
    const tile = state.tiles.find((candidate) => candidate.text === text);
    if (!tile) return 0;
    return tile.total - state.entered.filter((entered) => entered === text).length;
}

function isComplete(state) {
    return state.entered.length === countUnitsToBuild(state);
}

// A tile placed where the answer has another unit is a mistake; Undo does not take it back
function placeTile(state, text) {
    if (isComplete(state) || remainingCount(state, text) <= 0) return state;
    const placed = { ...state, entered: [...state.entered, text] };
    return { ...placed, mistakes: state.mistakes + Number(!isPlacedRight(placed, state.entered.length)) };
}

function undoTile(state) {
    return { ...state, entered: state.entered.slice(0, -1) };
}

// Whether the unit placed at `index` is the unit the answer has there, ignoring case
function isPlacedRight(state, index) {
    const expected = toBuild(state.slots)[index];
    return index < state.entered.length && state.entered[index].toLowerCase() === expected.text.toLowerCase();
}

// One entry per slot of the answer; `size` is the length of the slot's unit, `active` marks the next slot
// to fill, `right` tells whether a placed unit fits its slot (null for empty and fixed slots).
// A right unit shows as the answer has it, a wrong one as its tile
function getUnitView(state) {
    let built = 0;
    return state.slots.map(({ text, fixed }) => {
        const size = [...text].length;
        if (fixed) return { text, size, fixed, active: false, right: null };
        const placed = built < state.entered.length;
        const right = placed ? isPlacedRight(state, built) : null;
        const slot = {
            text: right ? text : (state.entered[built] ?? ''),
            size,
            fixed,
            active: built === state.entered.length,
            right
        };
        built++;
        return slot;
    });
}

// The slots of each word of the answer, with the punctuation next to it; the gaps between words are not slots
function getSlotView(state) {
    const words = [[]];
    getUnitView(state).forEach((slot, index) => {
        if (/\s/.test(state.slots[index].text)) {
            if (words.at(-1).length > 0) words.push([]);
            return;
        }
        words.at(-1).push(slot);
    });
    return words.filter((word) => word.length > 0);
}

function getBuiltText(state) {
    return getUnitView(state).map(({ text }) => text).join('');
}

function isCorrect(state, original) {
    return isComplete(state) && getBuiltText(state).toLowerCase() === original.trim().toLowerCase();
}

function checkBuild(state, original) {
    return { ...state, correct: isCorrect(state, original) };
}

module.exports = {
    createBuildState,
    countUnitsToBuild,
    remainingCount,
    isComplete,
    placeTile,
    undoTile,
    isPlacedRight,
    getSlotView,
    getBuiltText,
    isCorrect,
    checkBuild
};
