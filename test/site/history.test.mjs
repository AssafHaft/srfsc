import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, expandMonth, isKids, monthsNeeded, pastDay, periodRange } from '../../site/lib/history.mjs';

test('classify: cancelled, blocked, event, lesson, surf (first match wins)', () => {
  assert.equal(classify({ area: 'reef', level: 4, capacity: 0, blocked: true }), 'cancelled');
  assert.equal(classify({ area: 'reef', level: 4, capacity: 18, blocked: true }), 'blocked');
  assert.equal(classify({ area: 'reef', level: 7, capacity: 16, blocked: false, name: 'SRF Internal Special Event - T-Time' }), 'event');
  assert.equal(classify({ area: 'bay', level: 0, capacity: 18, blocked: false }), 'lesson');
  assert.equal(classify({ area: 'reef', level: 5, capacity: 15, blocked: false }), 'surf');
});

test('isKids reads the Bay group name', () => {
  assert.equal(isKids('שיעור גלישה למתחילים ב Bay - ילדים 7-10'), true);
  assert.equal(isKids('פסח - מפגש היכרות ב Bay (גילאי 7-16)'), true);
  assert.equal(isKids('שיעור גלישה למתחילים ב Bay - בוגרים מעל גיל 16'), false);
});

test('expandMonth turns name indexes back into names', () => {
  const file = { month: '2026-09', names: ['A', 'B'], closed: [], sessions: [{ id: 1, name: 1 }, { id: 2, name: 0 }] };
  assert.deepEqual(expandMonth(file), { month: '2026-09', closed: [], sessions: [{ id: 1, name: 'B' }, { id: 2, name: 'A' }] });
});

test('periodRange ends yesterday and compares with the same weeks last year when history has them', () => {
  assert.deepEqual(periodRange('90d', '2026-09-11', '2025-04-02'), {
    preset: '90d', from: '2026-06-13', to: '2026-09-10',
    compare: { kind: 'lastYear', from: '2025-06-14', to: '2025-09-11' },
  });
  assert.equal(periodRange('30d', '2026-09-11', '2025-04-02').from, '2026-08-12');
});

test('periodRange falls back to the previous period, then to no comparison', () => {
  const twelve = periodRange('12m', '2026-09-11', '2025-04-02'); // last year would start 2024-09-12
  assert.deepEqual([twelve.from, twelve.to, twelve.compare], ['2025-09-11', '2026-09-10', null]);
  const early = periodRange('90d', '2025-12-01', '2025-04-02');
  assert.deepEqual(early.compare, { kind: 'previous', from: '2025-06-04', to: '2025-09-01' });
  assert.deepEqual(periodRange('all', '2026-09-11', '2025-04-02'), { preset: 'all', from: '2025-04-02', to: '2026-09-10', compare: null });
  assert.equal(periodRange('90d', '2025-05-01', '2025-04-02').from, '2025-04-02'); // clamped to the first date
  assert.equal(periodRange('nonsense', '2026-09-11', '2025-04-02').preset, 'nonsense');
});

test('monthsNeeded covers the range and its comparison', () => {
  assert.deepEqual(monthsNeeded(periodRange('30d', '2026-09-11', '2025-04-02')), ['2025-08', '2025-09', '2026-08', '2026-09']);
});

test('classify: L7 is a public level since October 2026; only L7 sessions named as events are events', () => {
  assert.equal(classify({ area: 'reef', level: 7, capacity: 12, blocked: false, name: 'L7 - Turns to Barrels' }), 'surf');
  assert.equal(classify({ area: 'reef', level: 7, capacity: 15, blocked: false, name: 'L7 - Ocean T (T3)' }), 'surf');
  assert.equal(classify({ area: 'reef', level: 7, capacity: 16, blocked: false, name: 'Special Private Event' }), 'event');
  assert.equal(classify({ area: 'reef', level: 7, capacity: 16, blocked: false, name: 'אירוע סגור' }), 'event');
  assert.equal(classify({ area: 'reef', level: 7, capacity: 16, blocked: false }), 'surf');
  assert.equal(classify({ area: 'reef', level: 6, capacity: 16, blocked: false, name: 'Event night' }), 'surf');
});

test('pastDay: a recorded day in the schedule\'s shape, with hidden bookings and removed sessions kept apart', () => {
  const row = over => ({ id: 1, date: '2026-07-14', start: '08:00', end: '09:00', name: 'L4', level: 4, area: 'reef', side: 'right', kind: 'surf', capacity: 18, booked: 5, final: true, pace: [], ...over });
  const month = {
    month: '2026-07',
    closed: [{ date: '2026-07-15', text: 'תחזוקה' }],
    sessions: [
      row(),
      row({ id: 2, start: '19:00', end: '20:30', booked: 20 }), // overbooked
      row({ id: 3, start: '07:00', end: '08:00', kind: 'cancelled', capacity: 0, booked: 0 }),
      row({ id: 4, start: '06:00', end: '07:00', kind: 'removed' }),
      row({ id: -1, start: '05:00', end: '06:00', kind: 'hidden', name: 'קייטנות', capacity: 24, booked: 22 }),
      row({ id: 9, date: '2026-07-16' }),
    ],
  };
  const day = pastDay('2026-07-14', month);
  assert.deepEqual([day.date, day.open, day.close, day.closed], ['2026-07-14', '07:00', '20:30', null]);
  assert.deepEqual(day.sessions.map(s => [s.id, s.booked, s.spotsLeft]), [[1, 5, 13], [2, 20, 0], [3, 0, 0]]);
  assert.deepEqual(day.hidden.map(s => s.id), [-1]);
  assert.equal(day.removed, 1);
  // just after midnight: a row that isn't final and had left the schedule never ran
  const night = { ...month, sessions: [row({ final: false }), row({ id: 5, start: '06:00', end: '07:00', final: false })] };
  const yesterday = pastDay('2026-07-14', night, [{ id: 1 }]);
  assert.deepEqual([yesterday.open, yesterday.sessions.length, yesterday.removed], ['08:00', 1, 1]);
  assert.equal(pastDay('2026-07-14', night).sessions.length, 2);
  assert.deepEqual(pastDay('2026-07-15', month), { date: '2026-07-15', open: null, close: null, closed: 'תחזוקה', sessions: [], hidden: [], removed: 0 });
});
