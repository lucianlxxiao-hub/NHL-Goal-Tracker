#!/usr/bin/env python3
"""Build real-game datasets for the NHL Goal Tracker.

Pulls games from the NHL's official API and extracts every goal from each game's
play-by-play: scorer, team, period, clock, shot type, strength, shot coordinates,
goalie, assists and highlight link.

Usage:
    python scripts/fetch-games.py [YYYY-MM-DD] [--out data.js]
    python scripts/fetch-games.py --live [--out live.json]

The normal mode builds the static showcase dataset. The --live mode builds a
compact feed of today's and yesterday's games for the site to poll. Live games and
games that just went final are included; future games are skipped.
"""

import argparse
import json
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://api-web.nhle.com/v1"
ROOT = Path(__file__).resolve().parent.parent

SHOT_TYPES = {
    "wrist": "Wrist shot",
    "snap": "Snap shot",
    "slap": "Slap shot",
    "backhand": "Backhand",
    "tip-in": "Tip-in",
    "deflected": "Deflection",
    "bat": "Batted in",
    "wrap-around": "Wrap-around",
}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "nhl-goal-tracker/2.0"})
    with urllib.request.urlopen(req, timeout=45) as response:
        return json.loads(response.read().decode("utf-8"))


def person(player_id, roster):
    if not player_id:
        return None
    player = roster.get(player_id)
    if not player:
        return None
    first = player["firstName"]["default"]
    last = player["lastName"]["default"]
    return {
        "first": first,
        "last": last,
        "name": f"{first[0]}. {last}",
        "number": player.get("sweaterNumber"),
        "position": player.get("positionCode"),
    }


def target_net(event, side):
    """The net the scoring team attacked, from the official defending-side field."""
    defending = event.get("homeTeamDefendingSide")
    if defending == "left":
        return "R" if side == "home" else "L"
    if defending == "right":
        return "L" if side == "home" else "R"
    return "R" if event["details"]["xCoord"] >= 0 else "L"


def strength_label(situation, side, goalie_scored_on):
    if goalie_scored_on is None:
        return "EN"
    code = str(situation or "")
    if len(code) != 4 or not code.isdigit():
        return "EV"
    away_goalie, away_skaters, home_skaters, home_goalie = (int(d) for d in code)
    skaters = away_skaters if side == "away" else home_skaters
    opponent = home_skaters if side == "away" else away_skaters
    if away_goalie == 0 or home_goalie == 0:
        # A goalie was pulled for an extra attacker; the net in the other end was occupied.
        return f"{skaters}v{opponent}"
    if skaters == opponent:
        return {5: "EV", 4: "4v4", 3: "3v3"}.get(skaters, f"{skaters}v{opponent}")
    return "PP" if skaters > opponent else "SH"


def period_code(event):
    descriptor = event["periodDescriptor"]
    if descriptor["periodType"] == "OT":
        return "OT"
    if descriptor["periodType"] == "SO":
        return "SO"
    return str(descriptor["number"])


def seconds(clock):
    minutes, secs = clock.split(":")
    return int(minutes) * 60 + int(secs)


def build_game(game_id, score_game, state="FINAL"):
    play = fetch(f"{BASE}/gamecenter/{game_id}/play-by-play")
    roster = {p["playerId"]: p for p in play.get("rosterSpots", [])}

    home_id = play["homeTeam"]["id"]
    away_id = play["awayTeam"]["id"]

    goals = []
    for event in play.get("plays", []):
        if event.get("typeDescKey") != "goal":
            continue
        details = event.get("details") or {}
        if "xCoord" not in details or "yCoord" not in details:
            continue

        side = "home" if details.get("eventOwnerTeamId") == home_id else "away"
        scorer = person(details.get("scoringPlayerId"), roster)
        if not scorer:
            print(f"  ! missing scorer for {game_id} {event.get('eventId')}")
            continue

        assists = [
            person(details.get("assist1PlayerId"), roster),
            person(details.get("assist2PlayerId"), roster),
        ]
        assists = [a for a in assists if a]

        goalie = person(details.get("goalieInNetId"), roster)
        goal = {
            "id": f"{game_id}-{event.get('eventId')}",
            "side": side,
            "period": period_code(event),
            "clock": event.get("timeInPeriod"),
            "timeRemaining": event.get("timeRemaining"),
            "x": details["xCoord"],
            # The NHL data uses +Y toward the far boards; the SVG rink uses +Y
            # downward. Flip it once here so every consumer sees rink coordinates.
            "y": -details["yCoord"],
            "net": target_net(event, side),
            "shotType": SHOT_TYPES.get(details.get("shotType"), (details.get("shotType") or "Shot").title()),
            "strength": strength_label(event.get("situationCode"), side, details.get("goalieInNetId")),
            "situation": event.get("situationCode"),
            "scorer": {**scorer, "seasonGoals": details.get("scoringPlayerTotal")},
            "assists": assists,
            "goalie": goalie,
            "emptyNet": details.get("goalieInNetId") is None,
            "scoreAfter": {
                "away": details.get("awayScore"),
                "home": details.get("homeScore"),
            },
            "highlight": details.get("highlightClipSharingUrl"),
            "highlightId": details.get("highlightClip"),
            "goalInGame": details.get("goalInGame"),
        }
        if not goal["clock"]:
            goal["clock"] = "0:00"
        goals.append(goal)

    goals.sort(key=lambda g: (0 if g["period"] not in ("OT", "SO") else 10, int(g["period"]) if g["period"].isdigit() else 10, seconds(g["clock"])))

    away = score_game["awayTeam"]
    home = score_game["homeTeam"]
    outcome = play.get("gameOutcome") or {}
    current_period = (play.get("periodDescriptor") or {}).get("periodType", "REG")

    return {
        "id": game_id,
        "date": play.get("gameDate", ""),
        "venue": (play.get("venue") or {}).get("default", ""),
        "startTimeUTC": play.get("startTimeUTC"),
        "state": state,
        "away": {
            "abbr": away["abbrev"],
            "score": away.get("score"),
            "sog": away.get("sog") if state == "FINAL" else None,
        },
        "home": {
            "abbr": home["abbrev"],
            "score": home.get("score"),
            "sog": home.get("sog") if state == "FINAL" else None,
        },
        "finalPeriod": outcome.get("lastPeriodType") or current_period,
        "goals": goals,
    }


def write_json(path, payload, wrap_global):
    body = json.dumps(payload, ensure_ascii=False, indent=1)
    if wrap_global:
        text = (
            "/* Generated by scripts/fetch-games.py from NHL official play-by-play. */\n"
            f"window.NHL_DATA = {body};\n"
        )
    else:
        text = body + "\n"
    path.write_text(text, encoding="utf-8")


def build_static(date, out_path):
    scoreboard = fetch(f"{BASE}/score/{date}")
    games = [g for g in scoreboard.get("games", []) if g.get("gameState") == "OFF"]
    games.sort(key=lambda g: g.get("startTimeUTC") or "")

    built = []
    for index, game in enumerate(games, 1):
        print(f"[{index}/{len(games)}] {game['awayTeam']['abbrev']} @ {game['homeTeam']['abbrev']} ({game['id']})")
        try:
            built.append(build_game(game["id"], game))
        except Exception as exc:  # keep going if one game is unavailable
            print(f"  ! failed: {exc}")

    payload = {
        "meta": {
            "date": date,
            "season": "20262027",
            "source": "NHL official play-by-play (api-web.nhle.com)",
            "generated": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "games": len(built),
            "goals": sum(len(g["goals"]) for g in built),
        },
        "games": built,
    }

    write_json(out_path, payload, wrap_global=True)
    print(f"Wrote {out_path} — {len(built)} games, {payload['meta']['goals']} goals")


def build_live(out_path):
    """Build today's + yesterday's games, including in-progress games.

    Uses a UTC-5 anchor so an evening slate stays on the same NHL date even after
    midnight UTC. Both days are fetched so a late West Coast game is not lost.
    """
    anchor = (datetime.now(timezone.utc) - timedelta(hours=5)).date()
    dates = [anchor.isoformat(), (anchor - timedelta(days=1)).isoformat()]

    seen = set()
    built = []
    for date in dates:
        try:
            scoreboard = fetch(f"{BASE}/score/{date}")
        except Exception as exc:
            print(f"  ! scoreboard failed for {date}: {exc}")
            continue

        games = [
            g for g in scoreboard.get("games", [])
            if g.get("gameState") in ("OFF", "LIVE", "CRIT") and g.get("id") not in seen
        ]
        games.sort(key=lambda g: g.get("startTimeUTC") or "")

        for game in games:
            seen.add(game["id"])
            state = "FINAL" if game.get("gameState") == "OFF" else "LIVE"
            try:
                built.append(build_game(game["id"], game, state=state))
            except Exception as exc:
                print(f"  ! failed {game['id']}: {exc}")

    built.sort(key=lambda g: (g.get("date") or "", g.get("startTimeUTC") or ""))
    payload = {
        "meta": {
            "dates": dates,
            "season": "20262027",
            "source": "NHL official play-by-play (api-web.nhle.com)",
            "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "games": len(built),
            "goals": sum(len(g["goals"]) for g in built),
            "live": sum(1 for g in built if g.get("state") == "LIVE"),
        },
        "games": built,
    }

    # Avoid committing a new timestamp every 10 minutes when nothing changed.
    if out_path.exists():
        try:
            previous = json.loads(out_path.read_text(encoding="utf-8"))
            if previous.get("games") == built:
                print(f"No change — {out_path} stays at {len(built)} games")
                return
        except Exception:
            pass

    write_json(out_path, payload, wrap_global=False)
    print(f"Wrote {out_path} — {len(built)} games, {payload['meta']['goals']} goals, {payload['meta']['live']} live")


def main():
    parser = argparse.ArgumentParser(description="Build the NHL goal tracker dataset")
    parser.add_argument("date", nargs="?", default="2026-11-17", help="Game date (YYYY-MM-DD)")
    parser.add_argument("--live", action="store_true", help="Build live.json from today and yesterday")
    parser.add_argument("--out", help="Output path (default: data.js or live.json)")
    args = parser.parse_args()

    if args.live:
        build_live(Path(args.out) if args.out else ROOT / "live.json")
    else:
        build_static(args.date, Path(args.out) if args.out else ROOT / "data.js")


if __name__ == "__main__":
    main()