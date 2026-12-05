import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock DOM environment
beforeEach(() => {
  global.window = global;
  global.DataManager = {
    vocabulary: []
  };
});

// Load spaced repetition module via CommonJS export
const SpacedRepetition = require('../../js/spaced-repetition.js');

describe('Spaced Repetition Algorithm', () => {
  describe('getPreviousInterval', () => {
    const history = (date) => [{ date, difficulty: 'easy' }];

    it('is 0 without nextReview or without history', () => {
      expect(SpacedRepetition.getPreviousInterval({})).toBe(0);
      expect(SpacedRepetition.getPreviousInterval({ nextReview: '2026-11-10T10:00:00.000Z', reviewHistory: [] })).toBe(0);
      expect(SpacedRepetition.getPreviousInterval({ reviewHistory: history('2026-11-01T10:00:00.000Z') })).toBe(0);
    });

    it('measures whole days from the last review to nextReview', () => {
      const word = {
        nextReview: '2026-11-10T10:00:00.000Z',
        reviewHistory: [...history('2026-10-01T10:00:00.000Z'), ...history('2026-11-04T10:00:00.000Z')]
      };
      expect(SpacedRepetition.getPreviousInterval(word)).toBe(6);
    });

    it('rounds across a DST-like gap that is not a multiple of 24h', () => {
      const shortDay = { nextReview: '2026-03-29T09:00:00.000Z', reviewHistory: history('2026-03-26T10:00:00.000Z') };
      const longDay = { nextReview: '2026-11-04T11:00:00.000Z', reviewHistory: history('2026-11-01T10:00:00.000Z') };
      expect(SpacedRepetition.getPreviousInterval(shortDay)).toBe(3);
      expect(SpacedRepetition.getPreviousInterval(longDay)).toBe(3);
    });

    it('never goes negative', () => {
      const word = { nextReview: '2026-11-01T10:00:00.000Z', reviewHistory: history('2026-11-05T10:00:00.000Z') };
      expect(SpacedRepetition.getPreviousInterval(word)).toBe(0);
    });
  });

  describe('calculateNextReview', () => {
    const DAY = 24 * 60 * 60 * 1000;

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00.000Z') });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    function newWord(easeFactor = 1.3) {
      return { easeFactor, repetition: 0, nextReview: null, reviewHistory: [] };
    }

    function answer(word, difficulty) {
      const review = SpacedRepetition.calculateNextReview(difficulty, word);
      word.reviewHistory.push({ date: new Date().toISOString(), difficulty });
      Object.assign(word, review);
      const days = SpacedRepetition.getPreviousInterval(word);
      vi.setSystemTime(Date.now() + days * DAY);
      return days;
    }

    function answerAll(word, ...difficulties) {
      return difficulties.map((difficulty) => answer(word, difficulty));
    }

    it('gives a new word 1 day for any answer', () => {
      for (const difficulty of ['hard', 'medium', 'easy', 'perfect']) {
        const word = newWord();
        expect(answer(word, difficulty)).toBe(1);
        expect(word.repetition).toBe(1);
      }
    });

    it('does not return an interval field', () => {
      expect(SpacedRepetition.calculateNextReview('easy', newWord())).not.toHaveProperty('interval');
    });

    it('schedules nextReview that many days ahead', () => {
      const word = newWord();
      const { nextReview } = SpacedRepetition.calculateNextReview('easy', word);
      expect(new Date(nextReview).getTime() - Date.now()).toBe(DAY);
    });

    it('grows intervals for easy answers in a row', () => {
      expect(answerAll(newWord(), ...Array(9).fill('easy')))
        .toEqual([1, 2, 3, 6, 12, 26, 61, 152, 180]);
    });

    it('resets to 1 day on hard and then recovers from the short interval', () => {
      const word = newWord();
      expect(answerAll(word, 'easy', 'easy', 'easy', 'hard', 'easy', 'easy', 'easy')).toEqual([1, 2, 3, 1, 2, 4, 8]);
    });

    it('never gets a word stuck at the minimum ease factor', () => {
      const word = { easeFactor: 1.3, repetition: 5, nextReview: '2026-06-02T12:00:00.000Z', reviewHistory: [{ date: '2026-06-01T12:00:00.000Z', difficulty: 'hard' }] };
      expect(answerAll(word, 'medium', 'medium', 'medium', 'medium')).toEqual([2, 3, 4, 5]);
    });

    it('caps the interval at 180 days', () => {
      const word = { easeFactor: 3.4, repetition: 9, nextReview: '2026-12-01T12:00:00.000Z', reviewHistory: [{ date: '2026-06-01T12:00:00.000Z', difficulty: 'perfect' }] };
      expect(answer(word, 'perfect')).toBe(180);
      expect(answer(word, 'perfect')).toBe(180);
    });

    it('treats a word with nextReview but empty history as new', () => {
      const word = { easeFactor: 2, repetition: 3, nextReview: '2026-07-01T12:00:00.000Z', reviewHistory: [] };
      expect(answer(word, 'perfect')).toBe(1);
      expect(word.repetition).toBe(4);
    });

    it('applies the multiplier per difficulty', () => {
      const wordAt10Days = (difficulty) => {
        const word = { easeFactor: 2, repetition: 4, nextReview: '2026-06-11T12:00:00.000Z', reviewHistory: [{ date: '2026-06-01T12:00:00.000Z', difficulty: 'easy' }] };
        return SpacedRepetition.calculateNextReview(difficulty, word);
      };
      const daysAhead = ({ nextReview }) => Math.round((new Date(nextReview) - Date.now()) / DAY);

      expect(daysAhead(wordAt10Days('medium'))).toBe(Math.round(10 * 2.05 * 0.9));
      expect(daysAhead(wordAt10Days('easy'))).toBe(Math.round(10 * 2.15));
      expect(daysAhead(wordAt10Days('perfect'))).toBe(Math.round(10 * 2.25 * 1.2));
      expect(daysAhead(wordAt10Days('hard'))).toBe(1);
    });

    it('adjusts the ease factor within 1.3 to 3.5', () => {
      const ease = (difficulty, easeFactor) => SpacedRepetition.calculateNextReview(difficulty, newWord(easeFactor)).easeFactor;

      expect(ease('hard', 2)).toBeCloseTo(1.85);
      expect(ease('medium', 2)).toBeCloseTo(2.05);
      expect(ease('easy', 2)).toBeCloseTo(2.15);
      expect(ease('perfect', 2)).toBeCloseTo(2.25);
      expect(ease('hard', 1.3)).toBe(1.3);
      expect(ease('perfect', 3.4)).toBe(3.5);
    });

    it('counts every answer in repetition', () => {
      const word = newWord();
      answerAll(word, 'hard', 'easy', 'medium');
      expect(word.repetition).toBe(3);
    });
  });

  describe('isDue', () => {
    const now = new Date('2026-11-10T10:00:00.000Z');

    it('treats a word without nextReview as due', () => {
      expect(SpacedRepetition.isDue({ nextReview: null }, now)).toBe(true);
      expect(SpacedRepetition.isDue({}, now)).toBe(true);
    });

    it('is due when nextReview is in the past or exactly now', () => {
      expect(SpacedRepetition.isDue({ nextReview: '2026-11-09T10:00:00.000Z' }, now)).toBe(true);
      expect(SpacedRepetition.isDue({ nextReview: now.toISOString() }, now)).toBe(true);
    });

    it('is not due when nextReview is in the future', () => {
      expect(SpacedRepetition.isDue({ nextReview: '2026-11-10T10:00:00.001Z' }, now)).toBe(false);
    });

    it('selects the same words as getWordsForReview', () => {
      const words = [
        { original: 'new', nextReview: null },
        { original: 'past', nextReview: '2020-01-01T00:00:00.000Z' },
        { original: 'future', nextReview: '2999-01-01T00:00:00.000Z' }
      ];
      const sr = require('../../js/spaced-repetition.js').createSpacedRepetition({ getVocabulary: () => words });

      expect(sr.getWordsForReview().map(w => w.original)).toEqual(['new', 'past']);
    });
  });

  describe('getRecentScore', () => {
    const answered = (...difficulties) => ({ reviewHistory: difficulties.map(difficulty => ({ difficulty })) });

    it('is null without answers', () => {
      expect(SpacedRepetition.getRecentScore({})).toBeNull();
      expect(SpacedRepetition.getRecentScore(answered())).toBeNull();
    });

    it('is the mean of the last five answers', () => {
      expect(SpacedRepetition.getRecentScore(answered('easy', 'hard'))).toBe(0.5);
      expect(SpacedRepetition.getRecentScore(answered('hard', 'hard', 'easy', 'perfect', 'medium', 'hard', 'easy'))).toBe(0.7);
    });
  });

  describe('getWordStatus', () => {
    // Answers as [difficulty, exerciseType]; a bare difficulty is a legacy answer without an exercise type
    const answered = (...answers) => ({
      reviewHistory: answers.map(answer => Array.isArray(answer) ? { difficulty: answer[0], exerciseType: answer[1] } : { difficulty: answer })
    });
    const key = (word) => SpacedRepetition.getWordStatus(word).key;
    const [writing] = SpacedRepetition.EXERCISE_STAGES.slice(-1);

    it('treats writing as the top exercise stage', () => {
      expect(writing).toBe('reverse');
    });

    it('is new without any answers', () => {
      expect(SpacedRepetition.getWordStatus(answered())).toEqual({ key: 'new', label: 'New' });
      expect(key({})).toBe('new');
    });

    it('is mastered after OK or Easy in writing', () => {
      expect(SpacedRepetition.getWordStatus(answered(['easy', writing]))).toEqual({ key: 'mastered', label: 'Mastered' });
      expect(key(answered(['perfect', writing]))).toBe('mastered');
    });

    it('is mastered after OK in writing even with a low recent score', () => {
      expect(key(answered(['hard', 'regular'], ['hard', 'build'], ['hard', 'listen'], ['hard', writing], ['easy', writing]))).toBe('mastered');
    });

    it('is not mastered after Easy in recognition, build or listen', () => {
      ['regular', 'build', 'listen'].forEach(exerciseType => {
        expect(key(answered(['perfect', exerciseType]))).toBe('learning');
        expect(key(answered(['easy', writing], ['perfect', exerciseType]))).toBe('learning');
      });
    });

    it('is not mastered after Medium in writing', () => {
      expect(key(answered(['easy', 'listen'], ['medium', writing]))).toBe('learning');
    });

    it('goes from mastered to learning after a Hard in writing', () => {
      const word = answered(['easy', 'regular'], ['easy', 'build'], ['easy', 'listen'], ['easy', writing]);
      expect(key(word)).toBe('mastered');

      word.reviewHistory.push({ difficulty: 'hard', exerciseType: writing });

      expect(key(word)).toBe('learning');
    });

    it('is difficult while the last five answers score below 0.5', () => {
      expect(key(answered(['hard', 'regular']))).toBe('difficult');
      expect(key(answered(['easy', 'build'], ['easy', 'build'], ['hard', 'listen'], ['hard', 'build'], ['hard', writing]))).toBe('difficult');
      expect(key(answered(['medium', 'regular'], ['medium', 'regular'], ['hard', 'regular'], ['hard', 'regular']))).toBe('difficult');
    });

    it('is learning at a score of 0.5 and counts only the last five answers', () => {
      expect(key(answered(['hard', 'regular'], ['easy', 'regular']))).toBe('learning');
      expect(key(answered(['easy', 'build'], ['easy', 'build'], ['easy', 'build'], ['easy', 'build'], ['hard', 'build'], ['hard', 'build'], ['hard', 'build'], ['hard', 'build'], ['hard', 'build']))).toBe('difficult');
      expect(key(answered(['hard', 'build'], ['hard', 'build'], ['hard', 'build'], ['easy', 'build'], ['easy', 'build'], ['easy', 'build'], ['easy', 'build'], ['easy', 'build']))).toBe('learning');
    });

    it('reads legacy answers without an exercise type as recognition: never mastered, scored as before', () => {
      expect(key(answered('easy', 'perfect', 'easy'))).toBe('learning');
      expect(key(answered('hard', 'medium'))).toBe('difficult');
      expect(key(answered('easy', 'hard'))).toBe('learning');
      expect(key(answered('hard', ['easy', writing]))).toBe('mastered');
    });

    it('counts an unknown rating as 0 and never as passed', () => {
      expect(key(answered(['bogus', writing]))).toBe('difficult');
    });
  });

  describe('stageOf', () => {
    const stage = (...answers) => SpacedRepetition.stageOf({ reviewHistory: answers.map(([difficulty, exerciseType]) => ({ difficulty, exerciseType })) });

    it('starts with recognition without answers', () => {
      expect(SpacedRepetition.stageOf({})).toBe('regular');
      expect(stage()).toBe('regular');
    });

    it('moves up on OK and Easy, down on Hard and stays on Medium, after the last answer only', () => {
      expect(stage(['easy', 'regular'])).toBe('build');
      expect(stage(['perfect', 'build'])).toBe('listen');
      expect(stage(['hard', 'reverse'])).toBe('listen');
      expect(stage(['medium', 'listen'])).toBe('listen');
      expect(stage(['easy', 'listen'], ['hard', 'build'])).toBe('regular');
    });

    it('stays within the first and the last stage', () => {
      expect(stage(['hard', 'regular'])).toBe('regular');
      expect(stage(['easy', 'reverse'])).toBe('reverse');
    });

    it('takes an answer without a known exercise type as recognition', () => {
      expect(stage(['easy', undefined])).toBe('build');
      expect(stage(['medium', 'mystery'])).toBe('regular');
    });

    it('gives the listening stage itself, with no voice clip around', () => {
      expect(stage(['easy', 'build'])).toBe('listen');
    });

    it('has an on-screen label for every stage, in stage order', () => {
      expect(SpacedRepetition.EXERCISE_STAGES.map(name => SpacedRepetition.STAGE_LABELS[name])).toEqual(['Recognize', 'Build', 'Listen', 'Write']);
    });
  });
});
