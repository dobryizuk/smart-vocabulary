// ============================================================================
// VIEWPORT RESET: to keep a focused field above the keyboard iOS scrolls the whole page,
// which never scrolls otherwise (only a tab's content does), and does not always scroll it
// back, so taps then land away from what is drawn. Once the field loses focus or the
// keyboard closes, the page is put back to the top; a tab's own scroll is left alone.
// ============================================================================

const TEXT_FIELD_SELECTOR = 'input, textarea';

// A field the keyboard stays open for; a disabled one (the answer after Check) closes it
function isTypingInto(el) {
    return Boolean(el?.matches?.(TEXT_FIELD_SELECTOR)) && !el.disabled && !el.readOnly;
}

function installViewportReset(target, { onReset } = {}) {
    const viewport = target.visualViewport;

    function resetScroll() {
        const from = Math.round(target.scrollY);
        const offset = Math.round(viewport?.offsetTop ?? 0);
        if (!from && !offset) return;
        // 'instant': the page's smooth scroll-behavior would animate it, and taps miss until it ends
        target.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        onReset?.({ from, vv: offset });
    }

    target.document.addEventListener('focusout', (event) => {
        if (!event.target.matches?.(TEXT_FIELD_SELECTOR) || isTypingInto(event.relatedTarget)) return;
        resetScroll();
    });

    // The visual viewport grows back when the keyboard closes, also when the field just got disabled
    let lastHeight = viewport?.height;
    viewport?.addEventListener('resize', () => {
        const grew = viewport.height > lastHeight;
        lastHeight = viewport.height;
        if (grew && !isTypingInto(target.document.activeElement)) resetScroll();
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { installViewportReset };
}
