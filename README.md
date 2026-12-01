# NHL Goal Tracker — Real Games Edition

A website that maps **where every goal was actually scored from** in real NHL games.
Each goal is plotted on a to-scale rink using the NHL's official shot coordinates,
with the scorer, team, period, clock, shot type, strength, goalie, assists, score at
the time, and the **official NHL highlight embedded in the goal card** so you can watch
the play and compare it with the marker.

**No manual entry.** The app is read-only and built entirely from real game data.

## Included games

The shipped dataset contains **all 11 completed games from November 17, 2026** — 80 goals:

| Away | Home | Score | Venue |
| --- | --- | --- | --- |
| LAK | BOS | 3–0 | TD Garden |
| EDM | FLA | 5–2 | Amerant Bank Arena |
| CBJ | NYI | 1–5 | UBS Arena |
| BUF | PHI | 3–4 | Xfinity Mobile Arena |
| OTT | WPG | 2–1 | Canada Life Centre |
| WSH | TBL | 2–5 | Benchmark International Arena |
| TOR | CHI | 3–6 | United Center |
| ANA | STL | 6–8 | Enterprise Center |
| NSH | MIN | 3–7 | Grand Casino Arena |
| DAL | VGK | 4–3 (OT) | T-Mobile Arena |
| CGY | SJS | 5–2 | SAP Center at San Jose |

The app opens on the 14-goal ANA/STL game; use the **game selector** or the
previous/next arrows to move through the night.

## Run it

Open `index.html` in a modern browser. No build step, server or dependencies required.

For a local server:

```powershell
python -m http.server 8080
# http://localhost:8080
```

## Public site

The site is set up for **GitHub Pages** at:

**https://lucianlxxiao-hub.github.io/NHL-Goal-Tracker/**

Two GitHub Actions workflows keep it running:

- `.github/workflows/pages.yml` builds and deploys the static site.
- `.github/workflows/live.yml` fetches today's and yesterday's games every 5 minutes,
  rebuilds `live.json`, and commits it.

If Pages is not active yet, open the repository's **Settings → Pages** and set the
source to **GitHub Actions**. The deploy workflow also attempts to enable Pages
automatically.

## Live goals and new games

The site is static, but it does not settle for the baked showcase data:

1. Every 5 minutes, GitHub Actions runs `python scripts/fetch-games.py --live`.
   That script pulls the scoreboard and play-by-play for today and yesterday from
   the NHL API and writes `live.json`.
2. Every open page polls the feed every 30 seconds (and immediately when the tab is
   focused again).
3. New games are added to the game selector automatically.
4. New goals trigger a **New goal** pop-up with the scorer, team, period/clock and
   score, plus a **View it on the shot map** button.
5. Live games show a pulsing **LIVE** scoreboard badge; clicking the green feed badge
   checks for updates immediately.

The direct NHL API does not send CORS headers, so a static site cannot call it from
the browser. The scheduled Action is the public, no-server way around that. Feed
updates are therefore near-live (roughly 5–10 minutes, depending on GitHub's
scheduler), not frame-by-frame. For true second-by-second updates, point
`LIVE_FEED_URL` in `app.js` at a small proxy/serverless function that forwards the
NHL play-by-play.

`live.json` is also committed so local development works even before the first
Action run. When opened from `file://`, the page uses the same-origin `live.json`
fallback.

## Design

The interface uses a **pitch-black** background with **Georgia** typography and a
red/ice accent palette.

## What is shown

- Every goal as a numbered marker on an NHL-dimension rink (200 × 85 ft)
- Shooter, sweater number, position and season goal total
- **Official NHL highlight video embedded in every goal card**
- Team and home/away side, with club colours
- Period and official goal time (elapsed time in the period)
- Shot coordinates from center ice, distance to the target net, angle and zone
- Shot type, strength (EV/PP/SH/EN/extra attacker), goalie beaten, assists
- Score immediately after the goal
- Game score, venue, final/OT status, goal log with team/period filters
- Scoring breakdown by period, strength, shot type and team
- **Copy notes** for a formatted game recap and **Export CSV** with all fields

Shot distance can exceed 100 ft on empty-net goals — those are full-length clears
into an empty net, plotted to the actual target net.

### About the shot position

The marker uses the goal event's official `xCoord` / `yCoord` from NHL play-by-play:
the location of the puck when the goal was scored. On tip-ins and deflections that
is where the puck was tipped, not where the original point shot started.

The NHL data uses the opposite Y direction from an SVG rink (positive Y toward the
far boards vs. positive Y downward on screen), which made the original markers appear
mirrored on one side of the ice. `scripts/fetch-games.py` now normalizes Y once when
building `data.js`, so every marker, coordinate label and CSV row uses the same
rink orientation you see on screen. This was checked against official highlight
frames, including Rantanen's near-boards goal in DAL/VGK.

## Data source

Everything comes from the NHL's official API:

- `https://api-web.nhle.com/v1/score/{date}` — schedule, final scores, shots on goal
- `https://api-web.nhle.com/v1/gamecenter/{gameId}/play-by-play` — each goal's
  `xCoord`/`yCoord`, shot type, situation code, scoring/assist player IDs,
  goalie in net, score after the goal and highlight clip

The target net for each goal is derived from the play's `homeTeamDefendingSide`, so
shots are always aimed at the correct end — including long empty-net goals. The
build script flips the API's Y coordinate so it matches the SVG rink's downward Y
axis, and carries the Brightcove highlight ID used by the embedded NHL player.

### Rebuild the dataset

`scripts/fetch-games.py` is the build step. It writes `data.js`.

```powershell
python scripts/fetch-games.py 2026-11-17
```

It fetches every completed game for that date, extracts all goals, resolves player
names from the play-by-play roster, and writes a static dataset. A different date can
be passed as the only argument. To refresh after new games, rerun the script and
reload the page.

`data.js` is committed with the generated dataset so the site itself never needs
network access or API keys.

## Files

- `index.html` — page shell and rink SVG
- `styles.css` — pitch-black Georgia theme and responsive layout
- `app.js` — game browser, rink rendering, goal cards, live-feed polling and alerts
- `data.js` — generated historical dataset (11 games, 80 goals)
- `live.json` — generated near-live feed of today's and yesterday's games
- `scripts/fetch-games.py` — reproducible NHL API data builder (`--live` for the feed)
- `.github/workflows/pages.yml` — public GitHub Pages deployment
- `.github/workflows/live.yml` — scheduled live-feed refresh
- `README.md`

Data and highlights belong to the NHL. Built for a shot-map demonstration.