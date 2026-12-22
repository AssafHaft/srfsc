// Page glue: loads the data, keeps UI state, renders the schedule and analysis tabs, runs the refresh button.
import { CODE_HASH, CONFIG, PRICES } from './config.js';
import { CODE_LENGTH, checkCode, codeFrom } from './lib/gate.mjs';
import { HE_DAYS, addDays, dayOfWeek, formatAge, israelTime, israelToday, monthsBetween, shortDate } from './lib/time.mjs';
import { isStale } from './lib/stale.mjs';
import { RefreshError, refresh } from './lib/refresh.mjs';
import { renderDay, renderHeading, renderLevelChips, renderMonth, renderWeek } from './lib/render.mjs';
import { clampDate, mergeDays, monthsForPage, pageDates, stepDate } from './lib/paging.mjs';
import { DEFAULT_PERIOD, PERIODS, expandMonth, monthsNeeded, periodRange } from './lib/history.mjs';
import { analyse } from './lib/analytics.mjs';
import { insights } from './lib/insights.mjs';
import { compareNote, renderAnalysis, renderPeriods } from './lib/render-analysis.mjs';

const TOKEN_KEY = 'srfsc.githubToken';
const LEVELS_KEY = 'srfsc.levels';
const PERIOD_KEY = 'srfsc.period';
const VIEWS = ['day', 'week', 'month'];
const ANALYSIS = 'analysis';
const HISTORY_URL = 'data/history/';
const STEP_LABELS = {
  day: ['היום הקודם', 'היום הבא'],
  week: ['השבוע הקודם', 'השבוע הבא'],
  month: ['החודש הקודם', 'החודש הבא'],
};
const $ = selector => document.querySelector(selector);

// localStorage can throw (private mode, blocked storage); the page must still work.
const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch { /* ignore */ }
  },
};

function initialView() {
  const fromHash = location.hash.slice(1);
  if (VIEWS.includes(fromHash)) return fromHash;
  return window.matchMedia('(max-width: 719px)').matches ? 'day' : 'week';
}

function savedLevels() {
  try {
    return new Set(JSON.parse(store.get(LEVELS_KEY) ?? '[]').map(Number));
  } catch {
    return new Set();
  }
}

function savedPeriod() {
  const period = store.get(PERIOD_KEY);
  return period && Object.hasOwn(PERIODS, period) ? period : DEFAULT_PERIOD;
}

const state = {
  schedule: null,
  tab: location.hash === `#${ANALYSIS}` ? ANALYSIS : 'schedule',
  view: initialView(),
  day: null, // the date the schedule is on; null follows today, past midnight too
  levels: savedLevels(),
  showPast: false,
  refreshing: false,
  period: savedPeriod(),
  heatMetric: 'occupancy',
  trendMetric: 'occupancy',
  history: { index: null, months: new Map(), status: 'idle' }, // status: idle | loading | ready | error
};

function context() {
  const now = new Date();
  const today = israelToday(now);
  return { today, now: israelTime(now), day: state.day ?? today, levels: state.levels, showPast: state.showPast };
}

/** How far the schedule goes: from the first recorded day to the last published one. */
function limits() {
  const today = israelToday();
  const { publishedThrough } = state.schedule;
  return { today, first: state.history.index?.first ?? null, last: publishedThrough > today ? publishedThrough : today, publishedThrough };
}

/** Puts the schedule on a date; today is kept as null so it moves on with the clock. */
function goTo(date) {
  state.day = date === israelToday() ? null : date;
  state.showPast = false;
  retryHistory();
}

/** Moving on after a failed load tries again instead of repeating the error. */
function retryHistory() {
  if (state.history.status === 'error') state.history.status = 'idle';
}

function renderFreshness() {
  const { fetchedAt, publishedThrough } = state.schedule;
  $('#fresh-main').textContent = `עודכן ${formatAge(fetchedAt)}`;
  $('#fresh-sub').textContent = publishedThrough
    ? `הלוח פורסם עד יום ${HE_DAYS[dayOfWeek(publishedThrough)]}, ${shortDate(publishedThrough)}`
    : 'הפארק עוד לא פרסם סשנים';
  $('#stale').hidden = !isStale(fetchedAt);
}

// ---------- analysis tab ----------

const currentRange = () => periodRange(state.period, israelToday(), state.history.index?.first ?? null);

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Months the page on screen reads from the history: the analysed period, or the past days shown. */
function neededMonths() {
  if (state.tab === ANALYSIS) return monthsNeeded(currentRange());
  const { day } = context();
  return monthsForPage(pageDates(state.view, day, limits()), limits());
}

/** Those the history has and we haven't loaded; null while the index itself is missing. */
function missingMonths() {
  const { index, months } = state.history;
  if (!index) return null;
  return neededMonths().filter(m => index.months.includes(m) && !months.has(m));
}

const monthRequests = new Map(); // in flight, so a month being read ahead is never fetched twice

function fetchMonth(month) {
  if (!monthRequests.has(month)) {
    monthRequests.set(month, fetchJson(`${HISTORY_URL}${month}.json`)
      .then(file => { state.history.months.set(month, expandMonth(file)); })
      .finally(() => monthRequests.delete(month)));
  }
  return monthRequests.get(month);
}

/** Reads the month before the ones on screen, so going further back doesn't wait. */
function readAhead() {
  const { index, months } = state.history;
  const [earliest] = neededMonths();
  const before = index.months[index.months.indexOf(earliest) - 1];
  if (before && !months.has(before)) fetchMonth(before).catch(() => {}); // if it matters, the page asks again
}

async function loadHistory() {
  const h = state.history;
  h.status = 'loading';
  try {
    h.index ??= await fetchJson(`${HISTORY_URL}index.json`);
    await Promise.all(missingMonths().map(fetchMonth));
    h.status = 'ready';
  } catch {
    h.status = 'error';
  }
  render();
}

function renderAnalysisTab() {
  $('#compare-note').textContent = '';
  const h = state.history;
  $('#history-error').hidden = h.status !== 'error';
  if (h.status === 'error') {
    $('#view').innerHTML = '';
    return;
  }
  const missing = missingMonths();
  if (missing === null || missing.length) {
    $('#view').innerHTML = '<p class="empty">טוען היסטוריה…</p>';
    if (h.status !== 'loading') loadHistory();
    return;
  }
  const range = currentRange();
  const months = [...h.months.values()];
  const model = analyse({
    rows: months.flatMap(m => m.sessions),
    closed: months.flatMap(m => m.closed),
    range,
    levels: state.levels,
    prices: PRICES,
    schedule: state.schedule,
    now: new Date(),
    index: h.index,
  });
  $('#compare-note').innerHTML = compareNote(range);
  $('#view').innerHTML = renderAnalysis(model, insights(model), { heatMetric: state.heatMetric, trendMetric: state.trendMetric });
}

/** History files the refresh button re-reads: the index and the months holding the last 3 days' final counts. */
function historyPaths() {
  const today = israelToday();
  const months = monthsBetween(addDays(today, -3), addDays(today, -1));
  return [`${CONFIG.historyPath}/index.json`, ...months.map(m => `${CONFIG.historyPath}/${m}.json`)];
}

/** Takes the history files a refresh brought back. Returns false if any of them failed. */
function takeHistory(extras) {
  const h = state.history;
  let ok = true;
  for (const [path, file] of Object.entries(extras)) {
    if (file === null) ok = false;
    else if (path.endsWith('/index.json')) h.index = file;
    else h.months.set(file.month, expandMonth(file));
  }
  return ok;
}

// ---------- schedule tab ----------

function renderScheduleTab() {
  const ctx = context();
  const range = limits();
  const h = state.history;
  const dates = pageDates(state.view, ctx.day, range);
  const missing = missingMonths();
  const lacking = missing === null ? monthsForPage(dates, range).length > 0 : missing.length > 0;
  ctx.loading = lacking && h.status !== 'error';
  $('#history-error').hidden = !(lacking && h.status === 'error');
  // the index alone (a small file) tells how far back the arrows may go
  if (h.status !== 'loading' && h.status !== 'error' && (missing === null || missing.length)) loadHistory();
  else if (!lacking && state.day && h.index) readAhead();

  const schedule = mergeDays(state.schedule, h.months, dates, range);
  $('#heading').innerHTML = renderHeading(state.view, schedule, ctx);
  document.querySelectorAll('.nav [data-step]').forEach(b => {
    const n = Number(b.dataset.step);
    b.disabled = stepDate(state.view, ctx.day, n, range) === null;
    b.setAttribute('aria-label', STEP_LABELS[state.view][n < 0 ? 0 : 1]);
  });
  const jump = $('#jump-date');
  jump.min = range.first ?? '';
  jump.max = range.last;
  jump.value = ctx.day;

  // a page of only past days waits for its history; pages with upcoming days show those meanwhile
  if (lacking && dates.at(-1) < ctx.today) {
    $('#view').innerHTML = ctx.loading ? '<p class="empty">טוען היסטוריה…</p>' : '';
    return;
  }
  $('#view').innerHTML = state.view === 'week' ? renderWeek(schedule, ctx)
    : state.view === 'month' ? renderMonth(schedule, ctx)
      : renderDay(schedule, ctx.day, ctx);
}

function step(n) {
  const next = stepDate(state.view, context().day, n, limits());
  if (next === null) return;
  goTo(next);
  render();
}

// ---------- rendering ----------

function render() {
  if (!state.schedule) return;
  const analysis = state.tab === ANALYSIS;
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  $('#view-seg').hidden = analysis;
  $('#view-head').hidden = analysis;
  $('#period-seg').hidden = !analysis;
  $('#compare-note').hidden = !analysis;
  $('#period-seg').innerHTML = renderPeriods(state.period);
  $('#levels').innerHTML = renderLevelChips(state.levels);
  if (analysis) renderAnalysisTab();
  else renderScheduleTab();
  renderFreshness();
}

async function load() {
  try {
    const res = await fetch('data/schedule.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.schedule = await res.json();
    $('#load-error').hidden = true;
    render();
  } catch {
    $('#load-error').hidden = false;
    $('#view-head').hidden = true;
    $('#view').innerHTML = '';
  }
}

function setView(view) {
  state.view = view;
  state.tab = 'schedule';
  history.replaceState(null, '', `#${view}`);
}

function setTab(tab) {
  state.tab = tab;
  retryHistory();
  history.replaceState(null, '', `#${tab === ANALYSIS ? ANALYSIS : state.view}`);
}

// ---------- refresh button ----------

const clockText = ms => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

function setButton(label, busy) {
  const button = $('#refresh');
  button.classList.toggle('is-busy', busy);
  button.querySelector('span').textContent = label;
}

function showMessage(text, url = null) {
  const box = $('#refresh-msg');
  box.replaceChildren(text);
  if (url) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'לפרטים ב־GitHub';
    box.append(' ', link);
  }
  box.hidden = !text;
}

const HINTS = {
  forbidden: 'בדקו שהטוקן מוגבל למאגר srfsc עם ההרשאות Actions: Read and write ו־Contents: Read-only.',
  network: 'נסו שוב בעוד רגע.',
  timeout: 'אפשר ללחוץ שוב על ״עדכון עכשיו״ בעוד כמה דקות.',
};

async function startRefresh() {
  if (state.refreshing) return;
  const token = store.get(TOKEN_KEY);
  if (!token) {
    openTokenPanel();
    return;
  }
  state.refreshing = true;
  showMessage('');
  setButton('מתחיל…', true);
  try {
    const { schedule, extras } = await refresh({
      token,
      config: CONFIG,
      extraPaths: historyPaths(),
      onStatus: ({ phase, elapsedMs }) =>
        setButton(phase === 'queued' ? 'ממתין בתור' : phase === 'running' ? `מעדכן… ${clockText(elapsedMs)}` : 'מתחיל…', true),
    });
    state.schedule = schedule;
    if (!takeHistory(extras)) showMessage('הלוח עודכן, הניתוח לא. נסו שוב בעוד כמה דקות.');
    $('#load-error').hidden = true;
    render();
  } catch (err) {
    if (err instanceof RefreshError && err.kind === 'unauthorized') {
      store.set(TOKEN_KEY, null);
      openTokenPanel('הטוקן פג תוקף או לא תקין. צרו טוקן חדש והדביקו אותו כאן.');
    } else if (err instanceof RefreshError) {
      showMessage(`${err.message}. ${HINTS[err.kind] ?? ''}`.trim(), err.url);
    } else {
      showMessage('העדכון נכשל מסיבה לא צפויה. נסו שוב.');
    }
  } finally {
    state.refreshing = false;
    setButton('עדכון עכשיו', false);
  }
}

function openTokenPanel(error = '') {
  $('#token-error').textContent = error;
  $('#token-error').hidden = !error;
  $('#token-input').value = '';
  $('#token-panel').showModal();
}

function saveToken() {
  const token = $('#token-input').value.trim();
  if (!token) {
    $('#token-error').textContent = 'הדביקו את הטוקן לפני השמירה.';
    $('#token-error').hidden = false;
    return;
  }
  store.set(TOKEN_KEY, token);
  $('#token-panel').close();
  startRefresh();
}

// ---------- events ----------

document.addEventListener('click', event => {
  const el = event.target.closest('[data-tab],[data-view],[data-day],[data-level],[data-step],[data-toggle-past],[data-period],[data-heat-metric],[data-trend-metric],[data-jump],[data-action]');
  if (!el) return;
  const d = el.dataset;
  if (d.action === 'refresh') return startRefresh();
  if (d.action === 'reload') return load();
  if (d.action === 'save-token') return saveToken();
  if (d.action === 'close-token') return $('#token-panel').close();
  if (d.jump) return document.getElementById(`a-${d.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (!state.schedule) return;
  if (d.action === 'reload-history') {
    retryHistory();
  } else if (d.action === 'today') {
    goTo(israelToday());
  } else if (d.tab) {
    setTab(d.tab);
  } else if (d.view) {
    setView(d.view);
  } else if (d.day) {
    goTo(d.day);
    setView('day');
  } else if (d.level !== undefined) {
    const level = Number(d.level);
    if (state.levels.has(level)) state.levels.delete(level);
    else state.levels.add(level);
    store.set(LEVELS_KEY, JSON.stringify([...state.levels]));
  } else if (d.step) {
    return step(Number(d.step));
  } else if ('togglePast' in d) {
    state.showPast = !state.showPast;
  } else if (d.period) {
    state.period = d.period;
    store.set(PERIOD_KEY, d.period);
  } else if (d.heatMetric) {
    state.heatMetric = d.heatMetric;
  } else if (d.trendMetric) {
    state.trendMetric = d.trendMetric;
  }
  render();
});

// The date input covers its button: a tap opens the phone's own picker, and showPicker does it on desktop.
$('#jump-date').addEventListener('click', event => {
  try { event.target.showPicker(); } catch { /* the browser opens it by itself, or the date can be typed */ }
});

$('#jump-date').addEventListener('change', event => {
  const { value } = event.target;
  if (!state.schedule || value < '2000') return; // cleared, or a year that's still being typed
  goTo(clampDate(value, limits()));
  render();
});

// Arrow keys do what the arrows on screen do: left is ahead and right is back, as Hebrew reads.
document.addEventListener('keydown', event => {
  const n = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
  if (!n || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (!state.schedule || state.tab === ANALYSIS || $('#token-panel').open) return;
  const scroller = event.target.closest?.('.week-scroll');
  if (scroller && scroller.scrollWidth > scroller.clientWidth) return; // the keys scroll a week wider than the screen
  event.preventDefault();
  step(n);
});

window.addEventListener('hashchange', () => {
  const hash = location.hash.slice(1);
  if (hash === ANALYSIS && state.tab !== ANALYSIS) {
    state.tab = ANALYSIS;
    render();
  } else if (VIEWS.includes(hash) && (hash !== state.view || state.tab !== 'schedule')) {
    state.view = hash;
    state.tab = 'schedule';
    render();
  }
});

function tick() {
  if (!state.schedule) return;
  if (state.tab === ANALYSIS) return renderFreshness(); // the analysis doesn't change by the minute; keep the page still
  const scrollLeft = document.querySelector('.week-scroll')?.scrollLeft;
  render();
  const scroller = document.querySelector('.week-scroll');
  if (scrollLeft !== undefined && scroller) scroller.scrollLeft = scrollLeft;
}

// ---------- code screen ----------

// Asked on every visit; the page fetches nothing until the code is right.
function unlock() {
  $('#gate').remove();
  $('.wrap').hidden = false;
  setInterval(tick, 60000); // keeps "now", finished sessions and "updated N minutes ago" current
  load();
}

$('#gate-input').addEventListener('input', async event => {
  const input = event.target;
  const code = codeFrom(input.value);
  input.value = code;
  $('#gate-error').hidden = true;
  if (code.length < CODE_LENGTH) return;
  if (await checkCode(code, CODE_HASH)) return unlock();
  input.value = '';
  $('#gate-error').hidden = false;
  input.classList.remove('is-wrong');
  void input.offsetWidth; // restart the shake on a second wrong code
  input.classList.add('is-wrong');
});
$('#gate-input').focus();
