# SRF Park TLV session board

A glanceable Hebrew schedule of surf sessions at [SRF Park TLV](https://www.srfparktlv.co.il/sessions/?zone=reef-right%7Creef-left%7Cbay): opening hours, the wave level of every session, and spots left on each side, with today always front and centre. The arrows (on screen or on the keyboard) and the date picker move by day, week or month, back to the first recorded session on 2.4.2025. A second tab, "ניתוח", analyses the park's history: occupancy, strong and weak slots, trends, fill speed and the sessions at risk in the next two days.

- Site: https://assafhaft.github.io/srfsc/
- Design: [schedule](docs/superpowers/specs/2026-09-10-surf-schedule-design.md), [analysis](docs/superpowers/specs/2026-09-11-schedule-analysis-design.md), [CMS import](docs/superpowers/specs/2026-09-12-cms-import-design.md), [going back in the schedule](docs/superpowers/specs/2026-12-22-schedule-backlog-design.md)

## How it works

GitHub Actions runs every half hour (06:17–23:47 Israel time) and whenever someone presses "עדכון עכשיו" on the page:

1. `scraper/scrape.mjs` reads the park's schedule API and writes `site/data/schedule.json`.
2. `scraper/update-history.mjs` records that snapshot into the monthly history files in `site/data/history/`, and takes the park's final counts for the last 3 days.
3. The workflow commits `site/data/` and deploys `site/` to GitHub Pages.

The schedule shows today and later from `schedule.json`, and every past day from the history files, which it loads only when someone goes back. Upcoming days show spots left; past days show how many people booked. Days with nothing in the history say so ("אין סשנים רשומים") rather than guess why.

The page is static HTML and JavaScript with no build step and no dependencies. The analysis tab computes everything in the browser from the history files, and revenue figures are estimates at the list prices in `site/config.js`.

History from 1.5.2025 to 3.11.2026 also holds imports of the park's management-system (CMS) export. Public sessions carry its booked counts, and bookings the public schedule never showed (groups, camps, events, private lessons, clubs, courses) are stored by category only, never by name. The analysis tab shows them in their own section.

To add a newer export, start it on or before the day after the last import ended (the coverage is in `site/data/history/index.json` under `cms`), end it yesterday at the latest, and run `npm run import-cms -- <file.xlsx> --dry-run`, then again without `--dry-run`. Days that overlap the last import are re-paired, not added twice. Never commit the .xlsx: it holds customers' names.

L7 is a public wave level since October 2026 ("L7 - Turns to Barrels", "L7 - Ocean T"). Before that, L7 held only internal special events, so an L7 session counts as an event only when its name says so ("Event", "אירוע"). L7 is priced at ₪425 (`reefL7` in `site/config.js`).

The page opens on a 6-digit code screen, asked on every visit. It's a curtain, not a lock: the site, its code and its data files stay public, so it only keeps out people who open the link. The code is stored only as a SHA-256 hash, `CODE_HASH` in `site/config.js`, which also says how to change it.

## Working on it

Needs Node 20 or newer. There's nothing to install.

```bash
npm test               # all unit tests (node --test)
npm run scrape         # fetch the live schedule into site/data/schedule.json
npm run update-history # record it into site/data/history/
npm run update         # both of the above
npm run backfill       # one-time: import every past session the park still serves (about 5 minutes)
npm run import-cms -- <file.xlsx> [--dry-run]  # merge a CMS export that continues the last one (refuses one it already holds)
npm run serve          # preview the site at http://localhost:8000/
```

## One-time setup

Do steps 1 and 2 before merging into `main` — the merge runs the workflow, and it fails at the Pages step if Pages isn't enabled yet.

1. Make the repo public: Settings → General → Danger Zone → Change visibility.
2. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
3. Actions tab → **Update schedule** → **Run workflow** (or wait for the next scheduled run).
4. For the refresh button, create a fine-grained token: GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
   - Repository access: **Only select repositories → srfsc**
   - Permissions: **Actions: Read and write**, **Contents: Read-only**

   Paste it into the page the first time you press "עדכון עכשיו". It's stored only in that browser.

## More reliable snapshots (optional)

GitHub often skips scheduled runs, and the fill-speed charts are only as good as the snapshots behind them. A free cron service can start the same workflow the refresh button does:

1. Create another fine-grained token, limited to **srfsc**, with **Actions: Read and write** only.
2. At a service such as [cron-job.org](https://cron-job.org), create a job that runs every 30 minutes:
   - URL: `https://api.github.com/repos/AssafHaft/srfsc/actions/workflows/update.yml/dispatches`
   - Method: `POST`
   - Headers: `Authorization: Bearer <the token>`, `Accept: application/vnd.github+json`
   - Body: `{"ref":"main"}`

The token then lives at that service, so keep it limited to this repo and Actions, and give it an expiry.

## If the park blocks GitHub's servers

The scraper is standalone, so it can run on your own computer instead:

1. Settings → Secrets and variables → Actions → Variables → add `SCRAPE_IN_ACTIONS` = `false`. The workflow then only deploys what's committed.
2. Run these every half hour on your computer (for example with Windows Task Scheduler):

   ```bash
   npm run update
   git add site/data
   git commit -m "data: update schedule"
   git push
   ```

The refresh button won't be able to scrape in this mode; it will just redeploy.
