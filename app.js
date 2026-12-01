/* NHL Goal Tracker — real games edition.
   Reads the baked NHL_DATA dataset produced by scripts/fetch-games.py.
   No manual entry: every goal comes from official NHL play-by-play. */
(() => {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Constants                                                          */
  /* ------------------------------------------------------------------ */

  const TEAMS = [
    ['ANA', 'Anaheim Ducks', 'Ducks', '#F47A38'],
    ['BOS', 'Boston Bruins', 'Bruins', '#FFB81C'],
    ['BUF', 'Buffalo Sabres', 'Sabres', '#003087'],
    ['CGY', 'Calgary Flames', 'Flames', '#D2001C'],
    ['CAR', 'Carolina Hurricanes', 'Hurricanes', '#CC0000'],
    ['CHI', 'Chicago Blackhawks', 'Blackhawks', '#CF0A2C'],
    ['COL', 'Colorado Avalanche', 'Avalanche', '#6F263D'],
    ['CBJ', 'Columbus Blue Jackets', 'Blue Jackets', '#002654'],
    ['DAL', 'Dallas Stars', 'Stars', '#006847'],
    ['DET', 'Detroit Red Wings', 'Red Wings', '#CE1126'],
    ['EDM', 'Edmonton Oilers', 'Oilers', '#FF4C00'],
    ['FLA', 'Florida Panthers', 'Panthers', '#041E42'],
    ['LAK', 'Los Angeles Kings', 'Kings', '#111111'],
    ['MIN', 'Minnesota Wild', 'Wild', '#154734'],
    ['MTL', 'Montreal Canadiens', 'Canadiens', '#AF1E2D'],
    ['NSH', 'Nashville Predators', 'Predators', '#FFB81C'],
    ['NJD', 'New Jersey Devils', 'Devils', '#CE1126'],
    ['NYI', 'New York Islanders', 'Islanders', '#00539B'],
    ['NYR', 'New York Rangers', 'Rangers', '#0038A8'],
    ['OTT', 'Ottawa Senators', 'Senators', '#C52032'],
    ['PHI', 'Philadelphia Flyers', 'Flyers', '#F74902'],
    ['PIT', 'Pittsburgh Penguins', 'Penguins', '#FCB514'],
    ['SJS', 'San Jose Sharks', 'Sharks', '#006D75'],
    ['SEA', 'Seattle Kraken', 'Kraken', '#99D9D9'],
    ['STL', 'St. Louis Blues', 'Blues', '#002F87'],
    ['TBL', 'Tampa Bay Lightning', 'Lightning', '#002868'],
    ['TOR', 'Toronto Maple Leafs', 'Maple Leafs', '#003E7E'],
    ['UTA', 'Utah Mammoth', 'Mammoth', '#6CACE4'],
    ['VAN', 'Vancouver Canucks', 'Canucks', '#00205B'],
    ['VGK', 'Vegas Golden Knights', 'Golden Knights', '#B4975A'],
    ['WSH', 'Washington Capitals', 'Capitals', '#C8102E'],
    ['WPG', 'Winnipeg Jets', 'Jets', '#041E42'],
  ].map(([abbr, name, short, color]) => ({ abbr, name, short, color }));

  const TEAM_BY_ABBR = new Map(TEAMS.map((team) => [team.abbr, team]));

  const RINK = { goalX: 89, halfLength: 100, halfWidth: 42.5, cornerRadius: 28 };

  const PERIOD_LABEL = { 1: 'P1', 2: 'P2', 3: 'P3', OT: 'OT', SO: 'SO' };
  const PERIOD_FILTER = { 1: '1st period', 2: '2nd period', 3: '3rd period', OT: 'Overtime', SO: 'Shootout' };
  const PERIOD_ORDER = { 1: 1, 2: 2, 3: 3, OT: 4, SO: 5 };
  const STRENGTH_LONG = {
    EV: 'Even strength',
    PP: 'Power play',
    SH: 'Short-handed',
    EN: 'Empty net',
    '6v5': '6-on-5 (extra attacker)',
    '6v4': '6-on-4 (extra attacker)',
    '5v6': '5-on-6 (extra attacker)',
    '4v4': '4-on-4',
    '3v3': '3-on-3',
  };
  const STRENGTH_ORDER = ['EV', 'PP', 'SH', 'EN', '6v5', '6v4', '5v6', '4v4', '3v3'];
  const POSITION_NAME = { C: 'Center', L: 'Left wing', R: 'Right wing', D: 'Defense', G: 'Goalie' };
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const DATA = window.NHL_DATA || null;
  const STATIC_GAMES = DATA && Array.isArray(DATA.games) ? DATA.games : [];
  const META = DATA && DATA.meta ? DATA.meta : { games: 0, goals: 0, date: '', generated: '' };

  const LIVE_FEED_URL = 'https://raw.githubusercontent.com/lucianlxxiao-hub/NHL-Goal-Tracker/main/live.json';
  const LIVE_POLL_MS = 30000;

  let allGames = STATIC_GAMES.map((game) => ({ ...game, state: game.state || 'FINAL' }));
  let liveMeta = null;
  let liveInitialized = false;
  let liveBusy = false;
  let liveStatus = 'idle';
  let lastLiveCheck = 0;
  let pendingGameId = null;
  let knownGoalIds = new Set();
  let goalAlertQueue = [];
  let currentGoalAlert = null;
  let goalAlertTimer = 0;

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[char]));
  }

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const date = new Date(`${iso}T12:00:00`);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function shortDate(iso) {
    if (!iso) return '';
    const date = new Date(`${iso}T12:00:00`);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function timeAgo(iso) {
    const then = new Date(iso).getTime();
    if (!Number.isFinite(then)) return 'just now';
    const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
    if (seconds < 45) return 'just now';
    if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
    return `${Math.round(seconds / 86400)}d ago`;
  }

  function isLiveGame(game) {
    return Boolean(game && game.state === 'LIVE');
  }

  function periodRank(period) {
    return PERIOD_ORDER[period] || 9;
  }

  function clockToSeconds(clock) {
    const match = /^(\d{1,2}):(\d{1,2})$/.exec(String(clock || '').trim());
    if (!match) return 0;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function ordinal(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    const mod100 = number % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${number}th`;
    switch (number % 10) {
      case 1: return `${number}st`;
      case 2: return `${number}nd`;
      case 3: return `${number}rd`;
      default: return `${number}th`;
    }
  }

  function hexToRgb(hex) {
    let value = String(hex).replace('#', '');
    if (value.length === 3) value = value.split('').map((char) => char + char).join('');
    const number = parseInt(value, 16);
    return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255 };
  }

  function rgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function mixWhite(hex, amount) {
    const { r, g, b } = hexToRgb(hex);
    const mix = (channel) => Math.round(channel + (255 - channel) * amount);
    return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
  }

  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const channel = (value) => {
      const normalized = value / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  }

  function displayColor(hex) {
    return relativeLuminance(hex) < 0.16 ? mixWhite(hex, 0.52) : hex;
  }

  function textOn(hex) {
    return relativeLuminance(hex) > 0.42 ? '#08111f' : '#ffffff';
  }

  function svgEl(tag, attributes) {
    const element = document.createElementNS(SVG_NS, tag);
    if (attributes) {
      for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    }
    return element;
  }

  function distanceToNet(x, y, net) {
    const goalX = net === 'R' ? RINK.goalX : -RINK.goalX;
    return Math.hypot(goalX - x, y);
  }

  function angleToNet(x, y, net) {
    const goalX = net === 'R' ? RINK.goalX : -RINK.goalX;
    return (Math.atan2(Math.abs(y), Math.abs(goalX - x)) * 180) / Math.PI;
  }

  function zoneFor(x, y, net) {
    const goalX = net === 'R' ? RINK.goalX : -RINK.goalX;
    const behindTargetNet = Math.abs(x) > RINK.goalX && Math.sign(x) === Math.sign(goalX);
    if (behindTargetNet) return 'Behind the net';

    const distance = Math.hypot(goalX - x, y);
    const absY = Math.abs(y);
    if (distance > 100) return 'Long range';
    if (distance < 12) return 'Top of the crease';
    if (distance < 24 && absY < 20) return 'Slot';
    if (Math.hypot(Math.abs(x) - 69, absY - 22) <= 15) return 'Faceoff circle';
    if (distance < 42) return absY > 20 ? 'Top of the circle' : 'High slot';
    if (distance < 62) return 'Point';
    return 'Long range';
  }

  function shotSummary(goal) {
    return {
      distance: distanceToNet(goal.x, goal.y, goal.net),
      angle: angleToNet(goal.x, goal.y, goal.net),
      zone: zoneFor(goal.x, goal.y, goal.net),
    };
  }

  function strengthName(strength) {
    return STRENGTH_LONG[strength] || strength;
  }

  function finalText(game) {
    if (isLiveGame(game)) return 'Live';
    if (game.finalPeriod === 'OT') return 'Final / OT';
    if (game.finalPeriod === 'SO') return 'Final / SO';
    return 'Final';
  }

  function goalHighlight(goal) {
    if (!goal.highlight) return '';
    return /^https?:\/\//i.test(goal.highlight) ? goal.highlight : `https://${goal.highlight}`;
  }

  /* ------------------------------------------------------------------ */
  /* State & data access                                                */
  /* ------------------------------------------------------------------ */

  const params = new URLSearchParams(window.location.search);

  const state = {
    gameId: null,
    filterSide: 'all',
    filterPeriod: 'all',
  };

  function currentGame() {
    return allGames.find((game) => String(game.id) === String(state.gameId)) || null;
  }

  function teamOf(side, game = currentGame()) {
    if (!game) return TEAM_BY_ABBR.get('TOR');
    const abbr = side === 'away' ? game.away.abbr : game.home.abbr;
    return TEAM_BY_ABBR.get(abbr) || { abbr, name: abbr, short: abbr, color: '#6b7f99' };
  }

  function chronoGoals(game = currentGame()) {
    if (!game) return [];
    return [...game.goals].sort((a, b) => {
      const periodDifference = periodRank(a.period) - periodRank(b.period);
      if (periodDifference !== 0) return periodDifference;
      return clockToSeconds(a.clock) - clockToSeconds(b.clock);
    });
  }

  function goalNumberMap(game = currentGame()) {
    const map = new Map();
    chronoGoals(game).forEach((goal, index) => map.set(goal.id, index + 1));
    return map;
  }

  function matchesFilters(goal) {
    if (state.filterSide !== 'all' && goal.side !== state.filterSide) return false;
    if (state.filterPeriod !== 'all' && String(goal.period) !== String(state.filterPeriod)) return false;
    return true;
  }

  function visibleGoals(game = currentGame()) {
    return chronoGoals(game).filter(matchesFilters);
  }

  /* ------------------------------------------------------------------ */
  /* DOM references                                                     */
  /* ------------------------------------------------------------------ */

  const ui = {
    barDate: $('#barDate'),
    barCount: $('#barCount'),
    gameMeta: $('#gameMeta'),
    gameSelect: $('#gameSelect'),
    btnPrevGame: $('#btnPrevGame'),
    btnNextGame: $('#btnNextGame'),
    liveBadge: $('#liveBadge'),
    liveBadgeText: $('#liveBadgeText'),
    liveDot: $('#liveDot'),
    btnLive: $('#btnLive'),

    homeBadge: $('#homeBadge'),
    awayBadge: $('#awayBadge'),
    homeName: $('#homeName'),
    awayName: $('#awayName'),
    homeStripe: $('#homeStripe'),
    awayStripe: $('#awayStripe'),
    scoreHome: $('#scoreHome'),
    scoreAway: $('#scoreAway'),
    finalLabel: $('#finalLabel'),
    scoreDate: $('#scoreDate'),

    rink: $('#rink'),
    rinkWrap: $('#rinkWrap'),
    markerLayer: $('#markerLayer'),
    lineLayer: $('#lineLayer'),
    rinkEmpty: $('#rinkEmpty'),
    tooltip: $('#tooltip'),
    toggleLines: $('#toggleLines'),
    toggleNumbers: $('#toggleNumbers'),

    statGoals: $('#statGoals'),
    statDist: $('#statDist'),
    statPeriod: $('#statPeriod'),
    legend: $('#legend'),

    sideFilters: $('#sideFilters'),
    filterPeriod: $('#filterPeriod'),
    logList: $('#logList'),
    logCount: $('#logCount'),

    periodBars: $('#periodBars'),
    strengthBars: $('#strengthBars'),
    typeBars: $('#typeBars'),
    teamCompare: $('#teamCompare'),
    insightGrid: $('#insightGrid'),
    insightBlank: $('#insightBlank'),
    insightNote: $('#insightNote'),

    goalDialog: $('#goalDialog'),
    goalDialogBody: $('#goalDialogBody'),
    toast: $('#toast'),
    goalAlert: $('#goalAlert'),
    goalAlertCount: $('#goalAlertCount'),
    goalAlertTeam: $('#goalAlertTeam'),
    goalAlertScorer: $('#goalAlertScorer'),
    goalAlertDetail: $('#goalAlertDetail'),
    goalAlertView: $('#goalAlertView'),
    goalAlertClose: $('#goalAlertClose'),

    btnCopy: $('#btnCopy'),
    btnCsv: $('#btnCsv'),
    btnNhl: $('#btnNhl'),
    footMeta: $('#footMeta'),
  };

  /* ------------------------------------------------------------------ */
  /* Init                                                               */
  /* ------------------------------------------------------------------ */

  function init() {
    if (!allGames.length) {
      $('#logList').innerHTML = '<div class="empty-log"><strong>No game data found</strong>Run <code>python scripts/fetch-games.py</code> to build data.js.</div>';
      return;
    }

    sortGames();
    buildGameSelect();
    bindEvents();

    const requested = String(params.get('game') || '');
    const requestedGame = allGames.find((game) => String(game.id) === requested);
    const biggest = allGames.reduce((best, game) => (game.goals.length > best.goals.length ? game : best), allGames[0]);

    pendingGameId = requested && !requestedGame ? requested : null;
    setGame((requestedGame || biggest).id, { preservePending: true });
    knownGoalIds = new Set(allGames.flatMap((game) => game.goals.map((goal) => goal.id)));
    updateLiveBadge();
    startLivePolling();

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(renderMarkers, 120);
    });
  }

  function sortGames() {
    allGames.sort((a, b) => {
      const dateOrder = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateOrder !== 0) return dateOrder;
      return String(a.startTimeUTC || '').localeCompare(String(b.startTimeUTC || ''));
    });
  }

  function buildGameSelect() {
    const selected = String(state.gameId || ui.gameSelect.value || '');
    ui.gameSelect.innerHTML = allGames
      .map((game) => {
        const awayScore = game.away.score == null ? 0 : game.away.score;
        const homeScore = game.home.score == null ? 0 : game.home.score;
        const suffix = game.finalPeriod === 'OT'
          ? ' (OT)'
          : game.finalPeriod === 'SO'
            ? ' (SO)'
            : '';
        const live = isLiveGame(game) ? ' · LIVE' : '';
        const label = `${game.away.abbr} ${awayScore} @ ${game.home.abbr} ${homeScore}${suffix} · ${shortDate(game.date)}${live}`;
        return `<option value="${game.id}">${escapeHtml(label)}</option>`;
      })
      .join('');
    if (selected && ui.gameSelect.querySelector(`option[value="${selected}"]`)) {
      ui.gameSelect.value = selected;
    }
  }

  function setGame(id, options = {}) {
    const game = allGames.find((candidate) => String(candidate.id) === String(id));
    if (!game) return;

    if (!options.preservePending) pendingGameId = null;
    state.gameId = game.id;
    state.filterSide = 'all';
    state.filterPeriod = 'all';
    ui.gameSelect.value = String(game.id);

    if (ui.goalDialog.open) ui.goalDialog.close();
    hideTooltip();
    syncSideFilterUi();
    renderAll();
    updateLiveBadge();
    updateLocation(game);
  }

  function updateLocation(game) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('game', String(game.id));
      url.searchParams.delete('demo');
      history.replaceState(null, '', url.toString());
    } catch (error) {
      /* file:// or restricted history — the app still works */
    }
  }

  /* ------------------------------------------------------------------ */
  /* Rendering                                                          */
  /* ------------------------------------------------------------------ */

  function renderAll() {
    const game = currentGame();
    if (!game) return;

    renderGameBar(game);
    renderTeamTheme(game);
    renderScore(game);
    renderPeriodOptions(game);
    renderMarkers();
    renderLog();
    renderStats();
    renderLegend();
    renderInsights();
  }

  function renderGameBar(game) {
    const totalGoals = allGames.reduce((sum, item) => sum + item.goals.length, 0);
    const liveCount = allGames.filter(isLiveGame).length;
    ui.barDate.textContent = formatDate(game.date);
    ui.barCount.textContent = `${allGames.length} games · ${totalGoals} goals${liveCount ? ` · ${liveCount} live` : ''}`;
    ui.gameMeta.textContent = `${game.venue} · ${isLiveGame(game) ? 'Live' : finalText(game)} · ${game.goals.length} goals`;
    ui.gameMeta.title = ui.gameMeta.textContent;
    if (liveMeta) {
      ui.footMeta.textContent = `Live feed checked ${timeAgo(new Date(lastLiveCheck || Date.now()).toISOString())} · ${allGames.length} games available · source: NHL official play-by-play`;
    } else {
      ui.footMeta.textContent = `${META.games} archive games from ${formatDate(META.date)} · data pulled ${formatDate(META.generated)}`;
    }
    ui.btnNhl.href = `https://www.nhl.com/gamecenter/${game.id}`;
    updateLiveJump();
  }

  function renderTeamTheme(game) {
    const home = teamOf('home', game);
    const away = teamOf('away', game);

    ui.homeName.textContent = home.name;
    ui.awayName.textContent = away.name;
    ui.homeBadge.textContent = home.abbr;
    ui.awayBadge.textContent = away.abbr;
    ui.homeBadge.style.background = home.color;
    ui.awayBadge.style.background = away.color;
    ui.homeBadge.style.color = textOn(home.color);
    ui.awayBadge.style.color = textOn(away.color);

    ui.homeStripe.style.background = displayColor(home.color);
    ui.homeStripe.style.boxShadow = `0 0 12px ${rgba(home.color, 0.5)}`;
    ui.awayStripe.style.background = displayColor(away.color);
    ui.awayStripe.style.boxShadow = `0 0 12px ${rgba(away.color, 0.5)}`;

    ui.scoreHome.style.color = displayColor(home.color);
    ui.scoreAway.style.color = displayColor(away.color);
    ui.scoreHome.title = home.name;
    ui.scoreAway.title = away.name;

    document.documentElement.style.setProperty('--home', home.color);
    document.documentElement.style.setProperty('--away', away.color);
  }

  function renderScore(game) {
    ui.scoreHome.textContent = game.home.score == null ? 0 : game.home.score;
    ui.scoreAway.textContent = game.away.score == null ? 0 : game.away.score;
    ui.finalLabel.textContent = finalText(game).toUpperCase();
    ui.finalLabel.classList.toggle('is-live', isLiveGame(game));
    ui.scoreDate.textContent = formatDate(game.date);
  }

  function renderPeriodOptions(game) {
    const periods = [...new Set(game.goals.map((goal) => String(goal.period)))].sort(
      (a, b) => periodRank(a) - periodRank(b)
    );
    const selected = periods.includes(state.filterPeriod) ? state.filterPeriod : 'all';
    state.filterPeriod = selected;

    ui.filterPeriod.innerHTML =
      '<option value="all">All periods</option>' +
      periods
        .map((period) => `<option value="${period}">${PERIOD_FILTER[period] || period}</option>`)
        .join('');
    ui.filterPeriod.value = selected;
  }

  function getRinkScale() {
    const matrix = ui.rink.getScreenCTM();
    const scale = matrix ? Math.abs(matrix.a) : 0;
    return scale > 0.01 ? scale : 4;
  }

  function renderMarkers() {
    const game = currentGame();
    if (!game) return;

    const scale = getRinkScale();
    const showLines = ui.toggleLines.checked;
    const showNumbers = ui.toggleNumbers.checked;
    const numbers = goalNumberMap(game);
    const goals = visibleGoals(game);

    ui.markerLayer.innerHTML = '';
    ui.lineLayer.innerHTML = '';

    goals.forEach((goal) => {
      const team = teamOf(goal.side, game);
      const goalX = goal.net === 'R' ? RINK.goalX : -RINK.goalX;
      const number = numbers.get(goal.id) || 1;

      if (showLines) {
        ui.lineLayer.appendChild(
          svgEl('line', {
            x1: goal.x,
            y1: goal.y,
            x2: goalX,
            y2: 0,
            stroke: team.color,
            'stroke-width': 1.35 / scale,
            'stroke-dasharray': `${6 / scale} ${4.5 / scale}`,
            'stroke-linecap': 'round',
            opacity: 0.5,
          })
        );
      }

      const group = svgEl('g', {
        class: 'marker',
        transform: `translate(${goal.x} ${goal.y})`,
        'data-id': goal.id,
        tabindex: '0',
        role: 'button',
        'aria-label': `Goal ${number}: ${goal.scorer.name}, ${team.abbr}, ${PERIOD_LABEL[goal.period] || goal.period} ${goal.clock}. ${goal.shotType}.`,
      });

      group.appendChild(
        svgEl('circle', {
          class: 'marker-halo',
          r: 19 / scale,
          fill: 'none',
          stroke: team.color,
          'stroke-width': 2 / scale,
        })
      );

      group.appendChild(
        svgEl('circle', {
          class: 'marker-dot',
          r: 10.4 / scale,
          fill: team.color,
          stroke: '#ffffff',
          'stroke-width': 1.8 / scale,
          filter: 'url(#markerShadow)',
        })
      );

      if (showNumbers) {
        const label = svgEl('text', {
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': 10.4 / scale,
          'font-weight': '700',
          'font-family': 'Bahnschrift, Segoe UI, sans-serif',
          fill: textOn(team.color),
          'pointer-events': 'none',
        });
        label.textContent = number;
        group.appendChild(label);
      }

      group.addEventListener('click', (event) => {
        event.stopPropagation();
        hideTooltip();
        openGoal(goal.id);
      });
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openGoal(goal.id);
        }
      });
      group.addEventListener('pointerenter', (event) => showTooltip(goal, number, event));
      group.addEventListener('pointerleave', hideTooltip);
      group.addEventListener('focus', (event) => showTooltip(goal, number, event));
      group.addEventListener('blur', hideTooltip);

      ui.markerLayer.appendChild(group);
    });

    ui.rinkEmpty.hidden = goals.length !== 0;
    ui.rinkEmpty.innerHTML = `<span class="rink-empty-puck" aria-hidden="true"></span>${
      game.goals.length === 0
        ? (isLiveGame(game) ? 'No goals yet — game in progress' : 'No goals in this game')
        : 'No goals match these filters'
    }`;
  }

  function renderLog() {
    const game = currentGame();
    if (!game) return;

    const numbers = goalNumberMap(game);
    const goals = visibleGoals(game);
    ui.logCount.textContent = goals.length;

    if (!goals.length) {
      ui.logList.innerHTML = `
        <div class="empty-log">
          <strong>${game.goals.length === 0 && isLiveGame(game) ? 'No goals yet — game in progress' : 'No goals match these filters'}</strong>
          ${game.goals.length === 0 && isLiveGame(game) ? 'The feed checks for new goals automatically.' : 'Pick another team or period, or choose a different game.'}
        </div>`;
      return;
    }

    ui.logList.innerHTML = goals
      .map((goal) => {
        const team = teamOf(goal.side, game);
        const info = shotSummary(goal);
        const number = numbers.get(goal.id) || 1;
        const score = `${game.home.abbr} ${goal.scoreAfter.home}–${goal.scoreAfter.away} ${game.away.abbr}`;
        const assists = goal.assists.length
          ? `Assists: ${goal.assists.map((assist) => assist.name).join(', ')}.`
          : 'Unassisted.';

        return `
        <div class="log-row" data-id="${escapeHtml(goal.id)}" tabindex="0" role="button"
             aria-label="Goal ${number}, ${escapeHtml(goal.scorer.name)}, ${escapeHtml(team.abbr)}">
          <span class="log-num" style="background:${team.color};color:${textOn(team.color)}">${number}</span>
          <div class="log-body">
            <div class="log-title">
              <span class="team-pill" style="background:${team.color};color:${textOn(team.color)}">${escapeHtml(team.abbr)}</span>
              <span>${escapeHtml(goal.scorer.name)}</span>
              ${goal.scorer.number ? `<span class="num">#${escapeHtml(goal.scorer.number)}</span>` : ''}
            </div>
            <div class="log-meta">
              <span>${PERIOD_LABEL[goal.period] || goal.period} ${escapeHtml(goal.clock)}</span>
              <span class="sep">·</span>
              <span>${escapeHtml(goal.strength)}</span>
              <span class="sep">·</span>
              <span>${escapeHtml(goal.shotType)}</span>
              <span class="sep">·</span>
              <span>${info.distance.toFixed(1)} ft</span>
            </div>
            <div class="log-coords">x ${goal.x} / y ${goal.y} · ${escapeHtml(info.zone)} · ${goal.net === 'R' ? 'right' : 'left'} net · ${escapeHtml(score)}</div>
            <div class="log-note">${escapeHtml(shotText(goal))} ${escapeHtml(assists)}</div>
          </div>
        </div>`;
      })
      .join('');
  }

  function renderStats() {
    const goals = visibleGoals();
    ui.statGoals.textContent = goals.length;

    if (!goals.length) {
      ui.statDist.textContent = '–';
      ui.statPeriod.textContent = '–';
      return;
    }

    const average = goals.reduce((sum, goal) => sum + shotSummary(goal).distance, 0) / goals.length;
    ui.statDist.textContent = `${average.toFixed(1)} ft`;

    const counts = new Map();
    goals.forEach((goal) => counts.set(goal.period, (counts.get(goal.period) || 0) + 1));
    let best = null;
    for (const [period, count] of counts) {
      if (!best || count > best.count || (count === best.count && periodRank(period) < periodRank(best.period))) {
        best = { period, count };
      }
    }
    ui.statPeriod.textContent = best ? `${PERIOD_LABEL[best.period] || best.period} · ${best.count}` : '–';
  }

  function renderLegend() {
    const game = currentGame();
    if (!game) return;

    ui.legend.innerHTML = ['home', 'away']
      .map((side) => {
        const team = teamOf(side, game);
        const count = game.goals.filter((goal) => goal.side === side).length;
        return `<span class="chip"><i style="background:${team.color}"></i>
          <b>${escapeHtml(team.abbr)}</b> ${escapeHtml(team.short)} · ${count}
        </span>`;
      })
      .join('');
  }

  function renderInsights() {
    const game = currentGame();
    if (!game) return;

    const goals = game.goals;
    const hasGoals = goals.length > 0;
    ui.insightGrid.hidden = !hasGoals;
    ui.insightBlank.hidden = hasGoals;
    ui.insightNote.textContent = isLiveGame(game) ? 'Live · so far' : 'Full game';
    if (!hasGoals) {
      ui.insightBlank.textContent = isLiveGame(game)
        ? 'No goals yet — this game is in progress.'
        : 'No goals in this game.';
      return;
    }

    const home = teamOf('home', game);
    const away = teamOf('away', game);
    const homeColor = displayColor(home.color);
    const awayColor = displayColor(away.color);

    /* Goals by period, stacked by team */
    const periods = [...new Set(goals.map((goal) => String(goal.period)))].sort(
      (a, b) => periodRank(a) - periodRank(b)
    );
    const periodRows = periods.map((period) => ({
      period,
      home: goals.filter((goal) => goal.period === period && goal.side === 'home').length,
      away: goals.filter((goal) => goal.period === period && goal.side === 'away').length,
    }));
    const maxPeriod = Math.max(...periodRows.map((row) => row.home + row.away), 1);

    ui.periodBars.innerHTML = periodRows
      .map((row) => {
        const total = row.home + row.away;
        return `<div class="bar-row">
          <span class="bar-label">${PERIOD_LABEL[row.period] || row.period}</span>
          <div class="bar-track" title="${PERIOD_LABEL[row.period]} — ${escapeHtml(home.abbr)} ${row.home}, ${escapeHtml(away.abbr)} ${row.away}">
            ${row.home ? `<i style="width:${(row.home / maxPeriod) * 100}%;background:${homeColor}"></i>` : ''}
            ${row.away ? `<i style="width:${(row.away / maxPeriod) * 100}%;background:${awayColor}"></i>` : ''}
          </div>
          <span class="bar-count">${total}</span>
        </div>`;
      })
      .join('');

    /* Goals by strength */
    const strengthRows = STRENGTH_ORDER
      .map((strength) => ({ strength, count: goals.filter((goal) => goal.strength === strength).length }))
      .filter((row) => row.count > 0);
    const maxStrength = Math.max(...strengthRows.map((row) => row.count), 1);

    ui.strengthBars.innerHTML = strengthRows
      .map(
        (row) => `<div class="bar-row" title="${escapeHtml(strengthName(row.strength))}">
          <span class="bar-label">${escapeHtml(row.strength)}</span>
          <div class="bar-track"><i class="bar-fill" style="width:${(row.count / maxStrength) * 100}%"></i></div>
          <span class="bar-count">${row.count}</span>
        </div>`
      )
      .join('');

    /* Shot types */
    const typeCounts = new Map();
    goals.forEach((goal) => typeCounts.set(goal.shotType, (typeCounts.get(goal.shotType) || 0) + 1));
    const typeRows = [...typeCounts.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    const maxType = Math.max(...typeRows.map((row) => row.count), 1);

    ui.typeBars.innerHTML = typeRows
      .map(
        (row) => `<div class="bar-row">
          <span class="bar-label" title="${escapeHtml(row.type)}">${escapeHtml(row.type)}</span>
          <div class="bar-track"><i class="bar-fill" style="width:${(row.count / maxType) * 100}%"></i></div>
          <span class="bar-count">${row.count}</span>
        </div>`
      )
      .join('');

    /* Team comparison */
    const homeGoals = goals.filter((goal) => goal.side === 'home');
    const awayGoals = goals.filter((goal) => goal.side === 'away');
    const averageDistance = (list) =>
      list.length
        ? `${(list.reduce((sum, goal) => sum + shotSummary(goal).distance, 0) / list.length).toFixed(1)} ft`
        : '–';

    const compareRows = [
      ['Goals', game.home.score, game.away.score],
      ['Avg. shot', averageDistance(homeGoals), averageDistance(awayGoals)],
      ['Power play', homeGoals.filter((goal) => goal.strength === 'PP').length, awayGoals.filter((goal) => goal.strength === 'PP').length],
      ['Empty net', homeGoals.filter((goal) => goal.emptyNet).length, awayGoals.filter((goal) => goal.emptyNet).length],
    ];

    ui.teamCompare.innerHTML = `
      <div class="compare-head">
        <span>Stat</span>
        <b style="color:${homeColor}">${escapeHtml(home.abbr)}</b>
        <b style="color:${awayColor}">${escapeHtml(away.abbr)}</b>
      </div>
      ${compareRows
        .map(
          ([label, homeValue, awayValue]) => `<div class="compare-row">
            <span>${label}</span><b>${homeValue}</b><b>${awayValue}</b>
          </div>`
        )
        .join('')}`;
  }

  /* ------------------------------------------------------------------ */
  /* Goal text                                                          */
  /* ------------------------------------------------------------------ */

  function shotText(goal) {
    const info = shotSummary(goal);
    const shot = goal.shotType.toLowerCase();

    if (goal.emptyNet) {
      if (info.distance > 100) {
        return `Empty-net ${shot} from ${info.distance.toFixed(1)} ft — the full length of the ice.`;
      }
      return `Empty-net ${shot} from ${info.distance.toFixed(1)} ft (${info.zone.toLowerCase()}).`;
    }

    const goalie = goal.goalie ? goal.goalie.name : 'the goalie';
    return `${goal.shotType} from ${info.distance.toFixed(1)} ft (${info.zone.toLowerCase()}), past ${goalie}.`;
  }

  /* ------------------------------------------------------------------ */
  /* Tooltip                                                            */
  /* ------------------------------------------------------------------ */

  function showTooltip(goal, number, event) {
    const game = currentGame();
    const team = teamOf(goal.side, game);
    const info = shotSummary(goal);
    const assists = goal.assists.length
      ? goal.assists.map((assist) => assist.name).join(', ')
      : 'Unassisted';

    ui.tooltip.innerHTML = `
      <div class="tt-top"><span class="tt-dot" style="background:${team.color}"></span>
        ${escapeHtml(team.abbr)} · ${PERIOD_LABEL[goal.period] || goal.period} ${escapeHtml(goal.clock)} · G${number}
      </div>
      <div class="tt-name">${goal.scorer.number ? '#' + escapeHtml(goal.scorer.number) + ' ' : ''}${escapeHtml(goal.scorer.name)}</div>
      <div class="tt-meta">${escapeHtml(goal.strength)} · ${escapeHtml(goal.shotType)} · ${info.distance.toFixed(1)} ft · ${escapeHtml(info.zone)}</div>
      <div class="tt-note">${escapeHtml(assists)}</div>`;
    ui.tooltip.hidden = false;

    if (typeof event.clientX === 'number') {
      positionTooltip(event);
    } else {
      const marker = ui.markerLayer.querySelector(`[data-id="${goal.id}"]`);
      const rect = marker ? marker.getBoundingClientRect() : null;
      if (rect) positionTooltip({ clientX: rect.left + rect.width / 2, clientY: rect.top });
    }
  }

  function positionTooltip(event) {
    if (!event || typeof event.clientX !== 'number') return;
    const padding = 120;
    const x = clamp(event.clientX, padding, window.innerWidth - padding);
    const y = clamp(event.clientY, 20, window.innerHeight - 20);
    const flip = event.clientY < 190;
    ui.tooltip.style.left = `${x}px`;
    ui.tooltip.style.top = `${y}px`;
    ui.tooltip.classList.toggle('below', flip);
  }

  function hideTooltip() {
    ui.tooltip.hidden = true;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /* ------------------------------------------------------------------ */
  /* Goal dialog                                                        */
  /* ------------------------------------------------------------------ */

  function openGoal(id) {
    const game = currentGame();
    if (!game) return;
    const goal = game.goals.find((candidate) => candidate.id === id);
    if (!goal) return;

    const team = teamOf(goal.side, game);
    const numbers = goalNumberMap(game);
    const number = numbers.get(goal.id) || 1;
    const info = shotSummary(goal);
    const goalieTeam = teamOf(goal.side === 'home' ? 'away' : 'home', game);
    const goalieText = goal.emptyNet || !goal.goalie ? 'Empty net' : `${goal.goalie.name}`;
    const highlight = goalHighlight(goal);
    const highlightId = goal.highlightId ? String(goal.highlightId).replace(/\D/g, '') : '';
    const embedUrl = highlightId
      ? `https://players.brightcove.net/6415718365001/default_default/index.html?videoId=${highlightId}&autoplay=false`
      : '';
    const seasonGoals = Number(goal.scorer.seasonGoals);
    const scorerMeta = [
      goal.scorer.position ? POSITION_NAME[goal.scorer.position] || goal.scorer.position : '',
      Number.isFinite(seasonGoals) ? `${ordinal(seasonGoals)} goal of the season` : '',
      goal.goalInGame > 1 ? `${ordinal(goal.goalInGame)} goal of the game` : '',
    ].filter(Boolean).join(' · ');

    ui.goalDialogBody.innerHTML = `
      <div class="dlg-head">
        <div class="dlg-badge" style="background:${team.color};color:${textOn(team.color)}">G${number}</div>
        <div class="dlg-title">
          <h3>${goal.scorer.number ? '#' + escapeHtml(goal.scorer.number) + ' ' : ''}${escapeHtml(goal.scorer.name)}</h3>
          <p>${escapeHtml(team.name)} · ${goal.side === 'home' ? 'Home' : 'Away'} · ${escapeHtml(goal.strength)}</p>
        </div>
        <button type="button" class="dlg-close" data-act="close" aria-label="Close">×</button>
      </div>
      <div class="dlg-body">
        ${scorerMeta ? `<p class="dlg-scorer-meta">${escapeHtml(scorerMeta)}</p>` : ''}
        ${embedUrl ? `<div class="dlg-video-block">
          <div class="dlg-video-head">
            <span>Official NHL highlight</span>
            <span class="dlg-video-tag">NHL.com</span>
          </div>
          <div class="dlg-video">
            <iframe src="${embedUrl}" title="Official NHL highlight of this goal"
                    allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                    allowfullscreen></iframe>
          </div>
        </div>` : ''}
        <div class="dlg-grid">
          <div class="dlg-item"><span>Period / clock</span><b>${PERIOD_LABEL[goal.period] || goal.period} · ${escapeHtml(goal.clock)}</b></div>
          <div class="dlg-item"><span>Strength</span><b>${escapeHtml(strengthName(goal.strength))}</b></div>
          <div class="dlg-item"><span>Shot type</span><b>${escapeHtml(goal.shotType)}</b></div>
          <div class="dlg-item"><span>Distance</span><b>${info.distance.toFixed(1)} ft</b></div>
          <div class="dlg-item"><span>Zone</span><b>${escapeHtml(info.zone)}</b></div>
          <div class="dlg-item"><span>Angle</span><b>${info.angle.toFixed(0)}°</b></div>
          <div class="dlg-item"><span>Target net</span><b>${goal.net === 'R' ? 'Right net' : 'Left net'}</b></div>
          <div class="dlg-item"><span>Goalie</span><b>${escapeHtml(goalieText)}</b></div>
          <div class="dlg-item"><span>Score after goal</span><b>${escapeHtml(game.home.abbr)} ${goal.scoreAfter.home}–${goal.scoreAfter.away} ${escapeHtml(game.away.abbr)}</b></div>
          <div class="dlg-item"><span>Coordinates</span><b>x ${goal.x} / y ${goal.y} ft</b></div>
        </div>
        <p class="dlg-note">${escapeHtml(shotText(goal))}</p>
        <p class="dlg-assists"><b>${goal.assists.length ? 'Assists' : 'Assists'}:</b> ${
          goal.assists.length
            ? escapeHtml(goal.assists.map((assist) => `${assist.name}${assist.number ? ` (#${assist.number})` : ''}`).join(', '))
            : 'None — unassisted'
        }</p>
        ${goal.emptyNet ? `<p class="dlg-assists"><b>Empty net:</b> ${escapeHtml(goalieTeam.name)} was without a goalie</p>` : ''}
        <p class="dlg-source">Source: NHL official play-by-play · <a href="https://www.nhl.com/gamecenter/${game.id}" target="_blank" rel="noopener">Gamecenter ↗</a></p>
      </div>
      <div class="dlg-actions">
        ${highlight ? `<a class="btn ghost" href="${escapeHtml(highlight)}" target="_blank" rel="noopener">Open on NHL.com ↗</a>` : ''}
        <button type="button" class="btn" data-act="close">Close</button>
      </div>`;

    ui.goalDialog.dataset.goalId = goal.id;
    ui.goalDialog.showModal();
    ui.goalDialog.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------------ */
  /* Filters                                                            */
  /* ------------------------------------------------------------------ */

  function syncSideFilterUi() {
    $$('#sideFilters .chip').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.side === state.filterSide);
    });
  }

  function setSideFilter(side) {
    state.filterSide = side;
    syncSideFilterUi();
    renderMarkers();
    renderLog();
    renderStats();
  }

  function setPeriodFilter(period) {
    state.filterPeriod = period;
    renderMarkers();
    renderLog();
    renderStats();
  }

  /* ------------------------------------------------------------------ */
  /* Export & notes                                                     */
  /* ------------------------------------------------------------------ */

  function csvCell(value) {
    return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    const game = currentGame();
    if (!game) return;

    const numbers = goalNumberMap(game);
    const header = [
      'Game', 'Date', 'Venue', 'Goal', 'Team', 'Side', 'Scorer', 'Number', 'Period', 'Clock',
      'Strength', 'Shot type', 'Target net', 'X (ft)', 'Y (ft)', 'Distance (ft)', 'Zone',
      'Angle (deg)', 'Goalie', 'Empty net', 'Score after', 'Assists', 'Highlight',
    ];

    const rows = chronoGoals(game).map((goal) => {
      const team = teamOf(goal.side, game);
      const info = shotSummary(goal);
      return [
        `${game.away.abbr} @ ${game.home.abbr}`,
        game.date,
        game.venue,
        numbers.get(goal.id),
        `${team.name} (${team.abbr})`,
        goal.side,
        goal.scorer.name,
        goal.scorer.number,
        PERIOD_LABEL[goal.period] || goal.period,
        goal.clock,
        goal.strength,
        goal.shotType,
        goal.net === 'R' ? 'Right' : 'Left',
        goal.x,
        goal.y,
        info.distance.toFixed(1),
        info.zone,
        info.angle.toFixed(0),
        goal.emptyNet ? 'Empty net' : (goal.goalie ? goal.goalie.name : ''),
        goal.emptyNet ? 'Yes' : 'No',
        `${game.home.abbr} ${goal.scoreAfter.home}-${goal.scoreAfter.away} ${game.away.abbr}`,
        goal.assists.map((assist) => assist.name).join(', '),
        goalHighlight(goal),
      ].map(csvCell).join(',');
    });

    const csv = [header.map(csvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nhl-${game.date}-${game.away.abbr}-at-${game.home.abbr}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('CSV exported');
  }

  function buildNotes() {
    const game = currentGame();
    if (!game) return '';

    const numbers = goalNumberMap(game);
    const goals = chronoGoals(game);
    const suffix = game.finalPeriod === 'OT' ? ' (OT)' : game.finalPeriod === 'SO' ? ' (SO)' : '';
    const awayScore = game.away.score == null ? 0 : game.away.score;
    const homeScore = game.home.score == null ? 0 : game.home.score;

    const lines = [
      `NHL SHOT MAP — ${game.away.abbr} ${awayScore} @ ${game.home.abbr} ${homeScore}${suffix}${isLiveGame(game) ? ' · LIVE' : ''}`,
      `${formatDate(game.date)} · ${game.venue} · ${finalText(game)}`,
      '',
    ];

    if (!goals.length) {
      lines.push(isLiveGame(game) ? 'No goals yet — game in progress.' : 'No goals in this game.');
      lines.push('Source: NHL official play-by-play (api-web.nhle.com)');
      return lines.join('\n');
    }

    let currentPeriod = null;
    goals.forEach((goal) => {
      const team = teamOf(goal.side, game);
      const info = shotSummary(goal);
      if (goal.period !== currentPeriod) {
        currentPeriod = goal.period;
        lines.push(PERIOD_LABEL[goal.period] || goal.period);
      }
      const score = `${game.home.abbr} ${goal.scoreAfter.home}–${goal.scoreAfter.away} ${game.away.abbr}`;
      lines.push(
        `  ${goal.clock}  ${team.abbr}  ${goal.scorer.number ? '#' + goal.scorer.number + ' ' : ''}${goal.scorer.name} (${goal.strength}, ${goal.shotType}) — ${info.distance.toFixed(1)} ft, ${info.zone.toLowerCase()}, ${goal.net === 'R' ? 'right' : 'left'} net · G${numbers.get(goal.id)}`
      );
      const assists = goal.assists.length ? goal.assists.map((assist) => assist.name).join(', ') : 'Unassisted';
      lines.push(`         Assists: ${assists} · Score: ${score}`);
      if (goal.emptyNet) lines.push('         Empty net');
    });

    const average = goals.reduce((sum, goal) => sum + shotSummary(goal).distance, 0) / goals.length;
    const powerPlay = goals.filter((goal) => goal.strength === 'PP').length;
    const emptyNet = goals.filter((goal) => goal.emptyNet).length;
    lines.push('');
    lines.push(
      `${goals.length} goals · avg. shot distance ${average.toFixed(1)} ft · ${powerPlay} power-play · ${emptyNet} empty-net`
    );
    lines.push('Source: NHL official play-by-play (api-web.nhle.com)');
    return lines.join('\n');
  }

  async function copyNotes() {
    const text = buildNotes();
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      toast('Game notes copied to clipboard');
    } catch (error) {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch (copyError) {
        copied = false;
      }
      area.remove();
      toast(copied ? 'Game notes copied to clipboard' : 'Copy failed — check browser permissions.');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Misc UI                                                            */
  /* ------------------------------------------------------------------ */

  function pulseMarker(id) {
    const marker = ui.markerLayer.querySelector(`[data-id="${id}"]`);
    if (!marker) return;
    marker.classList.remove('pulse');
    void marker.getBoundingClientRect();
    marker.classList.add('pulse');
    window.setTimeout(() => marker.classList.remove('pulse'), 2400);
  }

  function toast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add('show');
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => ui.toast.classList.remove('show'), 2600);
  }

  /* ------------------------------------------------------------------ */
  /* Live feed                                                          */
  /* ------------------------------------------------------------------ */

  function startLivePolling() {
    window.setTimeout(() => pollLiveFeed(), 900);
    window.setInterval(() => pollLiveFeed(), LIVE_POLL_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pollLiveFeed();
    });
    window.addEventListener('online', () => pollLiveFeed());
  }

  async function fetchLiveFeed() {
    const urls = [
      `${LIVE_FEED_URL}?t=${Date.now()}`,
      `live.json?t=${Date.now()}`,
    ];
    let lastError = null;
    for (const url of urls) {
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('Live feed unavailable');
  }

  async function pollLiveFeed(manual = false) {
    if (liveBusy) return;
    liveBusy = true;
    setLiveState('checking');
    try {
      const feed = await fetchLiveFeed();
      lastLiveCheck = Date.now();
      const added = applyLiveFeed(feed);
      setLiveState('ok');
      if (manual) {
        toast(added ? `${added} new goal${added === 1 ? '' : 's'} added` : 'Up to date — no new goals');
      }
    } catch (error) {
      setLiveState('error');
      if (manual) toast('Could not reach the live NHL feed right now.');
    } finally {
      liveBusy = false;
    }
  }

  function applyLiveFeed(feed) {
    if (!feed || !Array.isArray(feed.games)) return 0;

    liveMeta = feed.meta || liveMeta;
    const newGoals = [];
    let changed = false;
    const byId = new Map(allGames.map((game) => [String(game.id), game]));

    feed.games.forEach((rawGame) => {
      if (!rawGame || rawGame.id == null) return;
      const incoming = {
        ...rawGame,
        state: rawGame.state || 'FINAL',
        goals: Array.isArray(rawGame.goals) ? rawGame.goals : [],
        home: { ...(rawGame.home || {}) },
        away: { ...(rawGame.away || {}) },
      };
      incoming.home.score = incoming.home.score == null ? 0 : incoming.home.score;
      incoming.away.score = incoming.away.score == null ? 0 : incoming.away.score;

      const existing = byId.get(String(incoming.id));
      if (!existing) {
        allGames.push(incoming);
        byId.set(String(incoming.id), incoming);
        changed = true;
        incoming.goals.forEach((goal) => {
          if (knownGoalIds.has(goal.id)) return;
          knownGoalIds.add(goal.id);
          if (liveInitialized) newGoals.push({ goal, game: incoming });
        });
        return;
      }

      const goalIds = new Set(existing.goals.map((goal) => goal.id));
      incoming.goals.forEach((goal) => {
        if (goalIds.has(goal.id)) return;
        existing.goals.push(goal);
        goalIds.add(goal.id);
        changed = true;
        if (knownGoalIds.has(goal.id)) return;
        knownGoalIds.add(goal.id);
        if (liveInitialized) newGoals.push({ goal, game: existing });
      });

      if (existing.home.score !== incoming.home.score || existing.away.score !== incoming.away.score) {
        existing.home.score = incoming.home.score;
        existing.away.score = incoming.away.score;
        changed = true;
      }
      if (existing.state !== incoming.state) {
        existing.state = incoming.state;
        changed = true;
      }
      if (existing.finalPeriod !== incoming.finalPeriod) {
        existing.finalPeriod = incoming.finalPeriod;
        changed = true;
      }
      if (incoming.venue && existing.venue !== incoming.venue) {
        existing.venue = incoming.venue;
        changed = true;
      }
      if (incoming.startTimeUTC && existing.startTimeUTC !== incoming.startTimeUTC) {
        existing.startTimeUTC = incoming.startTimeUTC;
        changed = true;
      }
    });

    if (changed) {
      sortGames();
      buildGameSelect();
      if (pendingGameId) {
        const pending = allGames.find((game) => String(game.id) === String(pendingGameId));
        if (pending) {
          pendingGameId = null;
          state.gameId = pending.id;
          state.filterSide = 'all';
          state.filterPeriod = 'all';
          ui.gameSelect.value = String(pending.id);
          updateLocation(pending);
        }
      }
      renderAll();
      hideTooltip();
      highlightNewGoals(newGoals);
    } else {
      updateLiveBadge();
    }

    liveInitialized = true;
    newGoals.forEach((item) => queueGoalAlert(item));
    return newGoals.length;
  }

  function highlightNewGoals(items) {
    const game = currentGame();
    if (!game) return;
    const currentIds = items
      .filter((item) => String(item.game.id) === String(game.id))
      .map((item) => item.goal.id);
    currentIds.forEach((id) => {
      pulseMarker(id);
      const row = ui.logList.querySelector(`[data-id="${id}"]`);
      if (!row) return;
      row.classList.add('is-new');
      window.setTimeout(() => row.classList.remove('is-new'), 5000);
    });
  }

  function updateLiveJump() {
    const liveGames = allGames.filter(isLiveGame);
    ui.btnLive.hidden = liveGames.length === 0;
    if (liveGames.length) {
      ui.btnLive.textContent = liveGames.length === 1 ? 'Live now' : `${liveGames.length} live games`;
      const pip = document.createElement('span');
      pip.className = 'live-pip';
      pip.setAttribute('aria-hidden', 'true');
      ui.btnLive.prepend(pip);
    }
  }

  function updateLiveBadge() {
    const labels = {
      idle: 'NHL official data',
      checking: 'Checking NHL feed…',
      ok: lastLiveCheck ? `LIVE FEED · ${timeAgo(new Date(lastLiveCheck).toISOString())}` : 'Live feed connected',
      error: 'LIVE FEED OFFLINE',
    };
    ui.liveBadgeText.textContent = labels[liveStatus] || labels.idle;
    ui.liveBadge.classList.toggle('is-ok', liveStatus === 'ok');
    ui.liveBadge.classList.toggle('is-error', liveStatus === 'error');
    ui.liveBadge.classList.toggle('is-checking', liveStatus === 'checking');
    ui.liveBadge.title = liveStatus === 'error'
      ? 'Live feed unavailable — click to retry'
      : 'Click to check for new NHL goals now';
    updateLiveJump();
  }

  function setLiveState(status) {
    liveStatus = status;
    updateLiveBadge();
  }

  function queueGoalAlert(item) {
    goalAlertQueue.push(item);
    if (!currentGoalAlert) showNextGoalAlert();
  }

  function showNextGoalAlert() {
    if (!goalAlertQueue.length) {
      currentGoalAlert = null;
      return;
    }

    currentGoalAlert = goalAlertQueue.shift();
    const { game, goal } = currentGoalAlert;
    const team = teamOf(goal.side, game);
    const awayScore = game.away.score == null ? 0 : game.away.score;
    const homeScore = game.home.score == null ? 0 : game.home.score;
    const after = goal.scoreAfter || { away: awayScore, home: homeScore };
    const score = `${game.home.abbr} ${after.home}–${after.away} ${game.away.abbr}`;

    ui.goalAlertTeam.textContent = team.abbr;
    ui.goalAlertTeam.style.background = team.color;
    ui.goalAlertTeam.style.color = textOn(team.color);
    ui.goalAlertScorer.textContent = `${goal.scorer.number ? '#' + goal.scorer.number + ' ' : ''}${goal.scorer.name}`;
    ui.goalAlertDetail.textContent = `${PERIOD_LABEL[goal.period] || goal.period} ${goal.clock} · ${goal.strength} · ${score}`;
    ui.goalAlertCount.textContent = goalAlertQueue.length ? `+${goalAlertQueue.length}` : '';
    ui.goalAlert.hidden = false;
    requestAnimationFrame(() => ui.goalAlert.classList.add('is-visible'));

    window.clearTimeout(goalAlertTimer);
    goalAlertTimer = window.setTimeout(dismissGoalAlert, 12000);
  }

  function dismissGoalAlert() {
    window.clearTimeout(goalAlertTimer);
    ui.goalAlert.classList.remove('is-visible');
    window.setTimeout(() => {
      ui.goalAlert.hidden = true;
      currentGoalAlert = null;
      if (goalAlertQueue.length) showNextGoalAlert();
    }, 220);
  }

  function viewCurrentGoalAlert() {
    const item = currentGoalAlert;
    if (!item) return;
    window.clearTimeout(goalAlertTimer);
    ui.goalAlert.classList.remove('is-visible');
    window.setTimeout(() => {
      ui.goalAlert.hidden = true;
      currentGoalAlert = null;
      setGame(item.game.id);
      openGoal(item.goal.id);
      if (goalAlertQueue.length) window.setTimeout(showNextGoalAlert, 300);
    }, 120);
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                             */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    ui.gameSelect.addEventListener('change', () => setGame(ui.gameSelect.value));

    ui.btnPrevGame.addEventListener('click', () => {
      const index = allGames.findIndex((game) => String(game.id) === String(state.gameId));
      setGame(allGames[(index - 1 + allGames.length) % allGames.length].id);
    });

    ui.btnNextGame.addEventListener('click', () => {
      const index = allGames.findIndex((game) => String(game.id) === String(state.gameId));
      setGame(allGames[(index + 1) % allGames.length].id);
    });

    ui.liveBadge.addEventListener('click', () => pollLiveFeed(true));
    ui.btnLive.addEventListener('click', () => {
      const liveGame = allGames.find(isLiveGame);
      if (liveGame) setGame(liveGame.id);
    });

    ui.goalAlertView.addEventListener('click', viewCurrentGoalAlert);
    ui.goalAlertClose.addEventListener('click', dismissGoalAlert);

    ui.toggleLines.addEventListener('change', renderMarkers);
    ui.toggleNumbers.addEventListener('change', renderMarkers);

    ui.sideFilters.addEventListener('click', (event) => {
      const button = event.target.closest('.chip');
      if (button) setSideFilter(button.dataset.side || 'all');
    });

    ui.filterPeriod.addEventListener('change', () => setPeriodFilter(ui.filterPeriod.value));

    ui.logList.addEventListener('click', (event) => {
      const row = event.target.closest('.log-row');
      if (!row) return;
      pulseMarker(row.dataset.id);
      openGoal(row.dataset.id);
    });

    ui.logList.addEventListener('keydown', (event) => {
      const row = event.target.closest('.log-row');
      if (!row) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pulseMarker(row.dataset.id);
        openGoal(row.dataset.id);
      }
    });

    ui.goalDialogBody.addEventListener('click', (event) => {
      const action = event.target.closest('[data-act]');
      if (action && action.dataset.act === 'close') ui.goalDialog.close();
    });

    ui.goalDialog.addEventListener('click', (event) => {
      if (event.target === ui.goalDialog) ui.goalDialog.close();
    });

    ui.btnCopy.addEventListener('click', copyNotes);
    ui.btnCsv.addEventListener('click', exportCsv);

    window.addEventListener('scroll', hideTooltip, { passive: true });
  }

  init();
})();