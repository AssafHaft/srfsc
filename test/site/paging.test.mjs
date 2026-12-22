import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDays, monthsForPage, pageDates, stepDate } from '../../site/lib/paging.mjs';

const TODAY = '2026-12-22'; // a Tuesday
const limits = { today: TODAY, first: '2025-04-02', last: '2027-01-05', publishedThrough: '2027-01-05' };
const ends = dates => [dates[0], dates.at(-1), dates.length];

test('week pages are blocks of 7 days counted from today, so a page is all past or all upcoming', () => {
  assert.deepEqual(ends(pageDates('week', TODAY, limits)), ['2026-12-22', '2026-12-28', 7]);
  assert.deepEqual(ends(pageDates('week', '2026-12-28', limits)), ['2026-12-22', '2026-12-28', 7]);
  assert.deepEqual(ends(pageDates('week', '2026-12-21', limits)), ['2026-12-15', '2026-12-21', 7]);
  assert.deepEqual(ends(pageDates('week', '2026-12-29', limits)), ['2026-12-29', '2027-01-04', 7]);
});

test('month pages are calendar months in full weeks; this month runs on through everything published', () => {
  assert.deepEqual(ends(pageDates('month', '2026-11-17', limits)), ['2026-11-01', '2026-12-05', 35]);
  assert.deepEqual(ends(pageDates('month', TODAY, limits)), ['2026-11-29', '2027-01-09', 42]);
  assert.deepEqual(ends(pageDates('month', TODAY, { ...limits, publishedThrough: null })), ['2026-11-29', '2027-01-02', 35]);
  assert.deepEqual(ends(pageDates('month', '2026-02-03', limits)), ['2026-02-01', '2026-02-28', 28]);
});

test('stepping by day stops at the first recorded day and the last published one', () => {
  assert.equal(stepDate('day', TODAY, -1, limits), '2026-12-21');
  assert.equal(stepDate('day', TODAY, 1, limits), '2026-12-23');
  assert.equal(stepDate('day', '2025-04-02', -1, limits), null);
  assert.equal(stepDate('day', '2027-01-05', 1, limits), null);
});

test('stepping by week moves 7 days, reaches a partly filled last page, and stops there', () => {
  assert.equal(stepDate('week', TODAY, -1, limits), '2026-12-15');
  assert.equal(stepDate('week', '2026-12-24', 1, limits), '2026-12-31');
  assert.equal(stepDate('week', '2027-01-04', 1, limits), '2027-01-05'); // 5.1 opens the last page
  assert.equal(stepDate('week', '2027-01-05', 1, limits), null);
  assert.equal(stepDate('week', '2025-04-02', -1, limits), null);
});

test('stepping by month keeps the day of the month where it can', () => {
  assert.equal(stepDate('month', '2026-10-31', 1, limits), '2026-11-30');
  assert.equal(stepDate('month', '2026-03-15', -1, limits), '2026-02-15');
  assert.equal(stepDate('month', TODAY, 1, limits), '2027-01-05'); // clamped to the last published day
  assert.equal(stepDate('month', '2027-01-05', 1, limits), null);
  assert.equal(stepDate('month', '2025-05-01', -1, limits), '2025-04-02'); // clamped to the first recorded day
  assert.equal(stepDate('month', '2025-04-20', -1, limits), null);
});

test('stepping back onto the page that holds today lands on today', () => {
  assert.equal(stepDate('week', '2026-12-18', 1, limits), TODAY);
  assert.equal(stepDate('month', '2026-11-05', 1, limits), TODAY);
  assert.equal(stepDate('month', '2027-01-05', -1, limits), TODAY);
});

test('with the history index not loaded yet, going back is open', () => {
  assert.equal(stepDate('week', TODAY, -1, { ...limits, first: null }), '2026-12-15');
  assert.equal(stepDate('month', TODAY, -1, { ...limits, first: null }), '2026-11-22');
});

test('monthsForPage lists the history files a page needs: past days only, never before the first', () => {
  assert.deepEqual(monthsForPage(pageDates('week', TODAY, limits), limits), []);
  assert.deepEqual(monthsForPage(pageDates('day', TODAY, limits), limits), []);
  assert.deepEqual(monthsForPage(pageDates('month', TODAY, limits), limits), ['2026-11', '2026-12']);
  assert.deepEqual(monthsForPage(pageDates('month', '2026-11-17', limits), limits), ['2026-11', '2026-12']);
  assert.deepEqual(monthsForPage(pageDates('month', '2025-04-20', limits), limits), ['2025-04', '2025-05']);
  assert.deepEqual(monthsForPage(pageDates('month', '2027-01-05', limits), limits), []);
});

test('mergeDays: past days come from the history, today and later from the schedule', () => {
  const row = (over) => ({ id: 1, date: '2026-12-21', start: '07:00', end: '08:00', name: 'L4', level: 4, area: 'reef', side: 'right', kind: 'surf', capacity: 18, booked: 5, ...over });
  const schedule = {
    fetchedAt: 'x', publishedThrough: '2026-12-23',
    days: ['2026-12-21', '2026-12-22', '2026-12-23'].map(date => ({ date, open: null, close: null, closed: null, sessions: [] })),
  };
  const months = new Map([['2026-12', { month: '2026-12', closed: [{ date: '2026-12-20', text: 'תחזוקה' }], sessions: [row(), row({ id: 2, date: '2026-12-22' })] }]]);
  const dates = ['2026-11-30', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'];
  const merged = mergeDays(schedule, months, dates, limits);
  assert.equal(merged.publishedThrough, '2026-12-23');
  // 30.11 is left out: its month isn't loaded, so the page can't say anything about it
  assert.deepEqual(merged.days.map(d => [d.date, d.closed, d.sessions.length]), [
    ['2026-12-19', null, 0], ['2026-12-20', 'תחזוקה', 0], ['2026-12-21', null, 1], ['2026-12-22', null, 0], ['2026-12-23', null, 0],
  ]);
  assert.equal(mergeDays(schedule, months, ['2025-04-01'], limits).days.some(d => d.date === '2025-04-01'), false);
});
