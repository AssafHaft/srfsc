import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize } from '../../scraper/normalize.mjs';
import { fixtureWindow } from '../../scraper/test-support/fake-park.mjs';
import { groupBlocks } from '../../site/lib/schedule.mjs';
import { pageDates } from '../../site/lib/paging.mjs';
import { escapeHtml, renderWeek, renderMonth, renderDay, renderHeading, renderLevelChips } from '../../site/lib/render.mjs';

const DATES = ['2026-09-10', '2026-09-13', '2026-09-16', '2026-09-19', '2026-09-22', '2026-09-25', '2026-09-28'];
const { schedule } = normalize(DATES.map(fixtureWindow), { today: '2026-09-10', fetchedAt: '2026-09-10T16:17:00+03:00' });
const ctx = (over = {}) => ({ today: '2026-09-10', now: '16:20', levels: new Set(), showPast: false, ...over });
const count = (html, needle) => html.split(needle).length - 1;
/** The HTML of the week block whose title starts with `titleStart`. */
const blockHtml = (html, titleStart) => {
  const at = html.indexOf(`title="${titleStart}`);
  assert.ok(at > 0, `no block titled ${titleStart}`);
  const from = html.lastIndexOf('<div class="blk', at);
  return html.slice(from, html.indexOf('</div></div>', at) + 12);
};

test('escapeHtml escapes markup characters', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('week: 7 day headers from today, full opening hours, hour labels', () => {
  const html = renderWeek(schedule, ctx());
  assert.equal(count(html, 'data-day="'), 7);
  assert.ok(html.includes('<button class="dh is-today" data-day="2026-09-10"><span class="dn">היום</span>'));
  assert.ok(html.includes('פתוח <span class="ltr num">06:00–14:00</span>')); // Friday 11.9
  assert.ok(html.includes('<div class="num">06:00</div>'));
  assert.ok(html.includes('<div class="num">22:00</div>')); // 14.9 ends at 23:00
});

test('week: one block per start/end/area with its time on top, and a now line on today', () => {
  const html = renderWeek(schedule, ctx());
  const expected = pageDates('week', '2026-09-10', { today: '2026-09-10' }).reduce((n, date) => n + groupBlocks(schedule.days.find(d => d.date === date)?.sessions ?? []).length, 0);
  assert.equal(count(html, '<div class="blk'), expected);
  assert.ok(html.includes('<span class="bt"><span class="ltr num">17:30–19:00</span></span>'));
  assert.equal(count(html, '<div class="now"'), 1);
  assert.match(blockHtml(html, '06:00–07:00 L6 Pro'), /class="blk past"/);
  assert.doesNotMatch(blockHtml(html, '16:00–17:00 L2'), /past/);
});

test('week: different sessions on the two reef sides share one line with a chip each', () => {
  const block = blockHtml(renderWeek(schedule, ctx()), '20:00–21:00 ריטריט');
  assert.equal(count(block, 'class="chip'), 2);
  assert.ok(block.includes('<span class="spot full">מלא</span>')); // the retreat is disabled
});

test('week: the level filter fades other levels', () => {
  const html = renderWeek(schedule, ctx({ levels: new Set([6]) }));
  assert.doesNotMatch(blockHtml(html, '06:00–07:00 L6 Pro'), /\boff\b/);
  assert.match(blockHtml(html, '16:00–17:00 L2'), /\boff\b/);
});

test('month: the calendar month with closed, empty, unpublished and unread days', () => {
  const html = renderMonth(schedule, ctx());
  assert.equal(count(html, 'class="mc"') + count(html, 'class="mc '), 35); // cells, not the inner "mc-top": 30.8–3.10
  assert.equal(count(html, 'mc is-blank'), 11); // 30.8–9.9: no history given, so nothing is claimed about them
  assert.ok(html.includes('<button class="mc is-today" data-day="2026-09-10">'));
  assert.ok(html.includes('<span class="closed">סגור</span><span class="meta">יום כיפור</span>'));
  assert.ok(html.includes('<button class="mc is-closed" data-day="2026-09-21">')); // opens the day, which gives the reason in full
  assert.equal(count(html, 'mc is-empty'), 1); // 20.9
  assert.equal(count(html, 'טרם פורסם'), 9); // 25.9–3.10
  assert.ok(html.includes('<span class="dd num">1.10</span>'));
  assert.ok(html.includes('<span class="hrs"><span class="ltr num">06:00–22:00</span></span>'));
});

test('day: today opens at now, with finished sessions behind a toggle', () => {
  const html = renderDay(schedule, '2026-09-10', ctx());
  assert.equal(count(html, '<span class="st num">'), 8);
  assert.equal(count(html, 'class="now-tag"'), 1);
  const heading = renderHeading('day', schedule, ctx());
  assert.ok(heading.includes('הצגת 10 סשנים שכבר הסתיימו'));
  assert.ok(heading.includes('<div class="kicker">היום</div>'));
  assert.ok(heading.includes('<div class="open">פתוח <span class="ltr num">06:00–22:00</span></div>'));

  const all = renderDay(schedule, '2026-09-10', ctx({ showPast: true }));
  assert.equal(count(all, '<span class="st num">'), 18);
  assert.ok(renderHeading('day', schedule, ctx({ showPast: true })).includes('הסתרת 10 סשנים שכבר הסתיימו'));
});

test('day: other days show everything; closed and unpublished days explain themselves', () => {
  assert.doesNotMatch(renderHeading('day', schedule, ctx({ day: '2026-09-11' })), /סשנים שכבר הסתיימו/);
  const closed = renderDay(schedule, '2026-09-21', ctx());
  assert.ok(closed.includes('הפארק סגור ביום הזה.'));
  assert.ok(renderHeading('day', schedule, ctx({ day: '2026-09-21' })).includes('סגור: יום כיפור'));
  assert.ok(renderDay(schedule, '2026-09-30', ctx()).includes('הלוח ליום הזה עוד לא פורסם.'));
});

test('park text never becomes markup', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const tiny = {
    fetchedAt: 'x', publishedThrough: '2026-09-10',
    days: [{ date: '2026-09-10', open: '08:00', close: '09:00', closed: null, sessions: [
      { id: 1, start: '08:00', end: '09:00', name: evil, level: 3, area: 'reef', side: 'right', capacity: 10, booked: 1, spotsLeft: 9, available: true },
    ] }],
  };
  for (const html of [renderWeek(tiny, ctx({ now: '07:00' })), renderDay(tiny, '2026-09-10', ctx({ now: '07:00' }))]) {
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('&lt;img'));
  }
});

test('level chips show the saved filter', () => {
  const html = renderLevelChips(new Set([2]));
  assert.ok(html.includes('data-level="2" aria-pressed="true"'));
  assert.ok(html.includes('data-level="0" aria-pressed="false" aria-label="Bay"'));
  assert.ok(html.includes('data-level="7" aria-pressed="false" aria-label="רמה 7"><span class="chip lv7">L7</span>'));
});

test('month: the level filter fades other levels in the day strips', () => {
  const html = renderMonth(schedule, ctx({ levels: new Set([6]) }));
  assert.ok(html.includes('<i class="lv6"></i>'));
  assert.ok(html.includes('<i class="lv5 off"></i>'));
  assert.doesNotMatch(renderMonth(schedule, ctx()), /\boff\b/);
});

test('week: simultaneous Bay groups share one wrapping row of numbers', () => {
  const lesson = (id, side, spotsLeft, name) => ({ id, start: '18:30', end: '20:00', name, level: 0, area: 'bay', side, capacity: 24, booked: 24 - spotsLeft, spotsLeft, available: spotsLeft > 0 });
  const tiny = {
    fetchedAt: 'x', publishedThrough: '2026-09-10',
    days: [{ date: '2026-09-10', open: '18:30', close: '20:00', closed: null, sessions: [
      lesson(1, 'right', 10, 'שיעור גלישה למתחילים ב Bay - ילדים 11-16'),
      lesson(2, 'left', 11, 'שיעור גלישה למתחילים ב Bay - ילדים 7-10'),
      lesson(3, 'right', 24, 'שיעור גלישה למתחילים ב Bay - בוגרים מעל גיל 16'),
    ] }],
  };
  const html = renderWeek(tiny, ctx({ now: '07:00' }));
  assert.equal(count(html, 'class="bay-spots"'), 1);
  assert.ok(html.includes('<div class="bay-spots"><div class="sess"><span class="spot num">10</span></div><div class="sess"><span class="spot num">11</span></div><div class="sess"><span class="spot num">24</span></div></div>'));
});

// ---------- past pages ----------

const past = (over = {}) => ({ id: 1, start: '08:00', end: '09:00', name: 'L4 – Advanced (M4 Only)', level: 4, area: 'reef', side: 'right', kind: 'surf', capacity: 18, booked: 15, spotsLeft: 3, ...over });
const history = (day) => ({ ...schedule, days: [{ date: '2026-09-08', open: '08:00', close: '10:00', closed: null, hidden: [], removed: 0, sessions: [], ...day }, ...schedule.days] });
const onPast = (over = {}) => ctx({ day: '2026-09-08', ...over });
const recorded = history({
  sessions: [
    past(), past({ id: 2, side: 'left', booked: 7, spotsLeft: 11 }),
    past({ id: 3, start: '09:00', end: '10:00', kind: 'cancelled', capacity: 0, booked: 0, spotsLeft: 0 }),
    past({ id: 4, start: '09:00', end: '10:00', side: 'left', kind: 'blocked', name: 'ריטריט', booked: 0 }),
  ],
  hidden: [{ start: '12:00', end: '13:00', area: 'bay', name: 'קייטנות', booked: 20 }, { start: '12:00', end: '13:00', area: 'bay', name: 'קייטנות', booked: 4 }],
  removed: 3,
});

test('past day: how many booked out of how many, what was cancelled or blocked, hidden bookings and removed sessions', () => {
  const html = renderDay(recorded, '2026-09-08', onPast());
  assert.ok(html.includes('<i class="lv4" style="width:83%"></i></span><span class="spot num ltr">15<small>/18</small></span>'));
  assert.ok(html.includes('ריף ימין · נרשמו'));
  assert.equal(count(html, 'בוטל'), 1);
  assert.equal(count(html, 'חסום'), 1);
  assert.ok(html.includes('הזמנות סגורות') && html.includes('קייטנות') && html.includes('<span class="spot num">24 <small>נרשמו</small></span>'));
  assert.ok(html.includes('3 סשנים הוסרו מהלוח'));
  const heading = renderHeading('day', recorded, onPast());
  assert.ok(heading.includes('22 נרשמו · 24 בהזמנות סגורות'));
  assert.ok(heading.includes('data-action="today">חזרה להיום'));
  assert.doesNotMatch(html + heading, /פנויים/);
});

test('past day: a recorded day with nothing on it, a day not read yet, and a closed one', () => {
  const empty = history({ open: null, close: null });
  assert.ok(renderHeading('day', empty, onPast()).includes('אין סשנים רשומים ביום הזה'));
  assert.ok(renderDay(empty, '2026-09-08', onPast()).includes('אין סשנים רשומים ביום הזה.'));
  const unread = renderHeading('day', schedule, onPast({ loading: true }));
  assert.ok(unread.includes('טוען…') && !unread.includes('אין סשנים'));
  const closed = history({ open: null, close: null, closed: 'סגור' });
  assert.ok(renderHeading('day', closed, onPast()).includes('<div class="open">סגור</div>'));
});

test('past day: the year shows when it isn\'t this one', () => {
  assert.ok(renderHeading('day', schedule, ctx({ day: '2025-11-03' })).includes('3.11.2025'));
  assert.ok(renderHeading('day', schedule, onPast()).includes('<span class="num">8.9</span>'));
});

test('past week: 7 days ending yesterday, booked counts and their own legend', () => {
  const html = renderWeek(recorded, onPast());
  assert.equal(count(html, 'data-day="'), 7);
  assert.ok(html.includes('data-day="2026-09-03"') && html.includes('data-day="2026-09-09"'));
  assert.ok(blockHtml(html, '08:00–09:00 L4').includes('<span class="spot num">15</span><i class="pier-line"></i><span class="spot num">7</span>'));
  assert.ok(html.includes('כמה נרשמו בריף ימין ובריף שמאל'));
  assert.doesNotMatch(html, /מקומות פנויים|class="now"|is-today/);
  assert.ok(renderHeading('week', recorded, onPast()).includes('<span class="ltr num">3.9–9.9</span></h2><div class="sub">ספטמבר 2026</div>'));
  assert.ok(renderHeading('week', schedule, ctx()).includes('השבוע הקרוב'));
});

test('month: recorded days open like upcoming ones; neighbouring months step back', () => {
  const html = renderMonth(recorded, ctx());
  assert.ok(html.includes('<button class="mc is-past" data-day="2026-09-08">') && html.includes('22 נרשמו'));
  assert.ok(renderHeading('month', recorded, ctx()).includes('<div class="kicker">החודש</div><h2 class="dd">ספטמבר 2026</h2>'));
  const august = renderMonth(recorded, ctx({ day: '2026-08-20' }));
  assert.ok(august.includes('mc is-blank is-out')); // 1–5.9 on August's page
  assert.ok(renderHeading('month', recorded, ctx({ day: '2026-08-20' })).includes('<h2 class="dd">אוגוסט 2026</h2>'));
  assert.doesNotMatch(renderMonth(schedule, ctx()).split('data-day="2026-09-10"')[1], /is-out/); // published days past the month's end don't
});

test('week: several sessions on one side share the block, a line each', () => {
  const day = { sessions: [past(), past({ id: 2, side: 'left' }), past({ id: 3, name: 'L5', level: 5, booked: 9 })] };
  const block = blockHtml(renderWeek(history(day), onPast()), '08:00–09:00');
  assert.ok(block.includes('class="blk dense"') && block.includes('--lines:2'));
  assert.equal(count(block, '<div class="sess">'), 2);
});
