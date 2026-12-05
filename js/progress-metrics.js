// ============================================================================
// PROGRESS METRICS - day streaks, daily answers, status and stage buckets derived from the words
// ============================================================================

const SpacedRepetition = require('./spaced-repetition.js');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEK_DAYS = 7;
const SECONDS_PER_WORD = 15;
const SECONDS_PER_MINUTE = 60;
const TRICKY_WORD_LIMIT = 3;
const IN_PROGRESS_STATUSES = ['difficult', 'learning'];
// The fewest answers of a day for activity levels 1 to 4; a day without answers is level 0
const ACTIVITY_LEVEL_MINIMUMS = [1, 6, 16, 31];

// Counts calendar days of the local time zone, so a day is always exactly one step
function toDayNumber(value) {
    if (value === null || value === undefined) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY;
}

function answerDayNumbers(words) {
    const days = [];
    words.forEach(word => {
        (word.reviewHistory || []).forEach(answer => {
            const day = toDayNumber(answer?.date);
            if (day !== null) days.push(day);
        });
    });
    return days;
}

function longestRun(sortedDays) {
    let best = 0;
    let run = 0;
    sortedDays.forEach((day, index) => {
        run = index > 0 && day - sortedDays[index - 1] === 1 ? run + 1 : 1;
        best = Math.max(best, run);
    });
    return best;
}

function currentRun(daySet, today) {
    let day = daySet.has(today) ? today : today - 1;
    let run = 0;
    while (daySet.has(day)) {
        run++;
        day--;
    }
    return run;
}

// Streak days need at least one answer; today may still be open, so a run ending yesterday counts
function getDayStreaks(words, now = new Date()) {
    const today = toDayNumber(now);
    const days = [...new Set(answerDayNumbers(words))].filter(day => day <= today).sort((a, b) => a - b);
    return { current: currentRun(new Set(days), today), best: longestRun(days) };
}

function countPerDay(words) {
    const perDay = new Map();
    answerDayNumbers(words).forEach(day => perDay.set(day, (perDay.get(day) || 0) + 1));
    return perDay;
}

// Answers per day for the last seven days, oldest first, today last
function getWeeklyCounts(words, now = new Date()) {
    const today = toDayNumber(now);
    const perDay = countPerDay(words);
    return Array.from({ length: WEEK_DAYS }, (_, index) => {
        const day = today - (WEEK_DAYS - 1 - index);
        return {
            weekday: new Date(day * MS_PER_DAY).getUTCDay(),
            count: perDay.get(day) || 0,
            isToday: day === today
        };
    });
}

function activityLevel(count) {
    return ACTIVITY_LEVEL_MINIMUMS.filter(minimum => count >= minimum).length;
}

function activityDay(day, perDay, today) {
    const date = new Date(day * MS_PER_DAY);
    const count = perDay.get(day) || 0;
    return { month: date.getUTCMonth(), date: date.getUTCDate(), count, level: activityLevel(count), isToday: day === today };
}

// A week from Monday, stopping at today, with the month that starts in it or null
function activityWeek(monday, perDay, today) {
    const days = [];
    for (let day = monday; day < monday + WEEK_DAYS && day <= today; day++) days.push(activityDay(day, perDay, today));
    return { month: days.find(day => day.date === 1)?.month ?? null, days };
}

// The days of the last weeks, ending with the current one, as columns Monday to Sunday
function getDailyCounts(words, now, weekCount) {
    const today = toDayNumber(now);
    const perDay = countPerDay(words);
    const daysSinceMonday = (new Date(today * MS_PER_DAY).getUTCDay() + WEEK_DAYS - 1) % WEEK_DAYS;
    const firstMonday = today - daysSinceMonday - (weekCount - 1) * WEEK_DAYS;
    const weeks = Array.from({ length: weekCount }, (_, week) => activityWeek(firstMonday + week * WEEK_DAYS, perDay, today));
    const days = weeks.flatMap(week => week.days);
    return {
        weeks,
        total: days.reduce((sum, day) => sum + day.count, 0),
        activeDays: days.filter(day => day.count > 0).length
    };
}

function getStatusCounts(words) {
    const counts = Object.fromEntries(Object.keys(SpacedRepetition.STATUS_LABELS).map(key => [key, 0]));
    words.forEach(word => { counts[SpacedRepetition.getWordStatus(word).key]++; });
    return counts;
}

// Words in progress (Learning or Difficult) by the exercise stage their next card comes from
function getStageCounts(words) {
    const counts = Object.fromEntries(SpacedRepetition.EXERCISE_STAGES.map(stage => [stage, 0]));
    words.filter(word => IN_PROGRESS_STATUSES.includes(SpacedRepetition.getWordStatus(word).key))
        .forEach(word => { counts[SpacedRepetition.stageOf(word)]++; });
    return counts;
}

function countDue(words, now = new Date()) {
    return words.filter(word => SpacedRepetition.isDue(word, now)).length;
}

// Due words that were answered before are reviews, the rest are new
function getReviewBreakdown(words, now = new Date()) {
    const due = words.filter(word => SpacedRepetition.isDue(word, now));
    const reviews = due.filter(word => (word.reviewHistory || []).length > 0).length;
    return { reviews, fresh: due.length - reviews };
}

// The soonest review date still ahead, or null when nothing is scheduled
function getNextReviewDate(words, now = new Date()) {
    const upcoming = words
        .filter(word => word.nextReview && !SpacedRepetition.isDue(word, now))
        .map(word => new Date(word.nextReview));
    return upcoming.length > 0 ? new Date(Math.min(...upcoming)) : null;
}

// Whole minutes for the words a session will run: the due words, capped by the session size
function estimateSessionMinutes(dueCount, sessionSize) {
    return Math.ceil(Math.min(dueCount, sessionSize) * SECONDS_PER_WORD / SECONDS_PER_MINUTE);
}

// Words still being learned or struggled with that had a miss lately, lowest recent share of right answers first;
// a word answered right every time is only on its way up the stages, not tricky
function getTrickyWords(words, limit = TRICKY_WORD_LIMIT) {
    return words
        .map(word => ({ word, score: SpacedRepetition.getRecentScore(word), status: SpacedRepetition.getWordStatus(word) }))
        .filter(({ status, score }) => IN_PROGRESS_STATUSES.includes(status.key) && score < 1)
        .sort((a, b) => a.score - b.score || a.word.original.localeCompare(b.word.original))
        .slice(0, limit)
        .map(({ word, score, status }) => ({ word, percentRight: Math.round(score * 100), status }));
}

module.exports = {
    ACTIVITY_LEVEL_MINIMUMS,
    getDayStreaks,
    getWeeklyCounts,
    getDailyCounts,
    getStatusCounts,
    getStageCounts,
    countDue,
    getReviewBreakdown,
    getNextReviewDate,
    estimateSessionMinutes,
    getTrickyWords
};
