import { describe, it, expect, beforeEach, afterEach } from 'vitest';

// The answer field of writing and listening wired as in the app: Enter in it presses Check
describe('Answer field Enter (C36)', () => {
  const input = () => document.getElementById('reverseTranslationInput');
  const pressEnter = () => {
    const enter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    input().dispatchEvent(enter);
    return enter;
  };

  // The card schedules focus; it must not fire after the test environment is gone
  afterEach(() => require('../../js/exercises/exercise-screen.js').clearScreenTimeouts());

  beforeEach(() => {
    document.body.innerHTML = '<div id="learningContent"></div>';
    require('../../js/app-state.js');
    require('../../js/app-init.js');
    window.wireEventHandlers();
    const word = { id: 'w1', original: 'take something for granted', translation: 't', repetition: 2, easeFactor: 2.5, reviewHistory: [] };
    Object.assign(window.SV.AppState, { currentLearningWord: word, learningSession: [word], sessionTotal: 1, repeatedWords: new Set() });
    require('../../js/exercises/writing.js').showReverseTranslationCard();
  });

  it('checks the answer without starting a new line', () => {
    input().value = 'take something for granted';

    expect(pressEnter().defaultPrevented).toBe(true);

    expect(input().value).toBe('take something for granted');
    expect(input().disabled).toBe(true);
    expect(input().classList.contains('typing-input--success')).toBe(true);
    expect(document.querySelector('.difficulty-buttons')).toBeTruthy();
  });

  it('leaves Enter alone while a character is being composed', () => {
    const composing = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true });
    input().dispatchEvent(composing);

    expect(composing.defaultPrevented).toBe(false);
    expect(input().disabled).toBe(false);
  });
});
