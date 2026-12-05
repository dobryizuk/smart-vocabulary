import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { createDiagnostics } = require('../../js/diagnostics.js');

describe('Diagnostics', () => {
  let diagnostics;
  const last = () => diagnostics.entries.at(-1);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T10:00:00.000Z'));
    diagnostics = createDiagnostics();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('ring buffer', () => {
    it('keeps only the newest entries once it is full', () => {
      const small = createDiagnostics({ maxEntries: 3 });
      ['a', 'b', 'c', 'd', 'e'].forEach(tab => small.record('tab', { tab }));

      expect(small.entries.map(entry => entry.details.tab)).toEqual(['c', 'd', 'e']);
    });

    it('holds 200 entries by default', () => {
      for (let i = 0; i < 250; i++) diagnostics.record('tab', { tab: String(i) });

      expect(diagnostics.entries).toHaveLength(200);
      expect(diagnostics.entries[0].details.tab).toBe('50');
    });

    it('writes nothing to storage', () => {
      diagnostics.record('tab', { tab: 'today' });

      expect(localStorage.setItem).not.toHaveBeenCalled();
    });

    it('prints one line per entry with its time, type and details', () => {
      diagnostics.record('action', { action: 'start-learning', handled: true, ms: 3 });

      expect(diagnostics.toText()).toBe('2026-11-29T10:00:00.000Z [action] action=start-learning handled=true ms=3');
    });
  });

  describe('pointerdown', () => {
    beforeEach(() => {
      document.body.innerHTML = `
        <section class="review-card">
          <button type="button" class="review-card__start" data-action="start-learning" data-testid="start-session-btn"><svg class="icon"><path></path></svg></button>
        </section>
        <div class="confirm-overlay" id="overlay"></div>`;
      diagnostics.install(window);
    });

    const tap = (el) => el.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 12.4, clientY: 30.6 }));

    it('records the tapped element and the control it belongs to', () => {
      tap(document.querySelector('path'));

      expect(last()).toMatchObject({
        type: 'pointerdown',
        details: {
          at: '12,31',
          target: 'path',
          control: 'button.review-card__start[data-action=start-learning][data-testid=start-session-btn]'
        }
      });
    });

    it('shows a tap on an overlay as hitting no control', () => {
      tap(document.getElementById('overlay'));

      expect(last().details).toMatchObject({ target: 'div#overlay.confirm-overlay', control: 'none' });
    });

    it('records where the page is scrolled and what of it shows', () => {
      vi.stubGlobal('scrollY', 71.6);
      vi.stubGlobal('visualViewport', { offsetTop: 12.2, height: 330.5 });
      tap(document.querySelector('path'));
      vi.unstubAllGlobals();

      expect(last().details).toMatchObject({ scroll: 72, vv: '12/331' });
      expect(diagnostics.toText()).toMatch(/ scroll=72 vv=12\/331$/);
    });

    it('shows a missing visual viewport as none', () => {
      tap(document.querySelector('path'));

      expect(last().details).toMatchObject({ scroll: 0, vv: 'none' });
    });

    it('records the tap in the capture phase, even when a handler stops it', () => {
      const button = document.querySelector('button');
      button.addEventListener('pointerdown', (event) => event.stopPropagation());
      tap(button);

      expect(last().type).toBe('pointerdown');
    });
  });

  describe('runAction', () => {
    it('records the action, that it has a handler and how long it took, and returns its result', () => {
      const handler = vi.fn((arg) => {
        vi.setSystemTime(Date.now() + 40);
        return `ran ${arg}`;
      });

      expect(diagnostics.runAction('show-tab', handler, 'list')).toBe('ran list');
      expect(handler).toHaveBeenCalledWith('list');
      expect(last()).toMatchObject({ type: 'action', details: { action: 'show-tab', handled: true, ms: 40 } });
    });

    it('records an action without a handler', () => {
      expect(diagnostics.runAction('no-such-action', undefined)).toBeUndefined();
      expect(last().details).toEqual({ action: 'no-such-action', handled: false });
    });

    it('records a thrown error and rethrows it', () => {
      const failing = () => { throw new TypeError('boom'); };

      expect(() => diagnostics.runAction('start-learning', failing)).toThrow('boom');
      expect(last().details).toMatchObject({ action: 'start-learning', handled: true, error: 'TypeError: boom' });
    });
  });

  describe('stall detector', () => {
    beforeEach(() => diagnostics.install(window));

    const stalls = () => diagnostics.entries.filter(entry => entry.type === 'stall');

    it('records nothing while the checks fire on time', () => {
      vi.advanceTimersByTime(10000);

      expect(stalls()).toEqual([]);
    });

    it('records a check that fires more than a second late, with the delay', () => {
      // The clock jumps 2.5 s while no timer could run, as when the main thread is blocked
      vi.setSystemTime(Date.now() + 2500);
      vi.advanceTimersByTime(1000);

      expect(stalls()).toHaveLength(1);
      expect(stalls()[0].details).toEqual({ lateMs: 2500 });
    });

    it('does not count a short delay as a stall', () => {
      vi.setSystemTime(Date.now() + 900);
      vi.advanceTimersByTime(1000);

      expect(stalls()).toEqual([]);
    });

    it('ignores late checks while the page is hidden', () => {
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      vi.setSystemTime(Date.now() + 30000);
      vi.advanceTimersByTime(1000);
      hidden.mockRestore();

      expect(stalls()).toEqual([]);
    });
  });

  describe('page events', () => {
    beforeEach(() => diagnostics.install(window));

    it('records errors and unhandled rejections', () => {
      window.dispatchEvent(new window.ErrorEvent('error', { message: 'Boom', filename: 'app.bundle.js', lineno: 7 }));
      const rejection = new window.Event('unhandledrejection');
      rejection.reason = new Error('network down');
      window.dispatchEvent(rejection);

      expect(diagnostics.entries.slice(-2)).toMatchObject([
        { type: 'error', details: { message: 'Boom', source: 'app.bundle.js:7' } },
        { type: 'unhandledrejection', details: { reason: 'Error: network down' } }
      ]);
    });

    it('records the visual viewport resizing, with the page scroll', () => {
      const viewport = Object.assign(new window.EventTarget(), { offsetTop: 0, height: 664 });
      vi.stubGlobal('visualViewport', viewport);
      diagnostics.install(window);
      viewport.height = 330;
      viewport.dispatchEvent(new window.Event('resize'));
      vi.unstubAllGlobals();

      expect(last()).toMatchObject({ type: 'viewport-resize', details: { scroll: 0, vv: '0/330' } });
    });

    it('records visibility changes and pagehide/pageshow', () => {
      document.dispatchEvent(new window.Event('visibilitychange'));
      const pageshow = new window.Event('pageshow');
      pageshow.persisted = true;
      window.dispatchEvent(new window.Event('pagehide'));
      window.dispatchEvent(pageshow);

      expect(diagnostics.entries.slice(-3)).toMatchObject([
        { type: 'visibility', details: { state: 'visible' } },
        { type: 'pagehide' },
        { type: 'pageshow', details: { persisted: true } }
      ]);
    });
  });
});

describe('Tab switches', () => {
  it('are recorded by showTab', () => {
    const Diagnostics = require('../../js/diagnostics.js');
    const AppMain = require('../../js/app-main.js');
    AppMain.showTab('add');

    expect(Diagnostics.entries.at(-1)).toMatchObject({ type: 'tab', details: { tab: 'add' } });
  });
});
