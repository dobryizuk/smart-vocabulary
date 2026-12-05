import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JSDOM } from 'jsdom';

const { installViewportReset } = require('../../js/viewport-reset.js');

describe('Viewport reset', () => {
  let dom;
  let page;
  let onReset;
  const el = (id) => dom.window.document.getElementById(id);
  const leave = (field, to = null) => field.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true, relatedTarget: to }));
  const resizeViewport = (height) => {
    page.visualViewport.height = height;
    page.visualViewport.dispatchEvent(new dom.window.Event('resize'));
  };

  // A fresh page per test, scrolled the way iOS leaves it above the keyboard
  beforeEach(() => {
    dom = new JSDOM('<!doctype html><body><textarea id="answer"></textarea><input id="other"><button id="check">Check</button></body>');
    page = {
      document: dom.window.document,
      scrollY: 120,
      visualViewport: Object.assign(new dom.window.EventTarget(), { height: 664, offsetTop: 0 }),
      scrollTo: vi.fn(() => { page.scrollY = 0; })
    };
    onReset = vi.fn();
    installViewportReset(page, { onReset });
  });

  describe('when a text field loses focus', () => {
    it('scrolls the page back to the top at once and reports where it was', () => {
      leave(el('answer'));

      expect(page.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
      expect(page.scrollY).toBe(0);
      expect(onReset).toHaveBeenCalledWith({ from: 120, vv: 0 });
    });

    it('also resets a visual viewport left offset with the page at the top', () => {
      page.scrollY = 0;
      page.visualViewport.offsetTop = 71.4;
      leave(el('other'));

      expect(page.scrollTo).toHaveBeenCalledTimes(1);
      expect(onReset).toHaveBeenCalledWith({ from: 0, vv: 71 });
    });

    it('does nothing when the page is already at the top', () => {
      page.scrollY = 0;
      leave(el('answer'));

      expect(page.scrollTo).not.toHaveBeenCalled();
      expect(onReset).not.toHaveBeenCalled();
    });

    it('leaves the page alone while focus moves on to another field, the keyboard stays open', () => {
      leave(el('answer'), el('other'));

      expect(page.scrollTo).not.toHaveBeenCalled();
    });

    it('resets when focus moves to a disabled field, which closes the keyboard', () => {
      el('other').disabled = true;
      leave(el('answer'), el('other'));

      expect(page.scrollTo).toHaveBeenCalledTimes(1);
    });

    it('ignores a button losing focus', () => {
      leave(el('check'));

      expect(page.scrollTo).not.toHaveBeenCalled();
    });
  });

  describe('when the visual viewport resizes', () => {
    it('resets once it grows back, as when the keyboard closes', () => {
      resizeViewport(330);
      expect(page.scrollTo).not.toHaveBeenCalled();

      resizeViewport(664);
      expect(page.scrollTo).toHaveBeenCalledTimes(1);
      expect(onReset).toHaveBeenCalledWith({ from: 120, vv: 0 });
    });

    it('does nothing when it shrinks, as when the keyboard opens', () => {
      resizeViewport(330);

      expect(page.scrollTo).not.toHaveBeenCalled();
    });

    it('does nothing when it grows with the page already at the top', () => {
      page.scrollY = 0;
      resizeViewport(330);
      resizeViewport(664);

      expect(page.scrollTo).not.toHaveBeenCalled();
    });

    it('leaves the page alone while a field is still being typed into', () => {
      el('answer').focus();
      resizeViewport(330);
      resizeViewport(380);

      expect(page.scrollTo).not.toHaveBeenCalled();
    });

    it('resets when the focused field was disabled by Check', () => {
      el('answer').focus();
      resizeViewport(330);
      el('answer').disabled = true;
      resizeViewport(664);

      expect(page.scrollTo).toHaveBeenCalledTimes(1);
    });
  });

  it('works on a page without a visual viewport', () => {
    const plain = { document: dom.window.document, scrollY: 50, scrollTo: vi.fn() };
    installViewportReset(plain);
    leave(el('other'));

    expect(plain.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  });
});
