// ============================================================================
// DIAGNOSTICS: always-on, in-memory record of taps, data-action clicks, main-thread
// stalls, errors, page lifecycle and tab switches, so "Save logs" can explain a tap
// that did nothing even with Logging off. Nothing is written to storage.
// ============================================================================

const MAX_ENTRIES = 200;
const STALL_CHECK_MS = 1000;
// A check that fires this much later than scheduled means the main thread was blocked
const STALL_LATE_MS = 1000;
// What a tap is probably meant for; a tap on anything else (an invisible overlay) shows control=none
const CONTROL_SELECTOR = '[data-action], button, a[href], input, select, textarea, [role="switch"], [role="button"]';

function describeElement(el) {
    if (!el?.tagName) return 'none';
    const id = el.id ? `#${el.id}` : '';
    const classes = Array.from(el.classList, name => `.${name}`).join('');
    const attrs = ['data-action', 'data-testid']
        .filter(name => el.hasAttribute(name))
        .map(name => `[${name}=${el.getAttribute(name)}]`).join('');
    return `${el.tagName.toLowerCase()}${id}${classes}${attrs}`;
}

function formatError(error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function createDiagnostics(context) {
    const ctx = context || {};
    const now = ctx.now || (() => Date.now());
    const maxEntries = ctx.maxEntries || MAX_ENTRIES;
    const entries = [];

    function record(type, details = {}) {
        entries.push({ time: new Date(now()).toISOString(), type, details });
        if (entries.length > maxEntries) entries.shift();
    }

    // The tapped element is the topmost one at that point
    function recordPointerDown(event) {
        const target = event.target;
        record('pointerdown', {
            at: `${Math.round(event.clientX ?? 0)},${Math.round(event.clientY ?? 0)}`,
            target: describeElement(target),
            control: describeElement(target?.closest?.(CONTROL_SELECTOR))
        });
    }

    // Runs a data-action handler; a missing handler, the time taken and a thrown error are recorded, the error rethrown
    function runAction(action, handler, ...args) {
        if (!handler) {
            record('action', { action, handled: false });
            return undefined;
        }
        const start = now();
        try {
            const result = handler(...args);
            record('action', { action, handled: true, ms: now() - start });
            return result;
        } catch (error) {
            record('action', { action, handled: true, ms: now() - start, error: formatError(error) });
            throw error;
        }
    }

    // A hidden page's timers are throttled, so its late checks are not stalls
    function watchStalls(target) {
        let expected = now() + STALL_CHECK_MS;
        target.setInterval(() => {
            const late = now() - expected;
            expected = now() + STALL_CHECK_MS;
            if (late > STALL_LATE_MS && !target.document?.hidden) record('stall', { lateMs: late });
        }, STALL_CHECK_MS);
        target.document?.addEventListener('visibilitychange', () => { expected = now() + STALL_CHECK_MS; });
    }

    function install(target) {
        const doc = target.document;
        doc.addEventListener('pointerdown', recordPointerDown, { capture: true, passive: true });
        doc.addEventListener('visibilitychange', () => record('visibility', { state: doc.visibilityState }));
        target.addEventListener('pagehide', (event) => record('pagehide', { persisted: event.persisted }));
        target.addEventListener('pageshow', (event) => record('pageshow', { persisted: event.persisted }));
        target.addEventListener('error', (event) => record('error', { message: event.message, source: `${event.filename}:${event.lineno}` }));
        target.addEventListener('unhandledrejection', (event) => record('unhandledrejection', { reason: formatError(event.reason) }));
        watchStalls(target);
    }

    function toText() {
        return entries.map(({ time, type, details }) => {
            const fields = Object.entries(details).map(([key, value]) => `${key}=${value}`).join(' ');
            return `${time} [${type}] ${fields}`;
        }).join('\n');
    }

    return {
        record,
        runAction,
        install,
        toText,
        get entries() { return entries.slice(); }
    };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = createDiagnostics();
    module.exports.createDiagnostics = createDiagnostics;
}
