import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// The words of an ended session on its end screen, wired as in the app (C41)
describe('Words of the ended session', () => {
  const makeWord = (id, original) => ({
    id, original, translation: `t-${original}`, definition: `${original} meaning`, examples: [], synonyms: [],
    repetition: 0, easeFactor: 2.5, nextReview: null, reviewHistory: [],
    createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z'
  });

  const SV = () => window.SV;
  const current = () => SV().AppState.currentLearningWord;
  const sessionCards = () => [...document.querySelectorAll('[data-testid="word-group-session"] .word-card')];
  const sessionOriginals = () => sessionCards().map(card => card.querySelector('.word-card__original').firstChild.textContent.trim());

  let vocabulary;

  // Each word rated in recognition; the first one Hard, so it comes back once at the end and is passed with Next
  function finishSessionWithRepeat() {
    SV().LearningSession.forceStartLearning();
    const shown = [current().original];
    SV().LearningSession.markDifficulty('hard');
    shown.push(current().original);
    SV().LearningSession.markDifficulty('easy');
    expect(current().original).toBe(shown[0]);
    SV().LearningSession.showNextCard();
    return shown;
  }

  beforeEach(() => {
    document.body.innerHTML = '<div class="container"><div id="learningContent"></div><span id="wordCount"></span><div id="wordFilters"></div><div id="wordList"></div></div>';
    require('../../js/app-state.js');
    require('../../js/app-init.js');
    window.wireEventHandlers();
    vocabulary = [makeWord('a', 'apple'), makeWord('b', 'bread')];
    SV().DataManager = {
      get vocabulary() { return vocabulary; },
      set vocabulary(value) { vocabulary = value; },
      save: vi.fn(),
      deleteWord: vi.fn((id) => { vocabulary = vocabulary.filter(word => word.id !== id); })
    };
    SV().Today = { showSession: vi.fn(), showOverview: vi.fn() };
  });

  afterEach(() => {
    SV().LearningSession.stopLearningSession();
    document.querySelector('.confirm-overlay')?.remove();
  });

  it('lists each word once, in the order first shown, below the summary', () => {
    const shown = finishSessionWithRepeat();

    const content = document.getElementById('learningContent');
    expect(content.textContent).toContain('Session Complete!');
    expect(content.querySelector('.word-group__title').textContent).toBe('Words in this session');
    expect(sessionOriginals()).toEqual(shown);
  });

  it('keeps the ids for the end screen after the session state resets', () => {
    const shown = finishSessionWithRepeat();

    expect([...SV().AppState.sessionWordIds]).toEqual([]);
    expect(SV().AppState.endedSessionWordIds).toEqual(shown.map(original => vocabulary.find(word => word.original === original).id));
  });

  it('reads the words afresh from the vocabulary, so a change during the session shows', () => {
    SV().LearningSession.forceStartLearning();
    SV().LearningSession.markDifficulty('easy');
    vocabulary = vocabulary.map(word => ({ ...word, translation: `${word.translation} (edited)` }));
    SV().LearningSession.markDifficulty('easy');

    const translations = sessionCards().map(card => card.querySelector('.word-card__translation').textContent);
    expect(translations.sort()).toEqual(['t-apple (edited)', 't-bread (edited)']);
  });

  it('renders the Words tab card: status chip, edit, delete and speak', () => {
    finishSessionWithRepeat();
    const card = sessionCards()[0];

    expect(card.classList).toContain('word-card--compact');
    expect(card.querySelector('.status-badge')).toBeTruthy();
    expect([...card.querySelectorAll('[data-action]')].map(el => el.dataset.action))
      .toEqual(expect.arrayContaining(['edit-word', 'delete-word', 'speak-word', 'toggle-card']));
  });

  it('expands the tapped card even while the Words tab shows the same word', () => {
    finishSessionWithRepeat();
    const wordList = document.getElementById('wordList');
    wordList.innerHTML = require('../../js/word-list.js').renderGroups(vocabulary);
    const card = sessionCards()[0];

    card.querySelector('.word-card__toggle').click();

    expect(card.classList).toContain('word-card--expanded');
    expect(wordList.querySelector('.word-card--expanded')).toBeNull();
  });

  it('opens the word in the Add tab for editing, as from Words', () => {
    finishSessionWithRepeat();
    const editWord = vi.spyOn(SV().AppMain, 'editWord').mockImplementation(() => undefined);
    const card = sessionCards()[1];

    card.querySelector('[data-action="edit-word"]').click();

    expect(editWord).toHaveBeenCalledWith(card.id.replace('word-card-', ''));
    editWord.mockRestore();
  });

  it('removes a deleted word from the list after the confirmation, and keeps it on Cancel', () => {
    finishSessionWithRepeat();
    const [first, second] = sessionOriginals();
    const deleteButton = () => sessionCards()[0].querySelector('[data-action="delete-word"]');

    deleteButton().click();
    document.getElementById('cancelDelete').click();
    expect(sessionOriginals()).toEqual([first, second]);

    deleteButton().click();
    document.getElementById('confirmDelete').click();
    expect(SV().DataManager.deleteWord).toHaveBeenCalledTimes(1);
    expect(sessionOriginals()).toEqual([second]);
  });

  it('shows no section for a session without words', () => {
    SV().LearningSession.endLearningSession();

    expect(document.getElementById('learningContent').textContent).toContain('Session Complete!');
    expect(document.querySelector('[data-testid="word-group-session"]')).toBeNull();
  });
});
