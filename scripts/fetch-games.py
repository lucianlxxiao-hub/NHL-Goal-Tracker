#!/usr/bin/env python3
"""Build the real-game dataset for the NHL Goal Tracker.

Pulls completed games for a date from the NHL's official API, then extracts every
goal from each game's play-by-play: scorer, team, period, clock, shot type,
strength, shot coordinates, goalie, assists and highlight link.

Usage:
    python scripts/fetch-games.py [YYYY-MM-DD]

Default date is 2026-11-17. Output is written to data.js at the repo root.
"""

import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DATE = sys.argv[1] if len(sys.argv) > 1 else "2026-11-17"
BASE = "https://api-web.nhle.com/v1"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data.js"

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


def build_game(game_id, score_game):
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

    return {
        "id": game_id,
        "date": play.get("gameDate", DATE),
        "venue": (play.get("venue") or {}).get("default", ""),
        "startTimeUTC": play.get("startTimeUTC"),
        "away": {
            "abbr": away["abbrev"],
            "score": away.get("score"),
            "sog": away.get("sog"),
        },
        "home": {
            "abbr": home["abbrev"],
            "score": home.get("score"),
            "sog": home.get("sog"),
        },
        "finalPeriod": outcome.get("lastPeriodType", "REG"),
        "goals": goals,
    }


def main():
    scoreboard = fetch(f"{BASE}/score/{DATE}")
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
            "date": DATE,
            "season": "20262027",
            "source": "NHL official play-by-play (api-web.nhle.com)",
            "generated": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "games": len(built),
            "goals": sum(len(g["goals"]) for g in built),
        },
        "games": built,
    }

    OUT.write_text(
        "/* Generated by scripts/fetch-games.py from NHL official play-by-play. */\n"
        f"window.NHL_DATA = {json.dumps(payload, ensure_ascii=False, indent=1)};\n",
        encoding="utf-8",
    )
    print(f"Wrote {OUT} — {len(built)} games, {payload['meta']['goals']} goals")


if __name__ == "__main__":
    main()