import { describe, it, expect } from 'vitest';

const WordBuilder = require('../../js/word-builder.js');

const place = (state, ...letters) => letters.reduce(WordBuilder.placeTile, state);

describe('Word builder tiles', () => {
  it('makes one tile per unique letter with the number of occurrences', () => {
    const { tiles } = WordBuilder.createBuildState('Hello');
    expect(tiles).toEqual([
      { text: 'h', total: 1 },
      { text: 'e', total: 1 },
      { text: 'l', total: 2 },
      { text: 'o', total: 1 }
    ]);
  });

  it('counts upper and lower case as the same letter', () => {
    const { tiles } = WordBuilder.createBuildState('AaA');
    expect(tiles).toEqual([{ text: 'a', total: 3 }]);
  });

  it('orders tiles with the given shuffle', () => {
    const state = WordBuilder.createBuildState('abc', (items) => [...items].reverse());
    expect(state.tiles.map(({ text }) => text)).toEqual(['c', 'b', 'a']);
  });

  it('keeps space, hyphen and apostrophe as fixed slots without tiles', () => {
    const state = WordBuilder.createBuildState("rock-n'roll now");
    const fixed = state.slots.filter(({ fixed: isFixed }) => isFixed).map(({ text }) => text);
    expect(fixed).toEqual(['-', "'", ' ']);
    expect(state.tiles.map(({ text }) => text).join('')).toBe('rocknlw');
    expect(WordBuilder.countUnitsToBuild(state)).toBe(12);
  });

  it('shows fixed characters pre-filled and highlights the next empty slot', () => {
    const state = place(WordBuilder.createBuildState('a-b'), 'a');
    expect(WordBuilder.getSlotView(state)).toEqual([[
      { text: 'a', size: 1, fixed: false, active: false, right: true },
      { text: '-', size: 1, fixed: true, active: false, right: null },
      { text: '', size: 1, fixed: false, active: true, right: null }
    ]]);
  });

  it('groups the slots of a phrase by word and leaves the gaps out', () => {
    const state = WordBuilder.createBuildState('let me  out');
    const words = WordBuilder.getSlotView(state);
    expect(words.map((word) => word.length)).toEqual([3, 2, 3]);
    expect(words.flat().some(({ text }) => /\s/.test(text))).toBe(false);
    expect(WordBuilder.getBuiltText(place(state, 'l', 'e', 't', 'm', 'e', 'o', 'u', 't'))).toBe('let me  out');
  });

  it('keeps a hyphen and an apostrophe inside their word', () => {
    const state = WordBuilder.createBuildState("rock-n'roll now");
    const words = WordBuilder.getSlotView(state);
    expect(words.map((word) => word.map(({ text }) => text || '_').join(''))).toEqual(["____-_'____", '___']);
    expect(words[0].filter(({ fixed }) => fixed).map(({ text }) => text)).toEqual(['-', "'"]);
  });
});

describe('Word builder letter checking', () => {
  const rights = (state) => WordBuilder.getSlotView(state).flat().map(({ right }) => right);

  it('marks a placed letter right or wrong against its position, ignoring case', () => {
    const state = place(WordBuilder.createBuildState('Cat'), 'c', 't');
    expect(WordBuilder.isPlacedRight(state, 0)).toBe(true);
    expect(WordBuilder.isPlacedRight(state, 1)).toBe(false);
    expect(rights(state)).toEqual([true, false, null]);
  });

  it('is not right for a letter that is not placed yet', () => {
    const state = WordBuilder.createBuildState('cat');
    expect(WordBuilder.isPlacedRight(state, 0)).toBe(false);
    expect(WordBuilder.isPlacedRight(state, 5)).toBe(false);
  });

  it('matches letters by position and skips hyphens and apostrophes', () => {
    const state = place(WordBuilder.createBuildState("it's a-b"), 'i', 't', 'a');
    expect(rights(state)).toEqual([true, true, null, false, null, null, null]);
  });

  it('clears the mark of a wrong letter once it is undone', () => {
    let state = place(WordBuilder.createBuildState('let me'), 'l', 'm');
    expect(rights(state)).toEqual([true, false, null, null, null]);
    state = WordBuilder.undoTile(state);
    expect(rights(state)).toEqual([true, null, null, null, null]);
    expect(WordBuilder.remainingCount(state, 'm')).toBe(1);
    state = place(state, 'e', 't');
    expect(rights(state)).toEqual([true, true, true, null, null]);
  });
});

describe('Word builder placing and undo', () => {
  it('decrements the remaining count and refuses a letter with nothing left', () => {
    let state = WordBuilder.createBuildState('lol');
    state = place(state, 'l');
    expect(WordBuilder.remainingCount(state, 'l')).toBe(1);
    state = place(state, 'l', 'l');
    expect(WordBuilder.remainingCount(state, 'l')).toBe(0);
    expect(state.entered).toEqual(['l', 'l']);
  });

  it('refuses letters that are not in the word and letters after the last slot', () => {
    const state = place(WordBuilder.createBuildState('ab'), 'z');
    expect(state.entered).toEqual([]);
    const full = place(WordBuilder.createBuildState('ab'), 'a', 'b', 'a');
    expect(full.entered).toEqual(['a', 'b']);
  });

  it('undo removes the last placed letter and returns it to its tile', () => {
    let state = place(WordBuilder.createBuildState('ab'), 'a', 'b');
    state = WordBuilder.undoTile(state);
    expect(state.entered).toEqual(['a']);
    expect(WordBuilder.remainingCount(state, 'b')).toBe(1);
  });

  it('undo on an empty answer changes nothing', () => {
    const state = WordBuilder.undoTile(WordBuilder.createBuildState('ab'));
    expect(state.entered).toEqual([]);
  });

  it('does not mutate the previous state', () => {
    const before = WordBuilder.createBuildState('ab');
    WordBuilder.placeTile(before, 'a');
    expect(before.entered).toEqual([]);
  });
});

describe('Word builder completion and correctness', () => {
  it('is complete only when every slot is filled', () => {
    const state = WordBuilder.createBuildState('a b');
    expect(WordBuilder.isComplete(state)).toBe(false);
    expect(WordBuilder.isComplete(place(state, 'a'))).toBe(false);
    expect(WordBuilder.isComplete(place(state, 'a', 'b'))).toBe(true);
  });

  it('builds the text with fixed characters in place', () => {
    expect(WordBuilder.getBuiltText(place(WordBuilder.createBuildState("it's"), 'i', 't', 's'))).toBe("it's");
  });

  it('is correct ignoring case', () => {
    const state = place(WordBuilder.createBuildState('Paris'), 'p', 'a', 'r', 'i', 's');
    expect(WordBuilder.isCorrect(state, 'Paris')).toBe(true);
    expect(WordBuilder.checkBuild(state, 'Paris').correct).toBe(true);
  });

  it('is wrong for another order of the same letters', () => {
    const state = place(WordBuilder.createBuildState('ab'), 'b', 'a');
    expect(WordBuilder.isCorrect(state, 'ab')).toBe(false);
    expect(WordBuilder.checkBuild(state, 'ab').correct).toBe(false);
  });

  it('is not correct while incomplete', () => {
    const state = place(WordBuilder.createBuildState('ab'), 'a');
    expect(WordBuilder.isCorrect(state, 'ab')).toBe(false);
  });
});

describe('Word builder mistakes', () => {
  it('starts with no mistakes and right letters add none, fixed characters skipped', () => {
    expect(WordBuilder.createBuildState("it's").mistakes).toBe(0);
    expect(place(WordBuilder.createBuildState("it's"), 'i', 't', 's').mistakes).toBe(0);
    expect(place(WordBuilder.createBuildState('Cat'), 'c', 'a', 't').mistakes).toBe(0);
  });

  it('counts every letter placed where the answer has another one', () => {
    expect(place(WordBuilder.createBuildState('cat'), 'c', 't').mistakes).toBe(1);
    expect(place(WordBuilder.createBuildState('cat'), 't', 'a', 'c').mistakes).toBe(2);
  });

  it('keeps a mistake after the wrong letter is undone and counts it again when repeated', () => {
    let state = place(WordBuilder.createBuildState('hello'), 'o');
    state = WordBuilder.undoTile(state);
    expect(state.mistakes).toBe(1);
    state = place(state, 'o');
    expect(state.mistakes).toBe(2);
    state = place(WordBuilder.undoTile(state), 'h', 'e', 'l', 'l', 'o');
    expect(state.mistakes).toBe(2);
    expect(WordBuilder.isCorrect(state, 'hello')).toBe(true);
  });

  it('does not count a refused letter', () => {
    expect(place(WordBuilder.createBuildState('ab'), 'z').mistakes).toBe(0);
    expect(place(WordBuilder.createBuildState('ab'), 'a', 'b', 'a').mistakes).toBe(0);
    expect(place(WordBuilder.createBuildState('aab'), 'b', 'b').mistakes).toBe(1);
  });
});

describe('Word builder case in letter slots', () => {
  const texts = (state) => WordBuilder.getSlotView(state).flat().map(({ text }) => text);

  it('shows a right letter in the case of the answer and a wrong one as its tile', () => {
    const state = place(WordBuilder.createBuildState("I couldn't"), 'i', 'o');
    expect(texts(state)).toEqual(['I', 'o', '', '', '', '', '', "'", '']);
    expect(WordBuilder.getBuiltText(state)).toBe("I o'");
  });
});

describe('Word builder units: letters or words (C36)', () => {
  const PHRASE = "Well, I couldn't care less about well-known rules!";
  const groups = (state) => WordBuilder.getSlotView(state).map((word) => word.map(({ text, fixed }) => (fixed ? `[${text}]` : text || '_')));

  it('builds from letters up to 15 letters and from words from 16', () => {
    expect(WordBuilder.createBuildState('under the weather').unit).toBe('letter');
    const state = WordBuilder.createBuildState('spill the beans now');
    expect(state.unit).toBe('word');
    expect(state.tiles.map(({ text }) => text)).toEqual(['spill', 'the', 'beans', 'now']);
    expect(WordBuilder.countUnitsToBuild(state)).toBe(4);
  });

  it('does not count spaces, hyphens and apostrophes toward the 15 letters', () => {
    expect(WordBuilder.createBuildState("it's well-known now").unit).toBe('letter');
  });

  it('keeps a single long word on letter tiles', () => {
    const state = WordBuilder.createBuildState('responsibilities');
    expect(state.unit).toBe('letter');
    expect(WordBuilder.countUnitsToBuild(state)).toBe(16);
  });

  it('splits on whitespace and shows punctuation as fixed slots next to its word', () => {
    const state = WordBuilder.createBuildState(PHRASE);
    expect(groups(state)).toEqual([['_', '[,]'], ['_'], ['_'], ['_'], ['_'], ['_'], ['_'], ['_', '[!]']]);
    expect(state.tiles.map(({ text }) => text)).toEqual(['Well', 'I', "couldn't", 'care', 'less', 'about', 'well-known', 'rules']);
  });

  it('keeps apostrophes and hyphens inside a word tile and gives each slot the length of its word', () => {
    const state = WordBuilder.createBuildState(PHRASE);
    const slots = WordBuilder.getSlotView(state).flat();
    expect(slots.map(({ size }) => size)).toEqual([4, 1, 1, 8, 4, 4, 5, 10, 5, 1]);
  });

  it('builds the phrase word by word with its punctuation in place', () => {
    const words = ['Well', 'I', "couldn't", 'care', 'less', 'about', 'well-known', 'rules'];
    const state = place(WordBuilder.createBuildState(PHRASE), ...words);
    expect(WordBuilder.isComplete(state)).toBe(true);
    expect(WordBuilder.getBuiltText(state)).toBe(PHRASE);
    expect(WordBuilder.checkBuild(state, PHRASE).correct).toBe(true);
    expect(state.mistakes).toBe(0);
  });

  it('shows each tile in the case of the answer and matches it ignoring case', () => {
    const state = WordBuilder.createBuildState('The cat saw the dog in the park');
    expect(state.tiles[0]).toEqual({ text: 'The', total: 3 });
    const built = place(state, 'The', 'cat', 'saw', 'The');
    expect(WordBuilder.isPlacedRight(built, 3)).toBe(true);
    expect(groups(built).flat().slice(0, 4)).toEqual(['The', 'cat', 'saw', 'the']);
    expect(built.mistakes).toBe(0);
  });

  it('keeps "I" in capitals', () => {
    const state = WordBuilder.createBuildState('I would rather stay at home');
    expect(state.tiles.map(({ text }) => text)).toContain('I');
    expect(groups(place(state, 'I'))[0]).toEqual(['I']);
  });

  it('counts a repeated word on one tile and uses it up', () => {
    let state = WordBuilder.createBuildState('the more the merrier for the rest');
    expect(state.tiles.find(({ text }) => text === 'the').total).toBe(3);
    state = place(state, 'the', 'more', 'the');
    expect(WordBuilder.remainingCount(state, 'the')).toBe(1);
    state = place(state, 'merrier', 'for', 'the');
    expect(WordBuilder.remainingCount(state, 'the')).toBe(0);
    expect(place(state, 'the').entered).toEqual(state.entered);
  });

  it('counts a wrong word as a mistake that Undo does not take back, and clears its slot', () => {
    let state = place(WordBuilder.createBuildState('spill the beans now'), 'spill', 'beans');
    expect(state.mistakes).toBe(1);
    expect(groups(state)).toEqual([['spill'], ['beans'], ['_'], ['_']]);
    expect(WordBuilder.getSlotView(state).flat().map(({ right }) => right)).toEqual([true, false, null, null]);

    state = WordBuilder.undoTile(state);
    expect(state.mistakes).toBe(1);
    expect(groups(state)).toEqual([['spill'], ['_'], ['_'], ['_']]);
    expect(WordBuilder.remainingCount(state, 'beans')).toBe(1);

    state = place(state, 'the', 'beans', 'now');
    expect(state.mistakes).toBe(1);
    expect(WordBuilder.checkBuild(state, 'spill the beans now').correct).toBe(true);
  });

  it('is wrong for the same words in another order', () => {
    const state = place(WordBuilder.createBuildState('spill the beans now'), 'the', 'spill', 'beans', 'now');
    expect(WordBuilder.checkBuild(state, 'spill the beans now').correct).toBe(false);
    expect(state.mistakes).toBe(2);
  });
});
