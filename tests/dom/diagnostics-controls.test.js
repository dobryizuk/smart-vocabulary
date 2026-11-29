import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('Settings page diagnostics controls', () => {
  let anchorClick;

  beforeEach(() => {
    document.body.innerHTML = '<div class="container"><div id="settingsView"></div></div>';
    global.window = global;
    window.SV = window.SV || {};
    require('../../js/app-state.js');
    require('../../js/ui-components.js');
    require('../../js/app-main.js');
    require('../../js/app-init.js');
    window.SV.LogRecorder.setEnabled(false);
    window.initializeComponents();
    window.wireEventHandlers();
    URL.createObjectURL = vi.fn(() => 'blob:logs');
    URL.revokeObjectURL = vi.fn();
    anchorClick = vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  afterEach(() => {
    anchorClick.mockRestore();
  });

  const savedText = () => new Promise((resolve) => {
    const reader = new window.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(URL.createObjectURL.mock.calls[0][0]);
  });

  it('renders the logging toggle and save button', () => {
    expect(document.querySelector('[data-testid="log-toggle-btn"]').getAttribute('aria-checked')).toBe('false');
    expect(document.querySelector('[data-testid="save-logs-btn"]')).toBeTruthy();
  });

  it('toggles logging on and off from the button', () => {
    const toggle = document.querySelector('[data-testid="log-toggle-btn"]');
    toggle.click();
    expect(window.SV.LogRecorder.enabled).toBe(true);
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    toggle.click();
    expect(window.SV.LogRecorder.enabled).toBe(false);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  it('saves recorded logs as a text file with environment info', async () => {
    document.querySelector('[data-testid="log-toggle-btn"]').click();
    window.SV.debugLog('🔊 Speak requested:', 'devolve');
    document.querySelector('[data-testid="save-logs-btn"]').click();

    expect(anchorClick).toHaveBeenCalledTimes(1);
    const anchor = anchorClick.mock.instances[0];
    expect(anchor.download).toMatch(/^vocabulary-logs-.*\.txt$/);
    const text = await savedText();
    expect(text).toContain('userAgent:');
    expect(text).toContain('[debug] 🔊 Speak requested: devolve');
  });

  it('saves the always-on diagnostics with Logging off', async () => {
    const { createLogRecorder } = require('../../js/log-recorder.js');
    window.SV.LogRecorder = createLogRecorder({ storage: null });
    document.querySelector('[data-testid="theme-dark"]').click();
    document.querySelector('[data-testid="save-logs-btn"]').click();

    expect(window.SV.LogRecorder.enabled).toBe(false);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    const text = await savedText();
    expect(text).toContain('loggingEnabled: false');
    expect(text).toContain('Diagnostics:');
    expect(text).toMatch(/\[action\] action=set-theme handled=true ms=\d+\n?$/);
  });

  it('records a delegated click whose action has no handler', () => {
    const Diagnostics = require('../../js/diagnostics.js');
    document.body.insertAdjacentHTML('beforeend', '<button data-action="no-such-action" id="ghost"></button>');
    document.getElementById('ghost').click();

    expect(Diagnostics.entries.at(-1)).toMatchObject({ type: 'action', details: { action: 'no-such-action', handled: false } });
  });
});
