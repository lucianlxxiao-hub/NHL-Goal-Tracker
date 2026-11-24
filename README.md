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
- `styles.css` — broadcast-style theme and responsive layout
- `app.js` — game browser, rink rendering, goal cards, filters and exports
- `data.js` — generated real-game dataset (11 games, 80 goals)
- `scripts/fetch-games.py` — reproducible NHL API data builder
- `README.md`

Data and highlights belong to the NHL. Built for a shot-map demonstration.