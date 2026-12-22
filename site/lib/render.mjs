// HTML for the week, month and day views (spec sections 6–7). Pure functions returning strings.
// Everything that comes from the park is escaped before it reaches the HTML.
//
// ctx: { today: "YYYY-MM-DD", now: "HH:MM", levels: Set<number>, showPast: boolean,
//        day: the date the page is on (default today), loading: past days are still being read }
// Upcoming days show spots left; days before today show how many people booked.
import { HE_DAYS, HE_DAYS_SHORT, dayOfWeek, minutes, shortDate } from './time.mjs';
import {
  dayRows, daySummary, displayName, groupBlocks, hiddenRows, hourRange, isNow, isPast,
  layoutBlocks, monthTitle, reefLines,
} from './schedule.mjs';
import { pageDates } from './paging.mjs';

export const HOUR_PX = 56;
export const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7];

export const escapeHtml = value =>
  String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const cls = (...names) => names.filter(Boolean).join(' ');
const range = (a, b) => `<span class="ltr num">${a}–${b}</span>`;
const dayOf = (schedule, date) => schedule.days.find(d => d.date === date);
const unpublished = (schedule, date) => !schedule.publishedThrough || date > schedule.publishedThrough;
const datesOf = (view, schedule, ctx) => pageDates(view, ctx.day ?? ctx.today, { today: ctx.today, publishedThrough: schedule.publishedThrough });
const closedText = reason => (reason === 'סגור' ? 'סגור' : `סגור: ${escapeHtml(reason)}`);
const NOT_RECORDED = 'אין סשנים רשומים';
const filteredOut = (sessions, levels) => levels.size > 0 && sessions.every(s => !levels.has(s.level));

export const chip = level => `<span class="chip lv${level}">${level === 0 ? 'Bay' : `L${level}`}</span>`;

export function spot(spotsLeft) {
  if (spotsLeft === null || spotsLeft === undefined) return '<span class="spot none">–</span>';
  if (spotsLeft === 0) return '<span class="spot full">מלא</span>';
  return `<span class="spot num${spotsLeft <= 3 ? ' few' : ''}">${spotsLeft}</span>`;
}

/** A past session's number: how many booked (`of`: out of how many), or why there's no number. */
export function taken(session, { of = false } = {}) {
  if (!session) return spot(null);
  if (session.kind === 'cancelled') return '<span class="spot full">בוטל</span>';
  if (session.kind === 'blocked' && !session.booked) return '<span class="spot full">חסום</span>';
  return `<span class="spot num${of ? ' ltr' : ''}">${session.booked}${of ? `<small>/${session.capacity}</small>` : ''}</span>`;
}

const spotsOf = session => spot(session?.spotsLeft);
const pier = (right, left) => `<span class="pier">${right}<i class="pier-line"></i>${left}</span>`;

/** The level filter buttons (Bay, L1–L7). */
export function renderLevelChips(levels) {
  const buttons = LEVELS.map(l =>
    `<button class="lv-toggle" data-level="${l}" aria-pressed="${levels.has(l)}" aria-label="${l ? `רמה ${l}` : 'Bay'}">${chip(l)}</button>`);
  return `<span class="levels-label">סינון לפי רמה</span>${buttons.join('')}`;
}

function openLine(schedule, date, today) {
  const day = dayOf(schedule, date);
  if (day?.closed) return 'סגור';
  if (day?.open) return `פתוח ${range(day.open, day.close)}`;
  if (date < today) return day ? NOT_RECORDED : '';
  return unpublished(schedule, date) ? 'טרם פורסם' : 'אין סשנים';
}

// ---------- heading (the title beside the arrows) ----------

const CURRENT = { day: 'היום', week: 'השבוע הקרוב', month: 'החודש' };

function dayHeading(schedule, date, ctx) {
  const day = dayOf(schedule, date);
  const past = date < ctx.today;
  const rows = dayRows(day?.sessions ?? []);
  const finished = rows.filter(r => isPast(r, date, ctx.today, ctx.now));
  const { freeSpots, booked } = daySummary(day);
  const hidden = (day?.hidden ?? []).reduce((n, s) => n + s.booked, 0);
  const open = day?.closed ? closedText(day.closed)
    : day?.open ? `פתוח ${range(day.open, day.close)}`
      : past ? (day ? `${NOT_RECORDED} ביום הזה` : ctx.loading ? 'טוען…' : '')
        : unpublished(schedule, date) ? 'הלוח עוד לא פורסם' : 'אין סשנים ביום הזה';
  const sub = past ? [rows.length ? `${booked} נרשמו` : '', hidden ? `${hidden} בהזמנות סגורות` : ''].filter(Boolean).join(' · ')
    : rows.length ? `${freeSpots} מקומות פנויים` : '';
  const toggle = finished.length
    ? `<button class="past-toggle" data-toggle-past>${ctx.showPast ? 'הסתרת' : 'הצגת'} ${finished.length} סשנים שכבר הסתיימו</button>`
    : '';
  const year = past && date.slice(0, 4) !== ctx.today.slice(0, 4) ? `.${date.slice(0, 4)}` : '';
  return `<h2 class="dd">${HE_DAYS[dayOfWeek(date)]} <span class="num">${shortDate(date)}${year}</span></h2>`
    + `<div class="open">${open}</div>${sub ? `<div class="sub num">${sub}</div>` : ''}${toggle}`;
}

/** The page's title: which day, week or month this is, and the way back to today from any other page. */
export function renderHeading(view, schedule, ctx) {
  const date = ctx.day ?? ctx.today;
  const dates = datesOf(view, schedule, ctx);
  const current = view === 'month' ? date.slice(0, 7) === ctx.today.slice(0, 7) : dates.includes(ctx.today);
  const kicker = current
    ? `<div class="kicker">${CURRENT[view]}</div>`
    : '<button class="kicker back" data-action="today">חזרה להיום</button>';
  if (view === 'day') return kicker + dayHeading(schedule, date, ctx);
  if (view === 'month') return `${kicker}<h2 class="dd">${monthTitle([date])}</h2>`;
  return `${kicker}<h2 class="dd">${range(shortDate(dates[0]), shortDate(dates.at(-1)))}</h2><div class="sub">${monthTitle(dates)}</div>`;
}

// ---------- week ----------

function weekBlock(block, date, fromHour, ctx) {
  const top = ((minutes(block.start) - fromHour * 60) / 60) * HOUR_PX + 2;
  const height = ((minutes(block.end) - minutes(block.start)) / 60) * HOUR_PX - 4;
  const position = `inset-inline-start:calc(${block.x0}% + 3px);inset-inline-end:calc(${100 - block.x1}% + 3px)`;
  const cell = date < ctx.today ? taken : spotsOf;
  let lines;
  let dense = 0;
  if (block.area === 'bay') {
    lines = `<div class="bay-spots">${block.sessions.map(s => `<div class="sess">${cell(s)}</div>`).join('')}</div>`;
  } else {
    const sides = reefLines(block);
    if (sides.length > 1) dense = sides.length;
    lines = sides.map(({ right, left, shared }) => (shared
      ? `<div class="sess">${chip((right ?? left).level)}${pier(cell(right), cell(left))}</div>`
      : `<div class="sess">${chip(right.level)}${cell(right)}<i class="pier-line"></i>${chip(left.level)}${cell(left)}</div>`)).join('');
  }
  const past = block.sessions.every(s => isPast(s, date, ctx.today, ctx.now));
  const title = `${block.start}–${block.end} ${block.sessions.map(s => s.name).join(' / ')}`;
  const classes = cls('blk', block.area === 'bay' && 'bay', dense && 'dense', past && 'past', filteredOut(block.sessions, ctx.levels) && 'off');
  return `<div class="${classes}" style="top:${top}px;height:${height}px;${position}${dense ? `;--lines:${dense}` : ''}" title="${escapeHtml(title)}"><span class="bt">${range(block.start, block.end)}</span>${lines}</div>`;
}

function legend(past) {
  const numbers = past
    ? `<span><span class="sess">${chip(5)}${pier(spot(14), spot(9))}</span>כמה נרשמו בריף ימין ובריף שמאל</span>`
    : `<span><span class="sess">${chip(5)}${pier(spot(8), spot(6))}</span>מקומות פנויים בריף ימין ובריף שמאל</span>
    <span>${spot(2)}נותרו מקומות אחרונים</span>
    <span>${spot(0)}אין מקומות פנויים</span>`;
  return `<div class="legend">
    ${numbers}
    <span><i class="bay-swatch"></i>בלוק חולי הוא שיעור ב־Bay</span>
    <span>גובה הבלוק הוא משך הסשן</span>
  </div>`;
}

export function renderWeek(schedule, ctx) {
  const dates = datesOf('week', schedule, ctx);
  const days = dates.map(d => dayOf(schedule, d));
  const { from, to } = hourRange(days);
  const hours = to - from;
  let html = '<div class="week-scroll"><div class="week"><div class="corner"></div>';
  for (const date of dates) {
    const today = date === ctx.today;
    html += `<button class="${cls('dh', today && 'is-today')}" data-day="${date}"><span class="dn">${today ? 'היום' : HE_DAYS[dayOfWeek(date)]}</span><span class="dd num">${shortDate(date)}</span><span class="hrs">${openLine(schedule, date, ctx.today)}</span></button>`;
  }
  html += `<div class="hours">${Array.from({ length: hours }, (_, i) => `<div class="num">${String(from + i).padStart(2, '0')}:00</div>`).join('')}</div>`;
  dates.forEach((date, i) => {
    const today = date === ctx.today;
    let column = Array.from({ length: hours }, (_, h) => `<i class="gl" style="top:${h * HOUR_PX}px"></i>`).join('');
    column += layoutBlocks(groupBlocks(days[i]?.sessions ?? [])).map(b => weekBlock(b, date, from, ctx)).join('');
    const nowMinutes = minutes(ctx.now);
    if (today && nowMinutes >= from * 60 && nowMinutes <= to * 60) {
      column += `<div class="now" style="top:${((nowMinutes - from * 60) / 60) * HOUR_PX}px"><span>עכשיו</span></div>`;
    }
    html += `<div class="${cls('col', today && 'is-today')}" style="height:${hours * HOUR_PX}px">${column}</div>`;
  });
  return `${html}</div></div>${legend(dates.at(-1) < ctx.today)}`;
}

// ---------- month ----------

export function renderMonth(schedule, ctx) {
  const dates = datesOf('month', schedule, ctx);
  const month = (ctx.day ?? ctx.today).slice(0, 7);
  let html = '<div class="month">';
  html += HE_DAYS.map((name, i) => `<div class="mh"><span class="l">${name}</span><span class="s">${HE_DAYS_SHORT[i]}</span></div>`).join('');
  for (const date of dates) {
    const day = dayOf(schedule, date);
    const today = date === ctx.today;
    const hasSessions = (day?.sessions.length ?? 0) > 0;
    const past = date < ctx.today;
    const { freeSpots, booked, levels } = daySummary(day);
    const bookedLine = `<span class="free num">${booked} נרשמו</span>`;
    let kind = '';
    let body = '';
    if (past && !day) {
      kind = 'is-blank'; // before the first recorded day, or not read yet
    } else if (day?.closed) {
      kind = past ? 'is-closed is-past' : 'is-closed';
      body = `<span class="closed">סגור</span>${day.closed === 'סגור' ? '' : `<span class="meta">${escapeHtml(day.closed)}</span>`}${past && booked ? bookedLine : ''}`;
    } else if (!past && unpublished(schedule, date)) {
      kind = 'is-unpub';
      body = '<span class="meta">טרם פורסם</span>';
    } else if (hasSessions) {
      kind = past ? 'is-past' : '';
      body = `<span class="hrs">${range(day.open, day.close)}</span><span class="strip">${levels.map(l => `<i class="${cls(`lv${l}`, ctx.levels.size > 0 && !ctx.levels.has(l) && 'off')}"></i>`).join('')}</span>${past ? bookedLine : `<span class="free num">${freeSpots} פנויים</span>`}`;
    } else {
      kind = 'is-empty';
      body = `<span class="meta">${past ? NOT_RECORDED : 'אין סשנים'}</span>`;
    }
    // days of the neighbouring months step back, except upcoming ones on this month's page
    const outside = date.slice(0, 7) !== month && !(month === ctx.today.slice(0, 7) && !past);
    const label = date.endsWith('-01') ? shortDate(date) : String(Number(date.slice(8)));
    const top = `<span class="mc-top"><span class="dd num">${label}</span>${today ? '<span class="tag">היום</span>' : ''}</span>`;
    const classes = cls('mc', kind, outside && 'is-out', today && 'is-today');
    html += hasSessions || day?.closed || day?.hidden?.length
      ? `<button class="${classes}" data-day="${date}">${top}${body}</button>`
      : `<div class="${classes}">${top}${body}</div>`;
  }
  return `${html}</div>`;
}

// ---------- day ----------

function sideCell(session, label, past) {
  if (!session) return `<span class="side"><span class="side-l">${label}</span><span class="spot none">–</span></span>`;
  const taking = past ? session.booked : session.capacity - session.spotsLeft;
  const used = session.capacity ? Math.round((taking / session.capacity) * 100) : past ? 0 : 100;
  return `<span class="side"><span class="side-l">${label}</span><span class="bar"><i class="lv${session.level}" style="width:${Math.max(0, Math.min(100, used))}%"></i></span>${past ? taken(session, { of: true }) : spot(session.spotsLeft)}</span>`;
}

function dayRow(row, date, ctx) {
  const past = date < ctx.today;
  const name = displayName(row.main.name);
  const now = isNow(row, date, ctx.today, ctx.now);
  const sessions = row.area === 'bay' ? [row.main] : [row.right, row.left].filter(Boolean);
  const sides = row.area === 'bay'
    ? `<span class="sides bay">${sideCell(row.main, 'Bay', past)}</span>`
    : `<span class="sides">${sideCell(row.right, 'ימין', past)}${sideCell(row.left, 'שמאל', past)}</span>`;
  const classes = cls('row', isPast(row, date, ctx.today, ctx.now) && 'past', now && 'is-now', filteredOut(sessions, ctx.levels) && 'off');
  return `<div class="${classes}"><span class="time"><span class="st num">${row.start}</span><span class="en">עד <span class="num">${row.end}</span></span>${now ? '<span class="now-tag">עכשיו</span>' : ''}</span>${chip(row.main.level)}<span class="name">${escapeHtml(name.title)}${name.note ? `<small>${escapeHtml(name.note)}</small>` : ''}</span>${sides}</div>`;
}

/** Bookings the public schedule never showed (CMS import), under the day's own sessions. */
function hiddenList(day, ctx) {
  const rows = hiddenRows(day?.hidden ?? []);
  if (!rows.length) return '';
  const faded = ctx.levels.size > 0 && 'off'; // they carry no level, so any level filter fades them
  return `<h3 class="list-title">הזמנות סגורות <small>לא הופיעו בלוח הציבורי</small></h3><div class="list">${rows.map(r =>
    `<div class="${cls('row hid', faded)}"><span class="time"><span class="st num">${r.start}</span><span class="en">עד <span class="num">${r.end}</span></span></span>`
    + `<span class="name">${escapeHtml(r.name)}<small>${r.area === 'bay' ? 'Bay' : 'ריף'}</small></span><span class="spot num">${r.booked} <small>נרשמו</small></span></div>`).join('')}</div>`;
}

export function renderDay(schedule, date, ctx) {
  const day = dayOf(schedule, date);
  const past = date < ctx.today;
  const rows = dayRows(day?.sessions ?? []);
  const shown = ctx.showPast ? rows : rows.filter(r => !isPast(r, date, ctx.today, ctx.now));
  const hidden = hiddenList(day, ctx);
  const removed = day?.removed
    ? `<p class="foot">${day.removed === 1 ? 'סשן אחד הוסר' : `${day.removed} סשנים הוסרו`} מהלוח לפני שהתקיימו, או הוחלפו בסשן אחר.</p>`
    : '';
  if (!rows.length) {
    const why = day?.closed ? 'הפארק סגור ביום הזה.'
      : past ? `${NOT_RECORDED} ביום הזה.`
        : unpublished(schedule, date) ? 'הלוח ליום הזה עוד לא פורסם.' : 'אין סשנים ביום הזה.';
    return `<p class="empty">${why}</p>${hidden}${removed}`;
  }
  const booked = past ? ' · נרשמו' : '';
  return `<div class="list"><div class="row head" aria-hidden="true"><span></span><span></span><span></span><span class="sides"><span>ריף ימין${booked}</span><span>ריף שמאל${booked}</span></span></div>${
    shown.map(r => dayRow(r, date, ctx)).join('')}</div>${hidden}${removed}`;
}
