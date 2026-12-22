// Moving through the schedule: which dates a page shows, where the arrows lead, and which history
// files a page needs. Pure functions over ISO dates; no DOM here.
// `limits` is { today, first, last, publishedThrough }: the first recorded date (null until the
// history index has loaded), the last date worth showing, and the park's last published date.
import { addDays, dayOfWeek, daysBetween, monthsBetween } from './time.mjs';
import { pastDay } from './history.mjs';

const monthOf = date => date.slice(0, 7);
const daysIn = (from, to) => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
const monthEnd = month => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);
};
const shiftMonth = (month, n) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1, 12)).toISOString().slice(0, 7);
};

/**
 * The dates on the page that holds `date`.
 * Week: blocks of 7 days counted from today, so the first page always opens with today and every
 * other page is entirely past or entirely upcoming.
 * Month: the calendar month in full Sunday–Saturday weeks. This month's page runs on through the
 * last published day, so near the end of a month everything published is still on one page.
 */
export function pageDates(view, date, { today, publishedThrough }) {
  if (view === 'day') return [date];
  if (view === 'week') {
    const start = addDays(today, 7 * Math.floor(daysBetween(today, date) / 7));
    return daysIn(start, addDays(start, 6));
  }
  const month = monthOf(date);
  const first = `${month}-01`;
  let last = monthEnd(month);
  if (month === monthOf(today) && publishedThrough > last) last = publishedThrough;
  return daysIn(addDays(first, -dayOfWeek(first)), addDays(last, 6 - dayOfWeek(last)));
}

/** `date` moved into first..last. */
export const clampDate = (date, { first, last }) => (first && date < first ? first : date > last ? last : date);

/** The date one page back (n = −1) or ahead (n = 1), or null when there's nothing more that way. */
export function stepDate(view, date, n, limits) {
  const { today, first, last } = limits;
  if (view === 'month') {
    const month = shiftMonth(monthOf(date), n);
    if ((first && month < monthOf(first)) || month > monthOf(last)) return null;
    if (month === monthOf(today)) return today;
    const end = monthEnd(month);
    const same = `${month}-${date.slice(8)}`;
    return clampDate(same > end ? end : same, limits);
  }
  const page = pageDates(view, date, limits);
  if (n < 0 ? first && page[0] <= first : page.at(-1) >= last) return null;
  const next = clampDate(addDays(date, n * page.length), limits);
  return pageDates(view, next, limits).includes(today) ? today : next;
}

/** Months whose history files a page needs: those of its past days, from the first recorded day on. */
export function monthsForPage(dates, { today, first }) {
  const from = first && dates[0] < first ? first : dates[0];
  const yesterday = addDays(today, -1);
  const to = dates.at(-1) < yesterday ? dates.at(-1) : yesterday;
  return from <= to ? monthsBetween(from, to) : [];
}

/**
 * The schedule with a page's past days filled in from the history (`months`: month → expanded file).
 * Today and later always come from the schedule. A past day whose month isn't loaded is left out,
 * so the page never says "no sessions" about a day it hasn't read.
 */
export function mergeDays(schedule, months, dates, { today, first }) {
  const past = dates
    .filter(d => d < today && (!first || d >= first) && months.has(monthOf(d)))
    .map(d => pastDay(d, months.get(monthOf(d)), schedule.days.find(s => s.date === d)?.sessions));
  return { ...schedule, days: [...past, ...schedule.days.filter(d => d.date >= today)] };
}
