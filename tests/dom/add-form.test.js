import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const aiRegen = (field) => `<button type="button" data-action="regenerate-field" data-arg="${field}" data-testid="ai-regen-${field}" disabled></button>`;

function mountApp() {
  document.body.innerHTML = `
    <div class="container">
      <div class="tab-content active" id="add-tab">
        <div class="field-with-action">
          <input type="text" id="originalWord" data-testid="original-word-input">
          <button type="button" data-action="clear-form" data-testid="clear-form-btn" hidden></button>
        </div>
        <div id="formButtons"></div>
        <p data-testid="ai-fill-note" hidden></p>
        ${aiRegen('phonetic')}
        <div class="field-with-action">
          <input type="text" id="wordPhonetic">
          <button type="button" data-action="speak-original-word" data-testid="speak-original-btn" hidden></button>
        </div>
        ${aiRegen('definition')}
        <textarea id="wordDefinition"></textarea>
        <p id="wordDefinitionHint" hidden></p>
        ${aiRegen('translation')}
        <input type="text" id="translation">
        <p id="translationHint" hidden></p>
        ${aiRegen('synonyms')}
        <input type="text" id="wordSynonyms">
        ${aiRegen('examples')}
        <textarea id="wordExamples"></textarea>
        <div id="saveButtons"></div>
      </div>
      <div class="tab-content" id="list-tab">
        <span id="wordCount"></span>
        <div id="wordFilters"></div>
        <div id="wordList"></div>
      </div>
    </div>
    <button class="tab-btn active" data-testid="add-tab-btn"></button>
    <button class="tab-btn" data-testid="list-tab-btn"></button>`;
}

const savedWord = (id, createdAt) => ({
  id,
  original: id,
  translation: `${id}-tr`,
  createdAt,
  updatedAt: createdAt,
  nextReview: null,
  reviewHistory: []
});

const fields = {
  originalWord: 'beautiful',
  wordPhonetic: '/ˈbjuːtɪfʊl/',
  wordDefinition: 'Pleasing to look at',
  translation: 'красивый',
  wordSynonyms: 'lovely',
  wordExamples: 'A beautiful day'
};

const fillFields = (values) => {
  Object.entries(values).forEach(([id, value]) => {
    const field = document.getElementById(id);
    field.value = value;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};

const byTestId = (testId) => document.querySelector(`[data-testid="${testId}"]`);
const rowOrder = () => [...document.querySelectorAll('#wordList .word-card__original')].map(row => row.firstChild.textContent.trim());

// Fill and AI: the dictionary lookup and the AI request each wait until the test settles them
const AI_FIELDS = ['translation', 'definition', 'examples', 'synonyms', 'phonetic'];
const CLEAN_WORD = {
  originalWord: 'lantern',
  wordPhonetic: '/ˈlæntən/',
  wordDefinition: 'A light in a case with a handle',
  translation: 'фонарь',
  wordSynonyms: 'lamp',
  wordExamples: 'She lit it.'
};
let syncState;
let lookup;
let aiReply;
let testDay = 0;
const rememberLookup = (resolve, reject) => {
  lookup = { resolve, reject };
};
const rememberReply = (resolve) => {
  aiReply = resolve;
};

// Signed out to begin with; each test runs on a UTC day of its own, so an AI limit reached in one is gone in the next
function stubFillServices() {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2030, 0, 1 + testDay++, 10) });
  syncState = 'signed-out';
  window.SV.Sync = { getStatus: () => ({ state: syncState }), getAccessToken: vi.fn(async () => (syncState === 'signed-out' ? null : 'user-jwt')) };
  window.SV.DictionaryService = { lookupWithTranslation: vi.fn(() => new Promise(rememberLookup)) };
  vi.stubGlobal('fetch', vi.fn(() => new Promise(rememberReply)));
  window.SV.AppMain.updateAiControls();
}

function restoreFillServices() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

const signIn = (state = 'synced') => {
  syncState = state;
  window.SV.AppMain.updateAiControls();
};
const replyAi = (status, body) => aiReply({ ok: status < 400, status, json: async () => body });
const sentFields = () => JSON.parse(fetch.mock.calls[0][1].body).fields;
const value = (id) => document.getElementById(id).value;
const message = () => document.querySelector('.app-message')?.textContent;
const fillButton = () => byTestId('fill-btn');
const regen = (field) => byTestId(`ai-regen-${field}`);
const regenButtons = () => [...document.querySelectorAll('[data-action="regenerate-field"]')];
const aiNote = () => byTestId('ai-fill-note');
const isIdle = (button) => button.getAttribute('aria-busy') !== 'true';

describe('Add form', () => {
  beforeEach(() => {
    mountApp();
    global.window = global;
    require('../../js/app-state.js');
    require('../../js/ui-components.js');
    require('../../js/app-main.js');
    require('../../js/app-init.js');
    window.initializeComponents();
    window.wireEventHandlers();
    window.SV.AppState.editingWordId = null;
    window.SV.AppState.wordListFilter = 'difficult';
    window.SV.DataManager = {
      vocabulary: [
        savedWord('older', '2026-01-01T00:00:00.000Z'),
        savedWord('oldest', '2025-06-01T00:00:00.000Z')
      ],
      save: vi.fn(() => true)
    };
    window.SV.SpeechManager = { speakWord: vi.fn() };
  });

  describe('clear button', () => {
    it('shows while any field has content and hides when all are empty', () => {
      const clearButton = byTestId('clear-form-btn');
      expect(clearButton.hidden).toBe(true);

      fillFields({ wordExamples: 'only an example' });
      expect(clearButton.hidden).toBe(false);

      fillFields({ wordExamples: '' });
      expect(clearButton.hidden).toBe(true);
    });

    it('empties every field, hides itself, leaves edit mode and focuses the word field', () => {
      fillFields(fields);
      window.SV.AppState.editingWordId = 'older';

      byTestId('clear-form-btn').click();

      Object.keys(fields).forEach(id => expect(document.getElementById(id).value).toBe(''));
      expect(byTestId('clear-form-btn').hidden).toBe(true);
      expect(byTestId('speak-original-btn').hidden).toBe(true);
      expect(window.SV.AppState.editingWordId).toBe(null);
      expect(document.activeElement).toBe(document.getElementById('originalWord'));
    });

    it('leaves only the Save button below the fields', () => {
      expect(document.querySelectorAll('#saveButtons button')).toHaveLength(1);
      expect(byTestId('toggle-fields-btn')).toBeNull();
    });
  });

  describe('phonetic speaker', () => {
    it('is hidden while the word field is empty, whatever the other fields hold', () => {
      fillFields({ wordPhonetic: '/x/' });
      expect(byTestId('speak-original-btn').hidden).toBe(true);

      fillFields({ originalWord: 'beautiful' });
      expect(byTestId('speak-original-btn').hidden).toBe(false);
    });

    it('pronounces the word of the word field, the speaker button showing the wait', () => {
      fillFields({ originalWord: ' break the ice ' });

      byTestId('speak-original-btn').click();

      expect(window.SV.SpeechManager.speakWord).toHaveBeenCalledWith('break the ice', byTestId('speak-original-btn'));
    });
  });

  describe('Save', () => {
    it('clears the form and opens Words on All with the new word first and highlighted', () => {
      fillFields(fields);

      byTestId('save-word-btn').click();

      Object.keys(fields).forEach(id => expect(document.getElementById(id).value).toBe(''));
      expect(document.querySelector('.app-message').textContent).toContain('Word added successfully');
      expect(document.getElementById('list-tab').classList.contains('active')).toBe(true);
      expect(document.getElementById('add-tab').classList.contains('active')).toBe(false);
      expect(window.SV.AppState.wordListFilter).toBe('all');
      expect(document.querySelector('[data-testid="word-group-due"]')).toBeTruthy();
      expect(rowOrder()).toEqual(['beautiful', 'older', 'oldest']);

      const highlighted = document.querySelectorAll('.word-card--new');
      expect(highlighted).toHaveLength(1);
      expect(highlighted[0].textContent).toContain('beautiful');
    });

    it('scrolls Words to the top', () => {
      document.getElementById('list-tab').scrollTop = 300;
      fillFields(fields);

      byTestId('save-word-btn').click();

      expect(document.getElementById('list-tab').scrollTop).toBe(0);
    });

    it('drops the highlight once its animation ends', () => {
      fillFields(fields);
      byTestId('save-word-btn').click();
      const card = document.querySelector('.word-card--new');

      card.dispatchEvent(new window.Event('animationend'));

      expect(card.classList.contains('word-card--new')).toBe(false);
    });

    it('stays on Add and keeps the form for a duplicate', () => {
      fillFields({ ...fields, originalWord: 'Older' });

      byTestId('save-word-btn').click();

      expect(document.querySelector('.app-message').textContent).toContain('already exists');
      expect(document.getElementById('add-tab').classList.contains('active')).toBe(true);
      expect(document.getElementById('originalWord').value).toBe('Older');
      expect(window.SV.DataManager.vocabulary).toHaveLength(2);
    });

    it('stays on Add, keeps the form and forgets the word when saving fails', () => {
      window.SV.DataManager.save = vi.fn(() => false);
      fillFields(fields);

      byTestId('save-word-btn').click();

      expect(document.getElementById('add-tab').classList.contains('active')).toBe(true);
      expect(document.getElementById('originalWord').value).toBe('beautiful');
      expect(document.querySelector('.app-message')?.textContent ?? '').not.toContain('Word added successfully');
      expect(window.SV.DataManager.vocabulary).toHaveLength(2);
    });
  });

  describe('answer hint', () => {
    const definitionHint = () => document.getElementById('wordDefinitionHint');
    const isFlagged = (id) => document.getElementById(id).classList.contains('form-control--warn');

    it('flags a definition that gives the answer away and clears once it does not', () => {
      fillFields({ originalWord: 'denounced', wordDefinition: "Past tense of 'denounce'" });

      expect(isFlagged('wordDefinition')).toBe(true);
      expect(definitionHint().hidden).toBe(false);
      expect(definitionHint().textContent).toBe('Gives away the answer: denounce');

      fillFields({ wordDefinition: 'To publicly declare to be wrong' });

      expect(isFlagged('wordDefinition')).toBe(false);
      expect(definitionHint().hidden).toBe(true);
      expect(definitionHint().textContent).toBe('');
    });

    it('flags the translation but never the examples or synonyms', () => {
      fillFields({ originalWord: 'lantern', translation: 'lantern фонарь', wordExamples: 'A lantern', wordSynonyms: 'lanterns' });

      expect(isFlagged('translation')).toBe(true);
      expect(document.getElementById('translationHint').textContent).toBe('Gives away the answer: lantern');
      expect(isFlagged('wordDefinition')).toBe(false);
    });

    it('clears when the original word changes or is emptied', () => {
      fillFields({ originalWord: 'denounced', wordDefinition: 'denounce' });
      fillFields({ originalWord: 'accuse' });
      expect(isFlagged('wordDefinition')).toBe(false);

      fillFields({ originalWord: 'denounced' });
      expect(isFlagged('wordDefinition')).toBe(true);
      fillFields({ originalWord: '' });
      expect(definitionHint().hidden).toBe(true);
    });

    it('shows for a word opened for editing', () => {
      window.SV.DataManager.vocabulary.push({ ...savedWord('denounced', '2026-02-01T00:00:00.000Z'), definition: 'Past tense of denounce' });

      window.SV.AppMain.editWord('denounced');

      expect(isFlagged('wordDefinition')).toBe(true);
    });

    it('does not block Save, and the saved form is cleared of the flag', () => {
      fillFields({ ...fields, originalWord: 'denounced', wordDefinition: 'Past tense of denounce' });

      byTestId('save-word-btn').click();

      expect(window.SV.DataManager.vocabulary.map(word => word.original)).toContain('denounced');
      expect(isFlagged('wordDefinition')).toBe(false);
      expect(definitionHint().hidden).toBe(true);
    });
  });

  describe('Fill', () => {
    beforeEach(stubFillServices);
    afterEach(restoreFillServices);

    it('reads Fill while a field is empty or flagged, and Improve once every field is filled and clean', () => {
      expect(fillButton().textContent).toBe('Fill');
      expect(fillButton().querySelector('svg')).toBeTruthy();

      fillFields(CLEAN_WORD);
      expect(fillButton().textContent).toBe('Improve');

      fillFields({ wordDefinition: 'A lantern lamp' });
      expect(fillButton().textContent).toBe('Fill');

      fillFields({ wordDefinition: CLEAN_WORD.wordDefinition, wordSynonyms: ' ' });
      expect(fillButton().textContent).toBe('Fill');
    });

    it('asks for a word first and looks nothing up', () => {
      fillButton().click();

      expect(window.SV.DictionaryService.lookupWithTranslation).not.toHaveBeenCalled();
      expect(message()).toContain('enter the Original word');
    });

    it('shows a spinner, blocks a second fill and locks the form while the lookup runs', async () => {
      fillFields({ originalWord: 'beautiful' });

      fillButton().click();
      fillButton().click();

      expect(window.SV.DictionaryService.lookupWithTranslation).toHaveBeenCalledTimes(1);
      expect(fillButton().disabled).toBe(true);
      expect(fillButton().textContent).toBe('Filling…');
      expect(fillButton().querySelector('.spinner')).toBeTruthy();
      Object.keys(fields).forEach(id => expect(document.getElementById(id).readOnly).toBe(true));
      expect(byTestId('save-word-btn').disabled).toBe(true);
      expect(byTestId('clear-form-btn').disabled).toBe(true);

      lookup.resolve({ translation: 'красивый', definition: '', phonetic: '', synonyms: [], examples: [] });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(fillButton().disabled).toBe(false);
      expect(fillButton().textContent).toBe('Fill');
      expect(fillButton().querySelector('.spinner')).toBeNull();
      expect(document.getElementById('originalWord').readOnly).toBe(false);
      expect(byTestId('save-word-btn').disabled).toBe(false);
    });

    it('signed out: the dictionary fills only the empty fields and no AI call is made', async () => {
      fillFields({ originalWord: 'beautiful', translation: 'мой перевод', wordSynonyms: 'fine' });

      fillButton().click();
      lookup.resolve({ translation: 'красивый', definition: 'Pleasing', phonetic: '/b/', synonyms: ['lovely', 'pretty'], examples: ['A beautiful day', { text: 'Beautiful music' }] });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(window.SV.DictionaryService.lookupWithTranslation).toHaveBeenCalledWith('beautiful');
      expect(value('translation')).toBe('мой перевод');
      expect(value('wordSynonyms')).toBe('fine');
      expect(value('wordDefinition')).toBe('Pleasing');
      expect(value('wordPhonetic')).toBe('/b/');
      expect(value('wordExamples')).toBe('A beautiful day\nBeautiful music');
      expect(fetch).not.toHaveBeenCalled();
      expect(message()).toBe('Fields filled. Review and Save.');
      expect(byTestId('speak-original-btn').hidden).toBe(false);
    });

    it('flags a looked-up definition that gives the answer away', async () => {
      fillFields({ originalWord: 'beautiful' });

      fillButton().click();
      lookup.resolve({ translation: 'красивый', definition: 'Full of beauty; beautifully made', phonetic: '', synonyms: [], examples: [] });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(document.getElementById('wordDefinition').classList.contains('form-control--warn')).toBe(true);
      expect(document.getElementById('wordDefinitionHint').textContent).toBe('Gives away the answer: beautifully');
    });

    it('restores the button and the fields and shows the error when the lookup fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      fillFields({ originalWord: 'beautiful', translation: 'красивый' });

      fillButton().click();
      lookup.reject(new Error('offline'));
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(fillButton().textContent).toBe('Fill');
      expect(document.getElementById('translation').readOnly).toBe(false);
      expect(value('originalWord')).toBe('beautiful');
      expect(value('translation')).toBe('красивый');
      expect(message()).toBe('Dictionary lookup failed: offline');
    });

    it('signed in: after the dictionary, one AI request fills the fields still empty or flagged', async () => {
      signIn();
      fillFields({ originalWord: 'lantern', translation: 'фонарь' });

      fillButton().click();
      lookup.resolve({ translation: 'фонарик', definition: 'A lantern is a lamp', phonetic: '/ˈlæntən/', synonyms: [], examples: [] });
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

      expect(sentFields()).toEqual(['definition', 'examples', 'synonyms']);
      expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer user-jwt');
      expect(fillButton().textContent).toBe('Filling…');
      expect(fillButton().disabled).toBe(true);
      regenButtons().forEach(button => expect(button.disabled).toBe(true));
      expect(value('translation')).toBe('фонарь');
      expect(value('wordPhonetic')).toBe('/ˈlæntən/');

      replyAi(200, {
        definition: 'A light you can carry',
        examples: ['She lit it.', 'It swung in the wind.'],
        synonyms: ['lamp'],
        translation: 'НЕ ТО',
        phonetic: '/wrong/',
        remaining: 5
      });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(value('wordDefinition')).toBe('A light you can carry');
      expect(value('wordExamples')).toBe('She lit it.\nIt swung in the wind.');
      expect(value('wordSynonyms')).toBe('lamp');
      expect(value('translation')).toBe('фонарь');
      expect(value('wordPhonetic')).toBe('/ˈlæntən/');
      expect(document.getElementById('wordDefinition').classList.contains('form-control--warn')).toBe(false);
      expect(fillButton().textContent).toBe('Improve');
      expect(fillButton().disabled).toBe(false);
      expect(message()).toBe('Fields filled. Review and Save.');
    });

    it('signed in: a failed AI call keeps what the dictionary filled and shows the error', async () => {
      signIn();
      fillFields({ originalWord: 'lantern' });

      fillButton().click();
      lookup.resolve({ translation: 'фонарь', definition: 'A case with a light', phonetic: '', synonyms: [], examples: [] });
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      expect(sentFields()).toEqual(['examples', 'synonyms', 'phonetic']);
      replyAi(502, { error: 'AI gave an unusable answer' });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(value('translation')).toBe('фонарь');
      expect(value('wordDefinition')).toBe('A case with a light');
      expect(value('wordExamples')).toBe('');
      expect(message()).toBe('AI fill failed: AI gave an unusable answer');
      expect(document.querySelector('.app-message').classList.contains('app-message--error')).toBe(true);
      expect(fillButton().disabled).toBe(false);
    });

    it('signed in: when the lookup fails, AI still fills every empty field', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      signIn();
      fillFields({ originalWord: 'lantern', wordSynonyms: 'lamp' });

      fillButton().click();
      lookup.reject(new Error('offline'));
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

      expect(sentFields()).toEqual(['translation', 'definition', 'examples', 'phonetic']);
      replyAi(200, { translation: 'фонарь', definition: 'A light', examples: ['She lit it.'], phonetic: '/x/', remaining: 4 });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));
      expect(value('translation')).toBe('фонарь');
      expect(message()).toBe('Fields filled. Review and Save.');
    });

    it('signed in: makes no AI call when the dictionary leaves nothing to fill', async () => {
      signIn();
      fillFields({ originalWord: 'lantern' });

      fillButton().click();
      lookup.resolve({ translation: 'фонарь', definition: 'A light in a case', phonetic: '/x/', synonyms: ['lamp'], examples: ['She lit it.'] });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(fetch).not.toHaveBeenCalled();
      expect(fillButton().textContent).toBe('Improve');
    });
  });

  describe('Improve', () => {
    beforeEach(stubFillServices);
    afterEach(restoreFillServices);

    const openForEditing = () => {
      window.SV.DataManager.vocabulary.push({
        ...savedWord('lantern', '2026-02-01T00:00:00.000Z'),
        translation: 'фонарь', definition: 'A light in a case', phonetic: '/ˈlæntən/', synonyms: ['lamp'], examples: ['She lit it.']
      });
      window.SV.AppMain.editWord('lantern');
    };

    it('asks AI for all 5 fields of a word opened for editing and replaces them, storing nothing until Save', async () => {
      signIn();
      openForEditing();
      expect(fillButton().textContent).toBe('Improve');
      expect(fillButton().disabled).toBe(false);

      fillButton().click();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

      expect(sentFields()).toEqual(AI_FIELDS);
      expect(window.SV.DictionaryService.lookupWithTranslation).not.toHaveBeenCalled();
      expect(fillButton().textContent).toBe('Improving…');

      replyAi(200, {
        translation: 'фонарь, светильник', definition: 'A lamp you carry', examples: ['Bring a lantern.', 'It glows.'],
        synonyms: ['lamp', 'light'], phonetic: '/ˈlæntərn/', remaining: 10
      });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(value('translation')).toBe('фонарь, светильник');
      expect(value('wordDefinition')).toBe('A lamp you carry');
      expect(value('wordExamples')).toBe('Bring a lantern.\nIt glows.');
      expect(value('wordSynonyms')).toBe('lamp, light');
      expect(value('wordPhonetic')).toBe('/ˈlæntərn/');
      expect(message()).toBe('AI suggestions inserted. Review and Save.');
      expect(window.SV.DataManager.save).not.toHaveBeenCalled();
      expect(window.SV.DataManager.vocabulary.find(word => word.id === 'lantern').definition).toBe('A light in a case');

      byTestId('save-word-btn').click();

      expect(window.SV.DataManager.vocabulary.find(word => word.id === 'lantern')).toMatchObject({
        definition: 'A lamp you carry', synonyms: ['lamp', 'light'], examples: ['Bring a lantern.', 'It glows.']
      });
    });

    it('is disabled with the sign-in note while signed out', () => {
      openForEditing();

      expect(fillButton().textContent).toBe('Improve');
      expect(fillButton().disabled).toBe(true);
      expect(aiNote().hidden).toBe(false);
      expect(aiNote().textContent).toBe('AI needs Cloud backup sign-in');
    });
  });

  describe('field ✦ buttons', () => {
    beforeEach(stubFillServices);
    afterEach(restoreFillServices);

    it('are disabled with the sign-in note while signed out, and enabled once signed in, even while a sync fails', () => {
      expect(regenButtons()).toHaveLength(5);
      regenButtons().forEach(button => expect(button.disabled).toBe(true));
      expect(aiNote().textContent).toBe('AI needs Cloud backup sign-in');

      signIn('error');

      regenButtons().forEach(button => expect(button.disabled).toBe(false));
      expect(aiNote().hidden).toBe(true);
      expect(fillButton().disabled).toBe(false);

      signIn('signed-out');
      expect(regen('definition').disabled).toBe(true);
    });

    it('regenerate just their field with one request and their own spinner', async () => {
      signIn();
      fillFields(CLEAN_WORD);

      regen('definition').click();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

      expect(sentFields()).toEqual(['definition']);
      expect(regen('definition').getAttribute('aria-busy')).toBe('true');
      expect(regen('definition').querySelector('.spinner')).toBeTruthy();
      regenButtons().forEach(button => expect(button.disabled).toBe(true));
      expect(fillButton().disabled).toBe(true);
      expect(fillButton().querySelector('.spinner')).toBeNull();
      expect(document.getElementById('wordDefinition').readOnly).toBe(true);

      replyAi(200, { definition: 'A lamp with a handle', translation: 'НЕ ТО', remaining: 3 });
      await vi.waitFor(() => expect(isIdle(regen('definition'))).toBe(true));

      expect(value('wordDefinition')).toBe('A lamp with a handle');
      Object.entries(CLEAN_WORD)
        .filter(([id]) => id !== 'wordDefinition')
        .forEach(([id, text]) => expect(value(id)).toBe(text));
      expect(regen('definition').querySelector('.spinner')).toBeNull();
      regenButtons().forEach(button => expect(button.disabled).toBe(false));
      expect(window.SV.DictionaryService.lookupWithTranslation).not.toHaveBeenCalled();
      expect(message()).toBe('AI suggestions inserted. Review and Save.');
    });

    it('ask for a word first', () => {
      signIn();
      regen('examples').click();

      expect(fetch).not.toHaveBeenCalled();
      expect(message()).toContain('enter the Original word');
    });

    it('make no call when the session has ended since they were enabled', async () => {
      signIn();
      window.SV.Sync.getAccessToken.mockResolvedValue(null);
      fillFields({ originalWord: 'lantern' });

      regen('translation').click();
      await vi.waitFor(() => expect(message()).toBe('AI fill failed: AI needs Cloud backup sign-in'));

      expect(fetch).not.toHaveBeenCalled();
      expect(value('translation')).toBe('');
    });
  });

  describe('AI limit', () => {
    beforeEach(stubFillServices);
    afterEach(restoreFillServices);

    const reachLimitWith429 = async () => {
      signIn();
      fillFields(CLEAN_WORD);
      regen('examples').click();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      replyAi(429, { error: 'AI limit for today is reached' });
      await vi.waitFor(() => expect(isIdle(regen('examples'))).toBe(true));
    };

    it('a 429 turns AI off for the rest of the day with a note, and Fill then uses the dictionary only', async () => {
      await reachLimitWith429();

      expect(value('wordExamples')).toBe(CLEAN_WORD.wordExamples);
      expect(message()).toBe('AI fill failed: AI limit for today is reached');
      expect(aiNote().hidden).toBe(false);
      expect(aiNote().textContent).toBe('AI limit for today is reached');
      regenButtons().forEach(button => expect(button.disabled).toBe(true));
      expect(fillButton().textContent).toBe('Improve');
      expect(fillButton().disabled).toBe(true);

      fillFields({ wordExamples: '' });
      expect(fillButton().disabled).toBe(false);
      fillButton().click();
      lookup.resolve({ translation: '', definition: '', phonetic: '', synonyms: [], examples: ['Light the lantern.'] });
      await vi.waitFor(() => expect(isIdle(fillButton())).toBe(true));

      expect(value('wordExamples')).toBe('Light the lantern.');
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('remaining 0 turns AI off without another call', async () => {
      signIn();
      fillFields(CLEAN_WORD);

      regen('translation').click();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      replyAi(200, { translation: 'фонарик', remaining: 0 });
      await vi.waitFor(() => expect(isIdle(regen('translation'))).toBe(true));

      expect(value('translation')).toBe('фонарик');
      expect(aiNote().textContent).toBe('AI limit for today is reached');
      regenButtons().forEach(button => expect(button.disabled).toBe(true));
      expect(fillButton().disabled).toBe(true);
    });

    it('keeps AI on while requests are left', async () => {
      signIn();
      fillFields(CLEAN_WORD);

      regen('synonyms').click();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      replyAi(200, { synonyms: ['lamp', 'light'], remaining: 1 });
      await vi.waitFor(() => expect(isIdle(regen('synonyms'))).toBe(true));

      expect(aiNote().hidden).toBe(true);
      regenButtons().forEach(button => expect(button.disabled).toBe(false));
    });

    it('turns AI back on the next UTC day', async () => {
      await reachLimitWith429();

      vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
      fillFields({ wordSynonyms: 'lamp, light' });

      expect(aiNote().hidden).toBe(true);
      regenButtons().forEach(button => expect(button.disabled).toBe(false));
    });
  });
});
