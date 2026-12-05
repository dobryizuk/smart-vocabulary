// ============================================================================
// PROGRESS SCREEN: streak, status buckets, answers of the week, activity and the way to Settings
// ============================================================================

const SpacedRepetition = require('./spaced-repetition.js');
const Metrics = require('./progress-metrics.js');
const { icon } = require('./icons.js');
const { syncStatusText } = require('./sync-panel.js');
const { escapeHtml } = require('./ui-components.js');

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MIN_BAR_PERCENT = 4;
// As many weeks as fit the card on a phone 390 px wide
const ACTIVITY_WEEKS = 20;
// Level 0 (no answers) and one level per minimum the day's count can reach
const ACTIVITY_LEVELS = [0, ...Metrics.ACTIVITY_LEVEL_MINIMUMS.map((_, index) => index + 1)];

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function streakTileHtml(streaks) {
    return `
        <div class="progress-tile progress-tile--streak" data-testid="progress-streak">
            ${icon('flame', 22)}
            <span class="progress-tile__value" data-testid="progress-streak-current">${streaks.current}</span>
            <span class="progress-tile__label">day streak · best <span data-testid="progress-streak-best">${streaks.best}</span></span>
        </div>
    `;
}

function totalTileHtml(total) {
    return `
        <div class="progress-tile" data-testid="progress-total">
            <span class="progress-tile__icon">${icon('book', 22)}</span>
            <span class="progress-tile__value" data-testid="progress-total-value">${total}</span>
            <span class="progress-tile__label">${total === 1 ? 'word' : 'words'}</span>
        </div>
    `;
}

function bucketsHtml(counts) {
    return Object.entries(SpacedRepetition.STATUS_LABELS).map(([key, label]) => `
        <div class="progress-bucket" data-testid="progress-bucket-${key}">
            <span class="progress-bucket__value">${counts[key]}</span>
            <span class="progress-bucket__label"><span class="progress-bucket__swatch progress-bucket__swatch--${key}"></span>${label}</span>
        </div>
    `).join('');
}

function needReviewHtml(due) {
    return `
        <div class="progress-bucket progress-bucket--wide" data-testid="progress-due">
            <span class="progress-bucket__value">${due}</span>
            <span class="progress-bucket__label">Need review</span>
        </div>
    `;
}

function weekChartHtml(days) {
    const total = days.reduce((sum, day) => sum + day.count, 0);
    const peak = Math.max(...days.map(day => day.count), 1);
    const summary = days.map(day => `${WEEKDAY_NAMES[day.weekday]} ${day.count}`).join(', ');
    const bars = days.map(day => {
        const height = day.count === 0 ? MIN_BAR_PERCENT : Math.max(MIN_BAR_PERCENT, Math.round((day.count / peak) * 100));
        const todayClass = day.isToday ? ' week-chart__day--today' : '';
        return `
            <div class="week-chart__day${todayClass}" data-testid="week-day" data-count="${day.count}">
                <div class="week-chart__track"><div class="week-chart__bar" style="height: ${height}%"></div></div>
                <span class="week-chart__letter">${WEEKDAY_LETTERS[day.weekday]}</span>
            </div>
        `;
    }).join('');
    return `
        <section class="progress-card" data-testid="progress-week">
            <div class="progress-card__head">
                <h2 class="progress-card__title">Reviews this week</h2>
                <span class="progress-card__aside" data-testid="progress-week-total">${total} total</span>
            </div>
            <div class="week-chart" role="img" aria-label="Reviews per day: ${summary}">${bars}</div>
        </section>
    `;
}

function activityCellHtml(day) {
    const todayClass = day.isToday ? ' activity__cell--today' : '';
    const label = `${MONTH_NAMES[day.month]} ${day.date}: ${plural(day.count, 'answer')}`;
    return `<span class="activity__cell activity__cell--level${day.level}${todayClass}" data-testid="activity-day" data-count="${day.count}" title="${label}"></span>`;
}

function activityWeekHtml(week) {
    const month = week.month === null ? '' : MONTH_NAMES[week.month];
    return `<span class="activity__month">${month}</span>${week.days.map(activityCellHtml).join('')}`;
}

function activityHtml({ weeks, total, activeDays }) {
    const summary = `Activity, last ${weeks.length} weeks: ${plural(total, 'answer')} on ${plural(activeDays, 'day')}`;
    const legend = ACTIVITY_LEVELS.map(level => `<span class="activity__cell activity__cell--level${level}"></span>`).join('');
    return `
        <section class="progress-card" data-testid="progress-activity">
            <h2 class="progress-card__title">Activity</h2>
            <div class="activity" role="img" aria-label="${summary}" data-testid="activity-grid">${weeks.map(activityWeekHtml).join('')}</div>
            <div class="activity__legend" aria-hidden="true">Less${legend}More</div>
        </section>
    `;
}

function linkRowHtml({ testId, iconName, label, detail }) {
    return `
        <li><button type="button" class="progress-link" data-action="open-settings" data-testid="${testId}">
            <span class="progress-link__label">${icon(iconName)}${label}</span>
            <span class="progress-link__detail">${detail}${icon('chevronRight', 16)}</span>
        </button></li>
    `;
}

function renderProgressHtml({ words, syncStatus, now }) {
    return `
        <h3>Progress</h3>
        <div class="progress-pair">${streakTileHtml(Metrics.getDayStreaks(words, now))}${totalTileHtml(words.length)}</div>
        <div class="progress-buckets">${bucketsHtml(Metrics.getStatusCounts(words))}${needReviewHtml(Metrics.countDue(words, now))}</div>
        ${weekChartHtml(Metrics.getWeeklyCounts(words, now))}
        ${activityHtml(Metrics.getDailyCounts(words, now, ACTIVITY_WEEKS))}
        <ul class="progress-links">
            ${linkRowHtml({ testId: 'progress-cloud-row', iconName: 'cloud', label: 'Cloud backup', detail: `<span data-testid="progress-cloud-status">${escapeHtml(syncStatusText(syncStatus))}</span>` })}
            ${linkRowHtml({ testId: 'open-settings-btn', iconName: 'settings', label: 'Settings', detail: 'Learning · theme · data' })}
        </ul>
    `;
}

function createStatistics(context) {
    const ctx = context ?? {};
    const getVocabulary = ctx.getVocabulary ?? (() => []);
    const getSyncStatus = ctx.getSyncStatus ?? (() => ({ state: 'signed-out' }));
    const doc = ctx.document ?? (typeof document !== 'undefined' ? document : null);
    const getNow = ctx.getNow ?? (() => new Date());

    function updateStats() {
        const container = doc?.getElementById('progressView');
        if (!container) return;
        const vocabulary = getVocabulary();
        const words = Array.isArray(vocabulary) ? vocabulary : [];
        container.innerHTML = renderProgressHtml({ words, syncStatus: getSyncStatus(), now: getNow() });
    }

    return { updateStats };
}

function createDefaultStatistics() {
    const g = (typeof window !== 'undefined') ? window : globalThis;
    return createStatistics({
        getVocabulary: () => g.SV?.DataManager?.vocabulary ?? [],
        getSyncStatus: () => g.SV?.Sync?.getStatus?.() ?? { state: 'signed-out' },
        document: (typeof document !== 'undefined' ? document : null)
    });
}

const defaultStatistics = createDefaultStatistics();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = defaultStatistics;
    module.exports.createStatistics = createStatistics;
}
