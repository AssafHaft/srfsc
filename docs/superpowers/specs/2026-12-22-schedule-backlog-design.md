# Going back and forth in the schedule

Amends the schedule design of 10.9.2026 (section 6, Views).

## What was asked

Arrows for weeks and months like the ones the day view had, and a backlog: every session kept and reachable, as far back as the data goes, with nothing made up and nothing else changed.

## What was already there

The history files hold every public session since 2.4.2025, and each update adds to them; only the analysis tab read them. So this is a change to the page. The scraper and the data files stay as they are.

## Pages

| View | A page | An arrow moves |
|---|---|---|
| Day | one day | 1 day |
| Week | 7 days, in blocks counted from today | 7 days |
| Month | the calendar month in full weeks; this month's page runs on through the last published day | 1 month |

- Weeks count from today, not from Sunday: the first page stays the next 7 days as before, and every other page is entirely past or entirely upcoming, so its numbers mean one thing.
- The three views share one date, so switching view stays on the same place. A page that holds today is on today, and follows it past midnight.
- The arrows stop at the first recorded day and the last published one (`site/lib/paging.mjs`).
- The calendar button jumps to any date with the browser's own picker. "חזרה להיום" replaces the "היום" line above the title on every other page. The arrow keys do what the arrows do: right is back, left is ahead.

## Where each day comes from

Today and later: `schedule.json`. Before today: the month's history file, loaded when a page needs it, with the month before it read ahead once someone goes back. The default day and week pages load only `history/index.json`.

## What a past day shows

- **Numbers:** how many booked, not spots left. The day view adds the capacity (`15/18`).
- **Cancelled** (capacity 0) shows "בוטל"; **blocked** with no bookings shows "חסום".
- **Removed** sessions (taken off or swapped by the park before they ran) aren't listed; the day view gives their number.
- **Hidden bookings** (CMS import) are listed under the day by category. The week and month views and their totals leave them out.
- **Closed** days show the park's reason, together with any bookings the history holds for that day.
- **Nothing recorded** shows "אין סשנים רשומים". The history doesn't say why, so neither does the page. A day that hasn't loaded, or is before the first record, shows only its date.

## Several sessions in one slot

The park sometimes lists two or three sessions on the same side at the same time (88 slots in the history on 22.12.2026, 118 rows). The page showed only the first pair. Now each has its own line in the week view and its own row in the day view.
