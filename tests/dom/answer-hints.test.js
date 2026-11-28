import { describe, it, expect } from 'vitest';

const { findAnswerHints } = require('../../js/answer-hints.js');

describe('findAnswerHints', () => {
  it('flags the base form of the answer in its definition', () => {
    expect(findAnswerHints('denounced', "Past tense of 'denounce' - to publicly declare to be wrong or evil")).toEqual(['denounce']);
  });

  it('flags other forms of the same stem', () => {
    expect(findAnswerHints('denounce', 'He denounced them; denouncing is public')).toEqual(['denounced', 'denouncing']);
    expect(findAnswerHints('take', 'She takes it')).toEqual(['takes']);
  });

  it('misses an irregular form with a different stem', () => {
    expect(findAnswerHints('take', 'He took it')).toEqual([]);
  });

  it('ignores short answer words and placeholders like "something"', () => {
    expect(findAnswerHints('to take something for granted', 'to fail to appreciate something for its value')).toEqual([]);
    expect(findAnswerHints("to lose one's temper", "one's anger takes over; to lose control")).toEqual(['lose']);
  });

  it('compares case-insensitively and lists each word once', () => {
    expect(findAnswerHints('Denounced', 'DENOUNCE, Denounce!')).toEqual(['denounce']);
  });

  it('ignores punctuation and curly quotes around words', () => {
    expect(findAnswerHints('break the ice', '“Breaking” (the ice)… to start talking')).toEqual(['breaking']);
  });

  it('does not match a word that only shares a short prefix', () => {
    expect(findAnswerHints('denounced', 'to deny or denote')).toEqual([]);
  });

  it('returns nothing for an empty field or an empty answer', () => {
    expect(findAnswerHints('denounced', '')).toEqual([]);
    expect(findAnswerHints('denounced', undefined)).toEqual([]);
    expect(findAnswerHints('', 'denounced')).toEqual([]);
  });
});
